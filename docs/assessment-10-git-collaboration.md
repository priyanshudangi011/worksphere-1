# Assessment 10 — Git and engineering collaboration

The WorkSphere Assessment Handbook v1.0 requires feature branches, meaningful commits, pull requests, code owners, branch protection, review checklists, issue tracking, and conflict resolution with readable history.

## GitHub evidence

| Requirement | Status | Evidence |
|---|---|---|
| Feature branch, history, and pull request | Verified | The candidate branch targets main in open draft [PR #2](https://github.com/priyanshudangi011/worksphere-1/pull/2). Its [commit history](https://github.com/priyanshudangi011/worksphere-1/pull/2/commits) contains separate release preparation, queue shutdown, safe sign-in, provider recovery, and environment verification commits. |
| Review checklist and contribution guide | Verified | [Contribution guide](../CONTRIBUTING.md), [PR checklist](../.github/pull_request_template.md), and [assessment issue template](../.github/ISSUE_TEMPLATE/assessment-gap.md) document scope, tests, operational effects, and evidence. |
| Eligible ownership | Verified on the candidate | The candidate [CODEOWNERS](../.github/CODEOWNERS) names the repository administrator, whose write access was verified through GitHub. GitHub [reported no CODEOWNERS errors](https://api.github.com/repos/priyanshudangi011/worksphere-1/codeowners/errors?ref=codex%2Fassessment-v1-final-20261214). The designated owner also authored PR #2. |
| Automatic code-owner routing and independent review | Blocked | The sole collaborator with write access authored PR #2, which has zero submitted reviews. GitHub uses CODEOWNERS from the [PR base branch](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners#codeowners-and-forks). Current main has no CODEOWNERS file, and a draft does not automatically request review. |
| Branch protection | Verified | Active [ruleset 29597868](https://github.com/priyanshudangi011/worksphere-1/rules/29597868) targets only main. It requires a pull request and passing GitHub Actions checks node, analytics, and containers. It blocks force pushes and branch deletion. |
| Issue tracking | Verified | [Issue #1](https://github.com/priyanshudangi011/worksphere-1/issues/1) is open. PR #2 references it, and GitHub records PR #2 as a cross-reference on the issue timeline. |
| Hosted CI | Verified baseline | Commit [0f1eae5](https://github.com/priyanshudangi011/worksphere-1/commit/0f1eae50027e9403c1072b496d9d54f912fe1763) passed all three jobs on [push](https://github.com/priyanshudangi011/worksphere-1/actions/runs/49578058540) and [pull request](https://github.com/priyanshudangi011/worksphere-1/actions/runs/49578081540). Follow the [PR checks](https://github.com/priyanshudangi011/worksphere-1/pull/2/checks) for the current head. |

GitHub Free supports branch rulesets and CODEOWNERS for this public repository. Independent approval is still a human release requirement. The ruleset has zero enforced approvals because the PR author is currently the only eligible collaborator. The repository owner can nominate a separate collaborator with write access. [GitHub ruleset availability](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)

## Reproduce the merge conflict

Run from the repository root with PowerShell 7 and Git installed.

~~~powershell
pwsh -NoProfile -File scripts/verify-git-conflict.ps1
~~~

The script initializes a temporary Git repository with no remote. Two branches edit the same review-policy line. The script asserts that Git reports a content conflict, preserves both independent requirements in the resolution, and verifies a two-parent merge commit and a clean tree.

The observed run produced merge c01dcb5 with parents 3f5b8a6 and 6c090ea. These are local exercise commits. The script prints the retained evidence directory and the Git graph.

## Learner demonstration

Show issue #1, the draft PR's commits and checks, the active main ruleset, and the Git graph from the conflict rehearsal. Explain how the two policy edits were reconciled. Record a genuine independent review when a separate collaborator is available.
