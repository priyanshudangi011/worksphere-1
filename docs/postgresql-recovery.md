# PostgreSQL backup and disaster recovery

## Current configuration

- Docker Compose runs PostgreSQL 17 with the `postgres_data` volume. That volume persists on one host. The uploads volume and Redis need their own recovery arrangements.
- The Render Blueprint configures PostgreSQL 17 on the Free plan. Render offers managed point-in-time recovery for paid databases. Logical exports managed by Render are also unavailable on the Free plan. This runbook uses an independent backup copy. [Render PostgreSQL backup documentation](https://render.com/docs/postgresql-backups)
- The current API container runs `npm run db:deploy` before starting the API and worker. Starting a new image can therefore execute migrations. Keep release startup under operator control until the preflight and backup checks pass.

## Production backup policy

Run an encrypted logical backup every six hours from an approved runner outside the Render web service, and immediately before any migration. The initial recovery targets are **six hours RPO** from the latest successfully copied backup and **four hours RTO**. These are targets until an off-site restore drill measures them on production-sized data. Use managed PITR separately if the business needs a smaller recovery window.

Use an existing, approved off-site bucket in a separate account or administrative boundary. Enable TLS, public-access blocking, encryption at rest, object versioning and immutable retention where supported. Give the scheduled runner write access only to its backup prefix, without delete permissions. Keep recovery read access separate. Retain scheduled copies for **35 days** using bucket lifecycle rules, and retain pre-release or incident copies under an explicitly approved retention policy. Alert on failed jobs, missing completion markers, or a backup age above six hours. Verify a downloaded backup monthly and immediately before a high-risk release. No storage is provisioned by these scripts.

Use PostgreSQL client tools matching the source major version and GnuPG on both runners. Install AWS CLI v2 only if using the optional S3 upload. The source service file needs an explicit host, database, and read-only backup role. Use `sslmode=verify-full` and a trusted CA for a remote source. Grant that role access to all WorkSphere data and sequences that must be backed up, including `_prisma_migrations`, and configure default grants for new objects. Keep the database password in a separate libpq password file, never in a command-line URL. Use owner-only permissions on Unix and equivalent restrictive ACLs on Windows. [PostgreSQL password files](https://www.postgresql.org/docs/17/libpq-pgpass.html)

The backup runner uses the recovery key's **public encryption key** and a dedicated **private signing key**. Configure its GnuPG agent for unattended signing. Keep the recovery private key offline or in the approved recovery environment, with a separately stored recovery copy and documented custodians. The verifier needs that private key and the trusted public signing key. Pin the full fingerprints and retain the corresponding keys for the lifetime of the backups.

## Create and transfer a backup

Set `PG_BACKUP_SERVICE_FILE`, `PG_BACKUP_PASSFILE`, `BACKUP_GPG_HOME`, `BACKUP_RECIPIENT_FPR`, `BACKUP_SIGNER_FPR` and `BACKUP_SPOOL` in the scheduled runner configuration. These variables supply file paths and key fingerprints. A libpq service entry named `worksphere-backup` should use the source connection settings above.

```sh
python -B scripts/postgres/backup.py \
  --service worksphere-backup --service-file "$PG_BACKUP_SERVICE_FILE" \
  --pass-file "$PG_BACKUP_PASSFILE" --gpg-home "$BACKUP_GPG_HOME" \
  --recipient "$BACKUP_RECIPIENT_FPR" --signer "$BACKUP_SIGNER_FPR" \
  --output "$BACKUP_SPOOL" --s3-prefix "$BACKUP_S3_PREFIX"
```

Use a prefix such as `s3://approved-bucket/worksphere/postgres` after access is approved. The CLI uses the runner's existing workload identity or AWS credential chain. For a local drill, omit `--s3-prefix` and omit `--pass-file` only when the disposable server uses local trust. Use `--pg-bin` and `--gpg` when those executables are outside PATH.

The script uses an exported PostgreSQL snapshot for both `pg_dump` and the verification fingerprints. The custom dump streams directly into GnuPG. Each completed backup directory contains an encrypted database archive and a signed, encrypted manifest. An off-site upload publishes the manifest last. After a failed upload, keep the local pair, fix the transfer and upload both files, with the manifest last. Minimize local retention and prune the local encrypted spool only after confirming a durable copy. Raw libpq and GnuPG errors can include sensitive information. Inspect them only on the restricted runner. [PostgreSQL logical backup options](https://www.postgresql.org/docs/17/app-pgdump.html)

Database backups contain application data, including password hashes and refresh/invitation token hashes. Treat the encrypted archives and restored databases as sensitive. Application environment secrets, cluster role passwords, Redis state and attachment file contents require separate recovery arrangements. For attachments, preserve the object store or filesystem through its own backups and retention policy.

## Verify and recover

1. Download **both** files to a restricted folder outside the repo, retaining the original backup directory name. Keep the recovery key and signer fingerprint from the trusted key inventory. Start a separate disposable localhost PostgreSQL cluster on the same major version with no app or worker attached. Use a local test port and role. Never pass a port forwarded to another database server.
2. Restore and verify using the command below. It verifies the manifest signature and encrypted archive checksum before creating a uniquely named database on loopback. The restore uses a single transaction and keeps the result for inspection. The verifier compares snapshot row counts and full-row fingerprints without printing row contents. A backup taken before the auth migration legitimately lacks session tables. [PostgreSQL restore behavior](https://www.postgresql.org/docs/17/app-pgrestore.html)

```sh
python -B scripts/postgres/verify_restore.py "$DOWNLOADED_BACKUP_DIRECTORY" \
  --port "$DISPOSABLE_PG_PORT" --user "$DISPOSABLE_PG_ROLE" \
  --gpg-home "$RECOVERY_GPG_HOME" --signer "$BACKUP_SIGNER_FPR"
```

3. Record the artifact ID, source snapshot time, restore duration, matched tables, and any failed checks. Review Prisma migration status and smoke-test login, tenant isolation and task reads in an isolated environment using test users and disabled external side effects. Mark the recovery point and quantify any missing writes.
4. For a real incident, pause writes and workers, preserve the damaged database, and select the recovery point. Prefer approved managed PITR when available. Otherwise restore the trusted logical archive to a **new, empty, isolated** managed target using the same transactional `pg_restore` options under change approval. The automated verification command targets localhost only. Reapply the required roles/grants on the new target and validate it before changing any service connection.
5. Before switching traffic, reconcile attachment object versions, Redis and outbox work with external systems to avoid replaying already delivered side effects. A point-in-time restore can bring back previously revoked sessions. On the approved recovery target, revoke restored session families and rotate `JWT_SECRET` before exposing it to clients. Require users to sign in again. Keep the original database isolated until recovery is accepted.

For an approved logical recovery, put only the **new recovery target** in the `worksphere-recovery` libpq service entry. Confirm the target identity and empty schema independently, and reuse the same immutable artifact that passed disposable verification. Run this in a restricted Bash session with the recovery key, trusted TLS configuration and separate password file.

```bash
set -o pipefail
gpg --homedir "$RECOVERY_GPG_HOME" --batch --decrypt "$DOWNLOADED_BACKUP_DIRECTORY/database.dump.gpg" \
  | PGSERVICEFILE="$PG_RECOVERY_SERVICE_FILE" PGPASSFILE="$PG_RECOVERY_PASSFILE" \
      pg_restore --dbname='service=worksphere-recovery' --no-password --single-transaction \
        --exit-on-error --no-owner --no-privileges --no-tablespaces
```

## Pending migrations and rollback

On a restored pre-release copy, verify the recorded migration history and run the release migrations. In production, first confirm the initial migration `20260715120000_init` is already recorded for the existing schema. Resolve any failed or drifted migration history before proceeding. Capture and verify an off-site pre-release backup, then schedule a supervised rollout with tenant writes and workers paused during the schema transition.

| Order | Migration | Confirm before admitting traffic |
|---|---|---|
| 1 | `20261211000000_invitation_lifecycle` | Check for duplicate pending invitations by organization and email. Confirm the new partial unique index is valid, the old index is gone, and `lastSentAt` exists. |
| 2 | `20261211010000_task_optimistic_concurrency` | Confirm existing tasks start at version 1. Verify task edits, status changes and stale-write 409 responses with the new clients. |
| 3 | `20261211020000_auth_session_rotation` | Confirm both session tables and foreign keys. Verify login, refresh, replay revocation and logout. Existing users need to sign in again. |

An approved migration runner can use `npm run db:deploy` with the target database supplied through its restricted environment. Prisma applies pending migrations in timestamp order. After the migration succeeds, bring API and web up together with matching analytics credentials. Verify task edits and session revocation before restarting workers.

If a migration fails, stop the rollout, preserve the database and capture the Prisma failure state. Check which migrations committed. Prefer a reviewed forward fix and use Prisma migration resolution only after confirming the actual database state. Avoid dropping the new columns, session tables or partial index as a rollback shortcut. Recreating the old invitation index can conflict with history created under the new rule. An older API may bypass both task concurrency checks and session revocation. Keep traffic paused or use a compatible fixed image. If an older auth build is explicitly approved, invalidate existing JWTs before exposing it. If recovery must return to the pre-release snapshot, restore to a new target, quantify post-snapshot data loss and follow the incident verification and cutover steps above.
