"""Create an encrypted logical backup and an encrypted, signed manifest."""

import argparse
import configparser
import hashlib
import json
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from backup_common import (
    ARCHIVE, MANIFEST, BackupError, check_command, cli, common_args, fingerprint,
    gpg_command, gpg_home, outside_repo, pg_command, pg_environment, pipe_commands,
    private_file, scalar, sql_session, table_evidence,
)


def connection(args):
    service_file = private_file(args.service_file)
    parser = configparser.ConfigParser(interpolation=None)
    try:
        parser.read(service_file, encoding="utf-8")
        service = parser[args.service]
    except (configparser.Error, KeyError):
        raise BackupError("The requested PostgreSQL service configuration is invalid.") from None
    host = service.get("host", "")
    database = service.get("dbname", "")
    user = service.get("user", "")
    port = service.get("port", "5432")
    if (not re.fullmatch(r"[A-Za-z0-9.-]+|::1", host)
            or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_-]*", database)
            or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_-]*", user)
            or not re.fullmatch(r"[0-9]{1,5}", port) or not 1 <= int(port) <= 65535):
        raise BackupError("Configure one explicit PostgreSQL host, port, database, and role.")
    if {"hostaddr", "password", "passfile", "service", "options"} & service.keys():
        raise BackupError("Use a separate password file and omit connection overrides from the service file.")
    if host not in {"localhost", "127.0.0.1", "::1"} and service.get("sslmode") != "verify-full":
        raise BackupError("A remote backup source requires sslmode=verify-full.")
    return {
        **pg_environment(),
        "PGSERVICE": args.service,
        "PGSERVICEFILE": str(service_file),
        "PGPASSFILE": str(private_file(args.pass_file)) if args.pass_file else os.devnull,
    }


def upload(args, directory):
    if args.s3_prefix is None:
        return
    # Upload the signed manifest last so consumers can use its presence as the completion marker.
    for name in (ARCHIVE, MANIFEST):
        check_command(
            ["aws", "s3", "cp", str(directory / name),
             f"{args.s3_prefix.rstrip('/')}/{directory.name}/{name}",
             "--only-show-errors", "--checksum-algorithm", "SHA256"],
            "Off-site upload", stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    common_args(parser)
    parser.add_argument("--recipient", required=True, type=fingerprint, help="Recovery encryption key fingerprint.")
    parser.add_argument("--service", required=True, help="Named entry in the restricted libpq service file.")
    parser.add_argument("--service-file", required=True)
    parser.add_argument("--pass-file", help="Restricted libpq password file.")
    parser.add_argument("--output", required=True, help="Backup directory outside the repository.")
    parser.add_argument("--s3-prefix", help="Optional s3://bucket/prefix for existing approved off-site storage.")
    args = parser.parse_args()
    if args.s3_prefix and not re.fullmatch(r"s3://[a-z0-9][a-z0-9.-]+/[A-Za-z0-9/_-]+", args.s3_prefix):
        raise BackupError("Use an S3 bucket and prefix without credentials, query parameters, or fragments.")
    env = connection(args)
    destination = outside_repo(args.output)
    destination.mkdir(parents=True, exist_ok=True, mode=0o700)
    if os.name != "nt" and destination.stat().st_mode & 0o077:
        raise BackupError("The backup output directory must be private.")

    encrypt = gpg_command(args, "--trust-model", "always", "--recipient", args.recipient, "--encrypt")
    backup_id = f'worksphere-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-{uuid4().hex}'
    with TemporaryDirectory(prefix=".in-progress-", dir=destination) as temporary:
        staging = Path(temporary) / backup_id
        staging.mkdir(mode=0o700)
        archive = staging / ARCHIVE
        with sql_session(args, env) as session:
            snapshot = scalar(session, "SELECT pg_export_snapshot()")
            if not re.fullmatch(r"[0-9A-Fa-f-]+", snapshot):
                raise BackupError("Invalid PostgreSQL snapshot identifier.")
            version = int(scalar(session, "SHOW server_version_num"))
            captured_at = scalar(session, "SELECT transaction_timestamp()")
            with archive.open("xb") as output:
                pipe_commands(
                    pg_command(args, "pg_dump", "--no-password", "--format=custom", "--no-owner",
                               "--no-privileges", "--no-tablespaces", "--lock-wait-timeout=10s",
                               f"--snapshot={snapshot}"),
                    encrypt, "Encrypted dump", source_env=env,
                    destination_output=output, destination_cwd=gpg_home(args),
                )
                os.fsync(output.fileno())
            evidence = table_evidence(session)
        with archive.open("rb") as stream:
            manifest = {
                "format": 1, "backup_id": backup_id, "snapshot_utc": captured_at,
                "postgres_major": version // 10000,
                "ciphertext_sha256": hashlib.file_digest(stream, "sha256").hexdigest(),
                "tables": evidence,
            }
        with (staging / MANIFEST).open("xb") as output:
            check_command(
                [*encrypt, "--local-user", args.signer, "--sign"],
                "Manifest signing and encryption", input=json.dumps(manifest).encode("utf-8"),
                cwd=gpg_home(args), stdout=output,
            )
            os.fsync(output.fileno())
        final = staging.rename(destination / backup_id)

    upload(args, final)
    print(f"Backup complete: {backup_id}.")


if __name__ == "__main__":
    raise SystemExit(cli(main))
