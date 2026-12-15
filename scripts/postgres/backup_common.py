"""Shared primitives for encrypted WorkSphere PostgreSQL backups."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path

CHECKED_TABLES = {
    "Organization": "id",
    "OrganizationMembership": "userId,organizationId",
    "User": "id",
    "Project": "id",
    "Task": "id",
    "AuditLog": "id",
    "Invitation": "id",
    "AuthSession": "id",
    "AuthRefreshToken": "tokenHash",
    "DomainEventOutbox": "id",
    "_prisma_migrations": "id",
}
SESSION_TABLES = {"AuthSession", "AuthRefreshToken"}
HASH = re.compile(r"[0-9a-f]{64}")
ARCHIVE = "database.dump.gpg"
MANIFEST = "manifest.json.gpg"
REPO = Path(__file__).resolve().parents[2]


class BackupError(Exception):
    """Operator-safe failure text. Tool stderr can contain private data."""


def outside_repo(value):
    path = Path(value).resolve()
    if path.is_relative_to(REPO):
        raise BackupError("Keep backup artifacts and credential files outside the repository.")
    return path


def private_file(value):
    path = outside_repo(value)
    if not path.is_file() or (os.name != "nt" and path.stat().st_mode & 0o077):
        raise BackupError("A credential configuration file is missing or its permissions are too broad.")
    return path


def fingerprint(value):
    if not re.fullmatch(r"[0-9A-Fa-f]{40}|[0-9A-Fa-f]{64}", value):
        raise argparse.ArgumentTypeError("Use a full OpenPGP key fingerprint.")
    return value.upper()


def common_args(parser):
    parser.add_argument("--pg-bin", type=Path, help="PostgreSQL client bin directory. Defaults to PATH.")
    parser.add_argument("--gpg", default="gpg", help="GnuPG executable. Defaults to PATH.")
    parser.add_argument("--gpg-home", required=True, help="Dedicated GnuPG home outside the repository.")
    parser.add_argument("--signer", required=True, type=fingerprint, help="Trusted manifest signing key fingerprint.")


def pg_command(args, name, *options):
    executable = str(args.pg_bin / (name + (".exe" if os.name == "nt" else ""))) if args.pg_bin else name
    return [executable, *options]


def pg_environment():
    # Inherit OS configuration but never a previously selected libpq connection or password.
    return {**{key: value for key, value in os.environ.items() if not key.upper().startswith("PG")},
            "PGCLIENTENCODING": "UTF8", "PGCONNECT_TIMEOUT": "10", "PGAPPNAME": "worksphere-backup"}


def gpg_home(args):
    home = outside_repo(args.gpg_home)
    if not home.is_dir():
        raise BackupError("The dedicated GnuPG home does not exist.")
    return home


def gpg_command(args, *options):
    return [args.gpg, "--no-options", "--homedir", ".", "--batch", "--no-tty", *options]


def check_command(command, label, **kwargs):
    result = subprocess.run(command, stderr=subprocess.DEVNULL, **kwargs)
    if result.returncode:
        raise BackupError(f"{label} failed. Inspect the tool and configuration in a restricted environment.")
    return result


@contextmanager
def sql_session(args, env):
    with subprocess.Popen(
        pg_command(args, "psql", "-X", "-qAtw", "-v", "ON_ERROR_STOP=1"),
        env=env, text=True, encoding="utf-8", stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ) as process:
        try:
            process.stdin.write(
                "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; "
                "SET LOCAL TIME ZONE 'UTC'; SET LOCAL lock_timeout = '10s'; "
                "SET LOCAL statement_timeout = '30min';\n"
            )
            process.stdin.flush()
            yield process
        finally:
            process.stdin.close()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()


def query_lines(process, statement):
    marker = "WORKSPHERE_QUERY_COMPLETE"
    try:
        process.stdin.write(f"{statement};\nSELECT '{marker}';\n")
        process.stdin.flush()
    except OSError:
        raise BackupError("PostgreSQL snapshot query failed.") from None
    for line in process.stdout:
        value = line.rstrip("\r\n")
        if value == marker:
            return
        yield value
    raise BackupError("PostgreSQL snapshot query failed.")


def scalar(process, statement):
    values = list(query_lines(process, statement))
    if len(values) != 1:
        raise BackupError("Unexpected PostgreSQL verification response.")
    return values[0]


def table_evidence(process):
    tables = set(json.loads(scalar(process, """
        SELECT coalesce(json_agg(tablename), '[]')
        FROM pg_tables WHERE schemaname = 'public'
    """)))
    selected = tables & CHECKED_TABLES.keys()
    if (CHECKED_TABLES.keys() - SESSION_TABLES) - selected or len(selected & SESSION_TABLES) == 1:
        raise BackupError("Expected WorkSphere tables are missing or the auth schema is incomplete.")
    if not SESSION_TABLES <= selected and scalar(process, """
        SELECT EXISTS (
            SELECT 1 FROM public."_prisma_migrations"
            WHERE migration_name = '20261211020000_auth_session_rotation'
              AND finished_at IS NOT NULL AND rolled_back_at IS NULL
        )
    """) == "t":
        raise BackupError("Auth migration is applied but session tables are missing.")

    evidence = {}
    for table in sorted(selected):
        order = ", ".join(f't."{column}" COLLATE "C"' for column in CHECKED_TABLES[table].split(","))
        digest = hashlib.sha256()
        count = 0
        for row_hash in query_lines(process, f"""
            SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex')
            FROM public."{table}" t ORDER BY {order}
        """):
            if not HASH.fullmatch(row_hash):
                raise BackupError("Unexpected PostgreSQL row fingerprint.")
            digest.update(bytes.fromhex(row_hash))
            count += 1
        evidence[table] = {"rows": count, "sha256": digest.hexdigest()}
    return evidence


def pipe_commands(source_command, destination_command, label, *, source_input=None,
                  source_env=None, source_cwd=None, destination_output=subprocess.DEVNULL,
                  destination_env=None, destination_cwd=None):
    with subprocess.Popen(
        source_command, stdin=source_input if source_input is not None else subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=source_env, cwd=source_cwd,
    ) as source:
        try:
            with subprocess.Popen(
                destination_command, stdin=source.stdout, stdout=destination_output,
                stderr=subprocess.DEVNULL, env=destination_env, cwd=destination_cwd,
            ) as destination:
                source.stdout.close()
                try:
                    destination_status = destination.wait()
                except BaseException:
                    destination.kill()
                    raise
        except BaseException:
            source.kill()
            raise
        if destination_status or source.wait():
            if source.poll() is None:
                source.kill()
            raise BackupError(f"{label} failed. No success marker was written.")


def cli(main):
    try:
        main()
    except BackupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except (OSError, ValueError, subprocess.SubprocessError):
        print("Backup operation failed. Check the configured files and tools privately.", file=sys.stderr)
        return 1
    return 0
