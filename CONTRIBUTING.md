# Contributing to WorkSphere

Use a focused feature branch and descriptive commits. Open a pull request with the assessment requirement, tests, and relevant screenshots or traces. Record the original behavior and the regression test for a bug fix. Protect the default branch with required checks and review when repository permissions allow it.

Run the suites in the [README](README.md) with disposable infrastructure and synthetic fixtures. Keep provider credentials and connection strings out of source control, test fixtures, pull requests, and screenshots. Keep environment variable names documented in the example template. Confirm scope before changing a schema, starting an external integration, or releasing.

To resolve conflicts, preserve both independently intended changes, rerun the tests affected by the overlap, and explain the resolution in the PR. The project owner must nominate actual code owners and enable repository protections before they are recorded as implemented.

For the release branch review, require a pull request into `main`, the CI jobs `node`, `analytics`, and `containers`, and an independent reviewer with write access. Request code-owner review when the code owner is someone other than the PR author. Disable force pushes and branch deletion. Confirm the actual check names and plan support in GitHub before enabling the rule, and record the resulting settings on the release issue. A repository administrator or code owner cannot satisfy the independent review by approving their own PR.
