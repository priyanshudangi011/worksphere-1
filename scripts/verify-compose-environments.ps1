#Requires -Version 7.0
param(
    [ValidateRange(1024, 65535)][int]$StagingWebPort = 13300,
    [ValidateRange(1024, 65535)][int]$StagingAnalyticsPort = 18300
)

$ErrorActionPreference = 'Stop'
$ports = @(3000, 4000, 5433, 6379, 8000, $StagingWebPort, $StagingAnalyticsPort)
if (($ports | Sort-Object -Unique).Count -ne $ports.Count) { throw 'Rehearsal ports must be distinct.' }
foreach ($port in $ports) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
    try { $listener.Start() }
    catch { throw "Loopback port $port is occupied or reserved. Free the developer port or choose an alternate staging port." }
    finally { $listener.Stop() }
}
$root = Split-Path -Parent $PSScriptRoot
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 8)
$localProject = "worksphere-a09-local-$suffix"
$stagingProject = "worksphere-a09-stage-$suffix"
$localNetwork = New-TemporaryFile
$stageNetwork = New-TemporaryFile
$localFiles = @('-f', "$root/docker-compose.yml", '-f', $localNetwork.FullName)
$stageFiles = @('-f', "$root/docker-compose.yml", '-f', "$root/docker-compose.staging.yml", '-f', $stageNetwork.FullName)
$emptyEnv = New-TemporaryFile
$keys = @('JWT_SECRET', 'ANALYTICS_SERVICE_SECRET', 'WORKSPHERE_POSTGRES_PASSWORD',
    'STORAGE_DRIVER', 'RESEND_API_KEY', 'WORKSPHERE_STAGING_WEB_PORT', 'WORKSPHERE_STAGING_ANALYTICS_PORT')
$saved = @{}
foreach ($key in $keys) { $saved[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }

function Compose([string]$project, [string[]]$files, [string[]]$command) {
    & docker compose --env-file $emptyEnv.FullName --project-directory $root -p $project @files @command
    if ($LASTEXITCODE) { throw "Compose failed for $project ($($command[0]))." }
}

function Set-IsolatedCredentials {
    foreach ($name in @('JWT_SECRET', 'ANALYTICS_SERVICE_SECRET', 'WORKSPHERE_POSTGRES_PASSWORD')) {
        [Environment]::SetEnvironmentVariable($name, [Guid]::NewGuid().ToString('N'), 'Process')
    }
    $env:STORAGE_DRIVER = 'local'
    $env:RESEND_API_KEY = ''
}

function Assert-HttpStatus([string]$uri, [int]$status) {
    $result = Invoke-WebRequest -Uri $uri -SkipHttpErrorCheck -TimeoutSec 8
    if ($result.StatusCode -ne $status) { throw "Expected HTTP $status for $uri, got $($result.StatusCode)." }
}

function Assert-InternalStatus([string]$path, [int]$status) {
    $probe = "fetch('http://127.0.0.1:4000$path',{signal:AbortSignal.timeout(6000)}).then(r=>process.exit(r.status === $status ? 0 : 1)).catch(()=>process.exit(1))"
    Compose $stagingProject $stageFiles @('exec', '-T', 'api', 'node', '-e', $probe)
}

function Assert-Equal([string]$expected, [string]$actual, [string]$message) {
    if ($expected -cne $actual) { throw $message }
}

try {
    # Small disjoint subnets also work on hosts with exhausted default pools.
    $octet = Get-Random -Minimum 1 -Maximum 255
    foreach ($environment in @(@{ File = $localNetwork; Offset = 0 }, @{ File = $stageNetwork; Offset = 64 })) {
        @"
networks:
  web:
    ipam:
      config: [{ subnet: '10.253.$octet.$($environment.Offset)/28' }]
  data:
    ipam:
      config: [{ subnet: '10.253.$octet.$($environment.Offset + 16)/28' }]
  analytics:
    ipam:
      config: [{ subnet: '10.253.$octet.$($environment.Offset + 32)/28' }]
"@ | Set-Content -LiteralPath $environment.File.FullName
    }
    $env:WORKSPHERE_STAGING_WEB_PORT = "$StagingWebPort"
    $env:WORKSPHERE_STAGING_ANALYTICS_PORT = "$StagingAnalyticsPort"
    [Environment]::SetEnvironmentVariable('ANALYTICS_SERVICE_SECRET', $null, 'Process')
    $env:JWT_SECRET = [Guid]::NewGuid().ToString('N')
    & docker compose --env-file $emptyEnv.FullName --project-directory $root -p $localProject @localFiles config --quiet 2>$null
    if ($LASTEXITCODE -eq 0) { throw 'Compose accepted a missing analytics service secret.' }
    Write-Output 'PASS required environment validation'

    Set-IsolatedCredentials
    Compose $localProject $localFiles @('up', '-d', '--build', '--wait', '--wait-timeout', '120')
    Compose $localProject $localFiles @('exec', '-T', 'api', 'npm', 'run', 'db:deploy')
    Assert-HttpStatus 'http://localhost:3000/login' 200
    Assert-HttpStatus 'http://localhost:3000/api/v1/ready' 200
    Write-Output 'PASS fresh developer startup, migrations and HTTP readiness'

    Set-IsolatedCredentials
    Compose $stagingProject $stageFiles @('up', '-d', '--build', '--wait', '--wait-timeout', '120')
    Compose $stagingProject $stageFiles @('exec', '-T', 'api', 'npm', 'run', 'db:deploy')
    $origin = "http://localhost:$StagingWebPort"
    Assert-HttpStatus "$origin/login" 200
    Assert-HttpStatus "$origin/api/v1/admin/summary" 401
    Assert-HttpStatus "http://localhost:$StagingAnalyticsPort/ready" 200
    foreach ($service in @('web', 'api', 'worker', 'analytics')) {
        if ((Compose $stagingProject $stageFiles @('exec', '-T', $service, 'id', '-u')) -eq '0') {
            throw "$service runs as root."
        }
    }
    foreach ($service in @('postgres', 'redis')) {
        $status = Compose $stagingProject $stageFiles @('exec', '-T', $service, 'cat', '/proc/1/status')
        if (($status | Where-Object { $_ -match '^Uid:\s+[1-9]\d*\s' }).Count -ne 1) {
            throw "$service runs as root."
        }
    }
    $runtime = Compose $stagingProject $stageFiles @('ps', '--format', 'json')
    $services = $runtime | ForEach-Object { $_ | ConvertFrom-Json }
    foreach ($service in @('api', 'worker', 'postgres', 'redis')) {
        $descriptor = $services | Where-Object Service -eq $service
        if (!$descriptor -or ($descriptor.Publishers | Where-Object PublishedPort -gt 0)) {
            throw "$service is missing or published on the staging host."
        }
    }
    $internal = & docker network inspect "${stagingProject}_data" --format '{{.Internal}}'
    if ($LASTEXITCODE) { throw 'Could not inspect staging data network.' }
    Assert-Equal 'true' $internal 'The staging data network is not internal.'
    $secretHashes = @{}
    foreach ($project in @($localProject, $stagingProject)) {
        $files = if ($project -eq $localProject) { $localFiles } else { $stageFiles }
        $secretHashes[$project] = Compose $project $files @('exec', '-T', 'api', 'node', '-e',
            'const c=require("node:crypto");for(const k of ["JWT_SECRET","ANALYTICS_SERVICE_SECRET","DATABASE_URL"]) console.log(c.createHash("sha256").update(process.env[k]).digest("hex"))')
    }
    for ($i = 0; $i -lt 3; $i++) {
        if ($secretHashes[$localProject][$i] -eq $secretHashes[$stagingProject][$i]) { throw 'An environment credential is shared.' }
    }
    Write-Output 'PASS staging fresh boot, non-root service processes, internal network, protected API and distinct credentials'

    $headers = @{ Origin = $origin }
    $registration = @{
        email = "assessment09-$suffix@example.test"
        name = 'Assessment 09 Operator'
        password = [Guid]::NewGuid().ToString('N')
    } | ConvertTo-Json -Compress
    $account = Invoke-WebRequest "$origin/api/v1/auth/register" -Method Post -Headers $headers -ContentType 'application/json' -Body $registration
    # The .NET cookie jar does not send Secure cookies over loopback HTTP.
    # Reuse this disposable account's short-lived token only in the local check.
    $access = [regex]::Match(($account.Headers['Set-Cookie'] -join ';'), '\bworksphere_access=([^;]+)')
    if (!$access.Success) { throw 'Staging registration did not return an access cookie.' }
    $headers.Authorization = "Bearer $($access.Groups[1].Value)"
    $organization = Invoke-RestMethod "$origin/api/v1/organizations" -Method Post -Headers $headers -ContentType 'application/json' -Body '{"name":"Assessment 09 staging"}'
    $jobsUrl = "$origin/api/v1/organizations/$($organization.organization.id)/analytics/summary/jobs"

    $create = 'CREATE TABLE assessment09_marker (value text NOT NULL); INSERT INTO assessment09_marker VALUES (''stage-only'');'
    Compose $stagingProject $stageFiles @('exec', '-T', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'worksphere', '-d', 'worksphere', '-qc', $create)
    $check = "SELECT to_regclass('public.assessment09_marker') IS NULL;"
    Assert-Equal 't' (Compose $localProject $localFiles @('exec', '-T', 'postgres', 'psql', '-U', 'worksphere', '-d', 'worksphere', '-Atc', $check)) 'Staging database state leaked into local.'
    Compose $stagingProject $stageFiles @('exec', '-T', 'redis', 'redis-cli', 'SET', 'assessment09-marker', 'stage-only') | Out-Null
    Compose $stagingProject $stageFiles @('exec', '-T', 'api', 'sh', '-c', 'printf stage-only > /app/apps/api/uploads/assessment09-marker')
    Assert-Equal 'stage-only' (Compose $stagingProject $stageFiles @('exec', '-T', 'worker', 'cat', '/app/apps/api/uploads/assessment09-marker')) 'API and worker do not share the attachment volume.'

    Compose $stagingProject $stageFiles @('stop', 'postgres')
    Assert-InternalStatus '/api/v1/health' 200
    Assert-InternalStatus '/api/v1/ready' 503
    Compose $stagingProject $stageFiles @('up', '-d', '--wait', '--wait-timeout', '120', 'postgres')
    Assert-InternalStatus '/api/v1/ready' 200
    Write-Output 'PASS API remains live during PostgreSQL outage, reports unready and recovers'

    Compose $stagingProject $stageFiles @('stop', 'redis', 'analytics')
    Assert-HttpStatus "$origin/login" 200
    Assert-InternalStatus '/api/v1/ready' 200
    $unavailable = Invoke-WebRequest $jobsUrl -Method Post -Headers $headers -TimeoutSec 8 -SkipHttpErrorCheck
    if ($unavailable.StatusCode -ne 503) { throw 'Queue request did not return HTTP 503 during the Redis outage.' }
    Compose $stagingProject $stageFiles @('up', '-d', '--wait', '--wait-timeout', '120', 'redis', 'analytics')
    Assert-HttpStatus "http://localhost:$StagingAnalyticsPort/ready" 200
    Assert-Equal 'PONG' (Compose $stagingProject $stageFiles @('exec', '-T', 'redis', 'redis-cli', 'PING')) 'Redis failed to recover.'
    $job = Invoke-RestMethod $jobsUrl -Method Post -Headers $headers -TimeoutSec 10
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        Start-Sleep -Milliseconds 500
        $result = Invoke-RestMethod "$jobsUrl/$($job.jobId)" -Headers $headers -TimeoutSec 8
        if ($result.status -in @('failed', 'expired')) { throw 'The staging worker could not finish the queued analytics job.' }
    } until ($result.status -eq 'completed' -or [DateTime]::UtcNow -ge $deadline)
    Assert-Equal 'completed' $result.status 'No completed analytics job after dependency recovery.'
    Write-Output 'PASS Redis and analytics recovery, including an authenticated job completed by the worker'

    Compose $stagingProject $stageFiles @('stop', '-t', '20')
    foreach ($service in @('api', 'worker', 'web', 'analytics')) {
        $id = Compose $stagingProject $stageFiles @('ps', '-aq', $service)
        $exit = & docker inspect $id --format '{{.State.ExitCode}}'
        # Next.js and Uvicorn can report 128 + SIGTERM after their shutdown handlers.
        $expected = if ($service -in @('web', 'analytics')) { @('0', '143') } else { @('0') }
        if ($LASTEXITCODE -or $exit -notin $expected) {
            throw "$service did not stop cleanly (exit $exit)."
        }
        Write-Output "PASS $service SIGTERM exit $exit"
    }
    Compose $stagingProject $stageFiles @('up', '-d', '--force-recreate', '--wait', '--wait-timeout', '120')
    $read = 'SELECT value FROM assessment09_marker;'
    Assert-Equal 'stage-only' (Compose $stagingProject $stageFiles @('exec', '-T', 'postgres', 'psql', '-U', 'worksphere', '-d', 'worksphere', '-Atc', $read)) 'PostgreSQL marker was lost.'
    Assert-Equal 'stage-only' (Compose $stagingProject $stageFiles @('exec', '-T', 'redis', 'redis-cli', 'GET', 'assessment09-marker')) 'Redis AOF marker was lost.'
    Assert-Equal 'stage-only' (Compose $stagingProject $stageFiles @('exec', '-T', 'api', 'cat', '/app/apps/api/uploads/assessment09-marker')) 'Attachment marker was lost.'
    Assert-HttpStatus "$origin/login" 200
    Write-Output 'PASS PostgreSQL, Redis AOF and attachment bytes persisted after container recreation'
} finally {
    foreach ($project in @($localProject, $stagingProject)) {
        $files = if ($project -eq $localProject) { $localFiles } else { $stageFiles }
        & docker compose --env-file $emptyEnv.FullName --project-directory $root -p $project @files stop -t 20
    }
    foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key, $saved[$key], 'Process') }
    Remove-Item -LiteralPath $emptyEnv.FullName, $localNetwork.FullName, $stageNetwork.FullName
    Write-Output "Rehearsal projects (volumes retained): $localProject, $stagingProject"
}
