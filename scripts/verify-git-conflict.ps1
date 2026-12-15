#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("worksphere-a10-conflict-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null

function Invoke-RehearsalGit {
    & git -C $scratch @args
    if ($LASTEXITCODE -ne 0) { throw "Disposable Git rehearsal failed at $($args[0])." }
}

Invoke-RehearsalGit init --quiet --initial-branch=codex/conflict-base
Invoke-RehearsalGit config --local user.name 'Assessment 10 rehearsal'
Invoke-RehearsalGit config --local user.email 'assessment-10@example.test'
Invoke-RehearsalGit config --local commit.gpgsign false
Invoke-RehearsalGit config --local core.hooksPath (Join-Path $scratch 'disabled-hooks')
$policy = Join-Path $scratch 'review-policy.txt'

'review=unassigned' | Set-Content -LiteralPath $policy
Invoke-RehearsalGit add -- review-policy.txt
Invoke-RehearsalGit commit --quiet -m 'Seed disposable review policy'
Invoke-RehearsalGit branch codex/conflict-approval

Invoke-RehearsalGit switch --quiet -c codex/conflict-checks
'review=passing-ci' | Set-Content -LiteralPath $policy
Invoke-RehearsalGit commit --quiet -am 'Require passing CI in the exercise'
$checksParent = Invoke-RehearsalGit rev-parse HEAD

Invoke-RehearsalGit switch --quiet codex/conflict-approval
'review=independent-approval' | Set-Content -LiteralPath $policy
Invoke-RehearsalGit commit --quiet -am 'Require independent approval in the exercise'
$approvalParent = Invoke-RehearsalGit rev-parse HEAD

& git -C $scratch merge --no-edit codex/conflict-checks
if ($LASTEXITCODE -ne 1) { throw 'Expected Git to report a content conflict.' }
$unmerged = @(Invoke-RehearsalGit diff --name-only --diff-filter=U)
if ($unmerged.Count -ne 1 -or $unmerged[0] -ne 'review-policy.txt') {
    throw 'The expected review-policy conflict was not observed.'
}
Write-Output 'PASS Git reported one genuine content conflict in review-policy.txt.'

$resolution = @('review=independent-approval', 'review=passing-ci')
$resolution | Set-Content -LiteralPath $policy
Invoke-RehearsalGit add -- review-policy.txt
Invoke-RehearsalGit diff --cached --check
Invoke-RehearsalGit commit --quiet -m 'Resolve review policy by preserving approval and CI requirements'

$parents = (Invoke-RehearsalGit show -s --format=%P HEAD) -split ' '
if ($parents.Count -ne 2 -or $parents[0] -ne $approvalParent -or $parents[1] -ne $checksParent) {
    throw 'The resolution commit did not preserve both feature histories.'
}
$contents = @(Invoke-RehearsalGit show HEAD:review-policy.txt)
if (($contents -join '|') -ne ($resolution -join '|') -or
    @(Invoke-RehearsalGit status --porcelain).Count -ne 0 -or
    @(Invoke-RehearsalGit remote).Count -ne 0) {
    throw 'The resolved repository contents or isolation do not match the exercise.'
}
Write-Output 'PASS Resolved merge has both parents, both policy entries, a clean tree, and no remote.'
Invoke-RehearsalGit log --graph --oneline --all
Write-Output "Disposable evidence checkout: $scratch"
