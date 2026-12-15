# Production release approval checklist

**Status: BLOCKED.** The new credential was staged with Render's **Save only**. The active credential and the first-startup behavior of a Docker Command change remain unverified. The previously reported live artifact is `a0e50d9`.

- [ ] Obtain written Render support confirmation about deployment triggers, existing artifact reuse and atomic activation of the staged credential and migration-free command.
- [ ] Inventory all database consumers and attachment storage. Verify durable encrypted database and attachment recovery copies and perform a disposable restore.
- [ ] Verify the production migration history through a separately authorized read-only procedure. Review pending SQL and confirm a recovery route.
- [ ] Approve the credential cutover separately. Verify database-backed API reads and worker access under the new role. Treat `/health` as liveness.
- [ ] Approve compromised credential revocation separately after all consumers move to the new role and old-role connection counts are zero.
- [ ] Approve the coordinated Express, Web and FastAPI rollout separately, with migration execution scheduled explicitly.
- [ ] Capture login, refresh, logout, invite, stale edit, worker delivery, attachment and analytics smoke results. Verify health and readiness and review redacted logs.

Render rollback can restore the target deployment's Docker command and environment variables. Rehearse a recovery path that keeps the migration-free command and a valid credential. See the [backup and recovery runbook](postgresql-recovery.md).

## Release and rollback sequence

1. Record the reviewed commit, hosted CI result, app image digests, staging run, and the current live deployment ID for each Render service. Compare the approved source tree under `apps/web` with the candidate used in staging. Keep the candidate on a review branch until all automatically linked production branches are confirmed safe.
2. Record the checksums and location of the recoverable encrypted database and attachment copies. Restore them into disposable targets and check both data and file references. Confirm the active database role, pending migration history, and the exact activation sequence before revoking any credential.
3. Obtain the maintainer's explicit go decision on the release issue for the recorded commit and migration window. Keep normal process startup migration-free for the controlled rollout. Run the accepted migration sequence once through the designated runner. Coordinate the Express and FastAPI contracts, then verify the Web and worker.
4. Compare Render's live commit to the approved candidate and repeat the staged screenshot journeys at the same sizes with authorized test accounts. Verify the five roles, login/refresh/logout, invitations, task conflict reconciliation, attachment reads, worker delivery, and analytics. Use synthetic fixtures and redact identifiers from retained evidence.
5. Stop on a failed migration, authentication or isolation failure, or unreadable attachment. Classify the failure as an application rollback or a data-recovery incident before acting. Reuse only an artifact with a confirmed compatible schema, valid credential and safe startup command. Keep the affected service stopped from accepting new writes if data recovery is required. Record the commands, outcome, and approval on the release issue.
