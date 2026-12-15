#Requires -Version 7.0
param(
    [Parameter(Mandatory)][string]$KnownGoodImagePrefix,
    [Parameter(Mandatory)][string]$CandidateImagePrefix,
    [int]$WebPort = 13400,
    [int]$AnalyticsPort = 18400
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$project = 'worksphere-a11-rollback-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$network = New-TemporaryFile
$emptyEnv = New-TemporaryFile
$base = @('compose','--env-file',$emptyEnv.FullName,'--project-directory',$root,'-p',$project,
    '-f',"$root/docker-compose.yml",'-f',"$root/docker-compose.staging.yml",
    '-f',"$root/docker-compose.release-images.yml",'-f',$network.FullName)
$names = @('JWT_SECRET','ANALYTICS_SERVICE_SECRET','WORKSPHERE_POSTGRES_PASSWORD','RESEND_API_KEY','STORAGE_DRIVER',
    'WORKSPHERE_STAGING_WEB_PORT','WORKSPHERE_STAGING_ANALYTICS_PORT','RELEASE_API_IMAGE','RELEASE_WEB_IMAGE','RELEASE_ANALYTICS_IMAGE')
$old = @{}
foreach ($name in $names) { $old[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }

function Compose {
    & docker @base @args
    if ($LASTEXITCODE) { throw "Disposable rollback stage failed ($($args[0]))." }
}

function Select-LocalImages([string]$prefix) {
    $env:RELEASE_API_IMAGE = "$prefix-api"
    $env:RELEASE_WEB_IMAGE = "$prefix-web"
    $env:RELEASE_ANALYTICS_IMAGE = "$prefix-analytics"
    $refs = @{ api=$env:RELEASE_API_IMAGE; worker=$env:RELEASE_API_IMAGE; web=$env:RELEASE_WEB_IMAGE; analytics=$env:RELEASE_ANALYTICS_IMAGE }
    $expected = @{}
    foreach ($service in $refs.Keys) {
        $expected[$service] = & docker image inspect --format '{{.Id}}' $refs[$service]
        if ($LASTEXITCODE) { throw "The rehearsal image is unavailable for $service." }
    }
    return $expected
}

function Assert-SelectedImages($expected) {
    foreach ($service in $expected.Keys) {
        $id = Compose ps -q $service
        $actual = & docker inspect --format '{{.Image}}' $id
        if ($LASTEXITCODE -or $actual -ne $expected[$service]) { throw "Wrong image for $service." }
        Write-Output "$service image ID: $actual"
    }
    $ready = Invoke-WebRequest "http://localhost:$WebPort/api/v1/ready" -TimeoutSec 10
    if ($ready.StatusCode -ne 200) { throw 'The API did not become ready.' }
}

function Assert-Data {
    $row = Compose exec -T postgres psql -U worksphere -d worksphere -Atc 'SELECT marker FROM assessment11_rollback;'
    $cache = Compose exec -T redis redis-cli GET assessment11-rollback
    $file = Compose exec -T worker cat /app/apps/api/uploads/assessment11-rollback
    if ($row -ne 'unchanged' -or $cache -ne 'unchanged' -or $file -ne 'unchanged') {
        throw 'A rollback persistence marker was lost.'
    }
}

try {
    $octet = Get-Random -Minimum 1 -Maximum 255
    @"
networks:
  web:
    ipam:
      config: [{subnet: '10.252.$octet.0/28'}]
  data:
    ipam:
      config: [{subnet: '10.252.$octet.16/28'}]
  analytics:
    ipam:
      config: [{subnet: '10.252.$octet.32/28'}]
"@ | Set-Content -LiteralPath $network.FullName
    $env:JWT_SECRET = [guid]::NewGuid().ToString('N')
    $env:ANALYTICS_SERVICE_SECRET = [guid]::NewGuid().ToString('N')
    $env:WORKSPHERE_POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
    $env:RESEND_API_KEY = ''
    $env:STORAGE_DRIVER = 'local'
    $env:WORKSPHERE_STAGING_WEB_PORT = "$WebPort"
    $env:WORKSPHERE_STAGING_ANALYTICS_PORT = "$AnalyticsPort"
    $candidate = Select-LocalImages $CandidateImagePrefix
    $baseline = Select-LocalImages $KnownGoodImagePrefix
    if ($baseline.api -eq $candidate.api -or $baseline.web -eq $candidate.web) { throw 'Use distinct API and web builds.' }

    Compose up -d --no-build --pull never --wait --wait-timeout 120
    Compose exec -T api npm run db:deploy
    Compose exec -T postgres psql -v ON_ERROR_STOP=1 -U worksphere -d worksphere -qc "CREATE TABLE assessment11_rollback (marker text); INSERT INTO assessment11_rollback VALUES ('unchanged');"
    Compose exec -T redis redis-cli SET assessment11-rollback unchanged | Out-Null
    Compose exec -T api sh -c 'printf unchanged > /app/apps/api/uploads/assessment11-rollback'
    Write-Output 'Known-good deployment:'
    Assert-SelectedImages $baseline

    [void](Select-LocalImages $CandidateImagePrefix)
    Compose up -d --no-deps --no-build --pull never --wait --wait-timeout 120 api web analytics worker
    Write-Output 'Replacement deployment:'
    Assert-SelectedImages $candidate
    Assert-Data

    [void](Select-LocalImages $KnownGoodImagePrefix)
    Compose up -d --no-deps --no-build --pull never --wait --wait-timeout 120 api web analytics worker
    Write-Output 'Rollback deployment:'
    Assert-SelectedImages $baseline
    Assert-Data
    Write-Output 'PASS rollback restored the known-good image IDs and preserved PostgreSQL, Redis and attachment state without a rollback migration.'
} finally {
    if ($env:RELEASE_API_IMAGE -and $env:RELEASE_WEB_IMAGE -and $env:RELEASE_ANALYTICS_IMAGE) { Compose stop }
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $old[$name], 'Process') }
    Remove-Item -LiteralPath $network.FullName, $emptyEnv.FullName
    Write-Output "Disposable rollback project: $project (volumes retained)"
}
