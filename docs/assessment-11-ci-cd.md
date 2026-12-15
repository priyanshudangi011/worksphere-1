# Assessment 11 — CI/CD pipeline

The WorkSphere Assessment Handbook v1.0 requires hosted lint and type checks, unit and integration tests, security or dependency scanning, Docker builds, registry publishing, staging, an approval-gated production release, and rollback evidence.

## Continuous integration

[CI](../.github/workflows/ci.yml) runs three jobs on push and pull requests. The Node job applies migrations to its disposable PostgreSQL service, runs lint, TypeScript and production builds, exercises the SDK contracts against a loopback fixture, runs API and browser component suites, and checks npm dependencies with npm audit. The analytics job runs pytest and uploads JUnit. The containers job builds and boots the stack, applies local migrations, runs Playwright and Newman, and uploads browser failure evidence when needed. Node and Python test reports are uploaded even when a test step fails.

The Node job requires the PostgreSQL, Redis and FastAPI test variables. The API report gate rejects missing or empty service-backed suites and skipped API test cases. Local test runs can still omit the integration services. [Baseline hosted checks](https://github.com/priyanshudangi011/worksphere-1/actions/runs/49582510798) · [Current candidate checks](https://github.com/priyanshudangi011/worksphere-1/pull/2/checks)

## Approve and stage an exact candidate

1. Wait for the candidate's push CI to pass. Review the full commit SHA.
2. The repository owner approves publishing that exact SHA by creating and applying the label ghcr-sha-FULL_SHA to draft PR #2. The full label is 49 characters. The workflow ignores unrelated labels, other pull requests, fork heads, other actors, and later commits on the branch. Short SHAs do not match.
3. [Staging release](../.github/workflows/staging-release.yml) checks the exact event SHA and successful push CI before publishing three release packages. The API and worker share one image. GitHub supplies the built-in token with package write only in the publisher and package read in staging. There are no long-lived registry credentials or cloud connection secrets in the workflow.
4. The publisher uses full-SHA tags, checks for an existing tag before publishing, and verifies the OCI revision label. Keep the registry digest references as the release identifiers. Registry tags are mutable outside this workflow, so deployments consume digests.
5. A separate hosted runner pulls by digest into an isolated Compose staging project. It generates its own PostgreSQL password, JWT signing key and service secret and uses local attachment storage with email disabled. It applies migrations to the disposable database and checks login, API readiness, analytics readiness, and anonymous authorization. It retains a staging evidence artifact containing the three digests, source CI run, staging run, and smoke output. The runner is ephemeral. It does not provide a persistent hosted staging URL.

GitHub currently documents GHCR container storage and bandwidth as free. New packages are private by default. Leave the package visibility alone unless publication of the package itself is separately approved. Check package access if a pre-existing package was linked to a different repository. [Container registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) · [Container billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages)

## Production promotion

[Production promotion](../.github/workflows/production-promotion.yml) is a separately dispatched approval handoff. GitHub requires the dispatch workflow to exist on the default branch. Before dispatching, configure the production-promotion environment on GitHub with a different required reviewer, self-review prevention, administrator bypass disabled, and main as the allowed deployment branch. No production secrets or deploy hooks are required for the handoff.

The job requires a successful staging run for the same commit, verifies that the staged commit is in main, checks that the environment has an independent reviewer gate, and requires an HTTPS link to the operator's verified recovery evidence. GitHub environment approval is required before the job can read the staged artifact. The job produces an operator handoff containing the approved digests. It has no step that deploys to Render or runs migrations.

Production prerequisites remain a verified PostgreSQL and attachment recovery drill, credential cutover, migration history and compatibility, an approved deployment method for the image digests, and the previous known-good digest manifest. These prerequisites must be checked by the release operator before any actual deployment.

## Failure recovery and rollback

If publishing fails, inspect the run at the approved SHA. The script accepts an existing tag only when its image reports the expected revision. An ambiguous registry error blocks publication. If staging fails, investigate using disposable data and retain the previous verified manifest. A new application commit needs a new exact-SHA approval.

To rehearse rollback locally, use two compatible image sets whose names share an API, web and analytics prefix. The script deploys the known-good set, writes synthetic PostgreSQL, Redis and attachment markers, switches to the candidate, then restores the original image IDs. The worker follows the API image.

~~~powershell
pwsh -NoProfile -File scripts/verify-image-rollback.ps1 -KnownGoodImagePrefix your-known-good -CandidateImagePrefix your-candidate
~~~

For a production recovery, use the previous verified digest manifest only when that version supports the current database schema. A code rollback does not undo a migration. If the older code is incompatible, keep traffic on a compatible version or follow the approved backup recovery procedure. Exercise the same readiness and access checks after restoring the image set. Do not point the disposable rehearsal at production state.

## Local rehearsal evidence

The disposable rollback project worksphere-a11-rollback-6c88c11c applied the four existing migrations on first startup, switched API and web image sets, then returned to the original image IDs. API readiness passed on both versions and after rollback. PostgreSQL, Redis and attachment markers survived both switches. The previous API image ID was sha256:5d2bb7c76f6045658669e4e5a742fb51d9e98a17ea7c04d285b0a1a40113e988 and the replacement was sha256:02145fb744769adda25920763f15b10990b151817549b391eaa626b0da047f0e. They are local image IDs. GHCR digests are recorded only after an authorized hosted staging run.
