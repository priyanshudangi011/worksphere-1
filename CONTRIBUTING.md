# Contributing to WorkSphere

Use a focused feature branch and descriptive commits. Open a pull request with the assessment requirement, tests, and relevant screenshots or traces. Record the original behavior and the regression test for a bug fix. Protect the default branch with required checks and review when repository permissions allow it.

Run the suites in the [README](README.md) with disposable infrastructure and synthetic fixtures. Keep provider credentials and connection strings out of source control, test fixtures, pull requests, and screenshots. Keep environment variable names documented in the example template. Confirm scope before changing a schema, starting an external integration, or releasing.

To resolve conflicts, preserve both independently intended changes, rerun the tests affected by the overlap, and explain the resolution in the PR. The [Assessment 10 guide](docs/assessment-10-git-collaboration.md) includes a disposable conflict rehearsal and verified repository settings.

The `main` ruleset requires a pull request and passing `node`, `analytics`, and `containers` checks. It blocks force pushes and branch deletion. Release review also requires an independent reviewer with write access. Request code-owner review when an eligible code owner differs from the PR author. Record reviewer availability and release evidence on the release issue.
