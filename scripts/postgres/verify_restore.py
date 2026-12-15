"""Restore a trusted WorkSphere backup into a new disposable localhost database."""

import argparse
import hashlib
import hmac
import json
import os
import re
import subprocess
from datetime import datetime, timedelta
from uuid import uuid4

from backup_common import (
    ARCHIVE, MANIFEST, HASH, BackupError, check_command, cli, common_args,
    gpg_command, gpg_home, outside_repo, pg_command, pg_environment, pipe_commands,
    private_file, scalar, sql_session, table_evidence,
)


def read_manifest(args, directory):
    with (directory / MANIFEST).open("rb") as stream:
        result = subprocess.run(
            gpg_command(args, "--status-fd", "2", "--max-output", "1048576", "--decrypt"),
            stdin=stream, capture_output=True, cwd=gpg_home(args),
        )
    valid_signer = False
    for line in result.stderr.splitlines():
        fields = line.split()
        if fields[:2] == [b"[GNUPG:]", b"VALIDSIG"] and len(fields) >= 12:
            valid_signer |= args.signer.encode("ascii") in {fields[2], fields[11]}
    if result.returncode or not valid_signer:
        raise BackupError("Manifest decryption or trusted signature verification failed.")
    manifest = json.loads(result.stdout)
    if (not isinstance(manifest, dict) or manifest.get("format") != 1
            or manifest.get("backup_id") != directory.name
            or not isinstance(manifest.get("postgres_major"), int)
            or not isinstance(manifest.get("snapshot_utc"), str)
            or not isinstance(manifest.get("tables"), dict)
            or not isinstance(manifest.get("ciphertext_sha256"), str)
            or not HASH.fullmatch(manifest["ciphertext_sha256"])):
        raise BackupError("Invalid signed backup manifest.")
    if datetime.fromisoformat(manifest["snapshot_utc"]).utcoffset() != timedelta(0):
        raise BackupError("Invalid source snapshot time.")
    return manifest


def restore_environment(args, major):
    env = {
        **pg_environment(), "PGHOST": "127.0.0.1", "PGHOSTADDR": "127.0.0.1",
        "PGPORT": str(args.port), "PGUSER": args.user, "PGDATABASE": "postgres",
        "PGPASSFILE": str(private_file(args.pass_file)) if args.pass_file else os.devnull,
    }
    with sql_session(args, env) as session:
        if scalar(session, """
            SELECT inet_server_addr() = '127.0.0.1'::inet
                AND inet_client_addr() = '127.0.0.1'::inet
        """) != "t":
            raise BackupError("Restore verification requires a local loopback PostgreSQL server.")
        if int(scalar(session, "SHOW server_version_num")) // 10000 != major:
            raise BackupError("Restore verification requires the same PostgreSQL major version as the backup.")
    return env


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    common_args(parser)
    parser.add_argument("backup", help="Trusted backup directory outside the repository.")
    parser.add_argument("--port", type=int, required=True, help="Port of the disposable localhost PostgreSQL server.")
    parser.add_argument("--user", required=True, help="Local role with CREATEDB.")
    parser.add_argument("--pass-file", help="Restricted password file for the disposable local server.")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535 or not re.fullmatch(r"[A-Za-z_][A-Za-z_0-9-]*", args.user):
        raise BackupError("Invalid local PostgreSQL port or role.")
    directory = outside_repo(args.backup)
    manifest = read_manifest(args, directory)
    with (directory / ARCHIVE).open("rb") as archive:
        actual_hash = hashlib.file_digest(archive, "sha256").hexdigest()
        if not hmac.compare_digest(actual_hash, manifest["ciphertext_sha256"]):
            raise BackupError("Encrypted archive checksum mismatch. Nothing was restored.")
        archive.seek(0)
        env = restore_environment(args, manifest["postgres_major"])
        database = f"worksphere_restore_{uuid4().hex}"
        check_command(
            pg_command(args, "createdb", "--no-password", "--template=template0", database),
            "Disposable database creation", env=env, stdout=subprocess.DEVNULL,
        )
        print(f"Disposable database: {database}", flush=True)
        env["PGDATABASE"] = database
        pipe_commands(
            gpg_command(args, "--decrypt"),
            pg_command(args, "pg_restore", "--no-password", "--single-transaction",
                       "--exit-on-error", "--no-owner", "--no-privileges", "--no-tablespaces",
                       "--dbname", database),
            "Transactional restore", source_input=archive, source_cwd=gpg_home(args), destination_env=env,
        )

    with sql_session(args, env) as session:
        restored = table_evidence(session)
    if restored != manifest["tables"]:
        raise BackupError("Restored data differs from the signed source snapshot. Keep it isolated.")
    print(f"Source snapshot UTC: {manifest['snapshot_utc']}")
    for table, facts in sorted(restored.items()):
        print(f"{table}: {facts['rows']} rows, fingerprint matched")
    if "AuthSession" not in restored:
        print("Session tables were absent at the source snapshot.")
    print("Restore verified.")


if __name__ == "__main__":
    raise SystemExit(cli(main))
