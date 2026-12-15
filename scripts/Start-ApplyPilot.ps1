[CmdletBinding()]
param([int]$TimeoutSeconds = 180, [switch]$CheckOnly, [int]$PauseBelowMiB = 1792, [int]$ResumeAboveMiB = 2304)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
function Get-EnvValue([string]$Name,[string]$Default) {
    $escaped=[regex]::Escape($Name)
    $line=Get-Content -LiteralPath '.env' | Where-Object { $_ -match "^\s*$escaped\s*=" } | Select-Object -First 1
    if (-not $line) { return $Default }
    $value=([string]$line).Substring(([string]$line).IndexOf('=')+1).Trim()
    if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) { $value=$value.Substring(1,$value.Length-2) }
    return $value
}
try {
    if (-not (Test-Path '.env')) { throw 'The .env file is missing. Copy .env.example to .env and set unique local secrets; do not share the file.' }
    $fixtureExecutorEnabled=(Get-EnvValue 'AP_BROWSER_EXECUTOR_ENABLED' 'false') -eq 'true'
    $fixtureExecutorToken=Get-EnvValue 'AP_BROWSER_EXECUTOR_TOKEN' ''
    if ($fixtureExecutorEnabled -and $fixtureExecutorToken.Length -lt 32) { throw 'Fixture execution is enabled, but AP_BROWSER_EXECUTOR_TOKEN is missing or too short. No service was started.' }
    $llmProvider=Get-EnvValue 'LLM_PROVIDER' 'none'
    $ollamaStartMinimum=[int](Get-EnvValue 'AP_OLLAMA_START_MIN_FREE_MIB' '4608')
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker CLI is missing. Install Docker Desktop, then rerun this script.' }
    docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) {
        if (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue) { throw 'Docker Desktop is open, but Docker Engine is not ready. Wait for the engine, then rerun.' }
        throw 'Docker Desktop is closed. Open Docker Desktop, wait for the engine to become ready, then rerun.'
    }

    docker compose config --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Compose configuration validation failed. No services were started.' }
    foreach ($volume in 'applypilot_postgres_data','applypilot_redis_data','applypilot_resume_data') {
        docker volume inspect $volume *> $null
        if ($LASTEXITCODE -ne 0) { throw "Expected existing volume '$volume' is missing. Refusing to start Compose, which could create an empty replacement." }
    }

    # Require and revalidate the paired database + document backup before starting any service.
    $backupDir = Join-Path $env:LOCALAPPDATA 'ApplyPilot\backups'
    $latestManifest = Get-ChildItem -LiteralPath $backupDir -Filter 'applypilot-*.manifest.json' -File -ErrorAction SilentlyContinue |
        Sort-Object -Property LastWriteTimeUtc -Descending | Select-Object -First 1
    if ($latestManifest) { $manifestPath = $latestManifest.FullName } else { $manifestPath = Join-Path $backupDir 'applypilot-pair-20261104-213400.manifest.json' }
    if (-not (Test-Path -LiteralPath $manifestPath)) { throw "Verified paired backup manifest missing: $manifestPath" }
    try { $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json -ErrorAction Stop } catch { throw "Paired backup manifest is invalid JSON: $manifestPath" }
    foreach ($field in @('databaseDump','resumeArchive','postgresVersion','flywayVersion','recordCounts')) { if ($null -eq $manifest.$field) { throw "Paired backup manifest is missing '$field'." } }
    $dumpPath = Join-Path $backupDir ([string]$manifest.databaseDump.file)
    $resumeArchivePath = Join-Path $backupDir ([string]$manifest.resumeArchive.file)
    foreach ($path in @($dumpPath,$resumeArchivePath)) { if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Paired backup file missing: $path" }; if ((Get-Item -LiteralPath $path).Length -le 0) { throw "Paired backup file is empty: $path" } }
    $dumpHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $dumpPath).Hash.ToLowerInvariant()
    $resumeHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $resumeArchivePath).Hash.ToLowerInvariant()
    if ($dumpHash -ne $manifest.databaseDump.sha256.ToLowerInvariant()) { throw 'Database dump checksum does not match paired manifest.' }
    if ($resumeHash -ne $manifest.resumeArchive.sha256.ToLowerInvariant()) { throw 'Resume archive checksum does not match paired manifest.' }
    if ($manifest.postgresVersion -ne '16.15' -or [string]$manifest.flywayVersion -notmatch '^\d+$') { throw 'Paired backup metadata must identify PostgreSQL 16.15 and a numeric Flyway version.' }
    docker image inspect postgres:16-alpine *> $null
    if ($LASTEXITCODE -ne 0) { throw 'The local PostgreSQL image needed to verify the backup is unavailable; no service was started.' }
    $checkName = 'applypilot-prestart-' + [guid]::NewGuid().ToString('N').Substring(0,12)
    docker run -d --pull never --name $checkName postgres:16-alpine sleep 300 *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start temporary backup verifier; no Compose service was started.' }
    try {
        docker cp $dumpPath "${checkName}:/tmp/database.dump" *> $null
        if ($LASTEXITCODE -ne 0) { throw 'Could not stage existing backup for archive validation; no Compose service was started.' }
        docker exec $checkName pg_restore --list /tmp/database.dump *> $null
        if ($LASTEXITCODE -ne 0) { throw 'The newest database backup failed pg_restore validation; no Compose service was started.' }
        docker cp $resumeArchivePath "${checkName}:/tmp/resumes.tar.gz" *> $null
        if ($LASTEXITCODE -ne 0) { throw 'Could not stage resume archive for validation; no Compose service was started.' }
        docker exec $checkName tar -tzf /tmp/resumes.tar.gz *> $null
        if ($LASTEXITCODE -ne 0) { throw 'The paired resume archive failed tar listing; no Compose service was started.' }
    } finally { docker rm -f $checkName *> $null }
    Write-Host "PASS: verified paired backup manifest, database dump, and resume archive ($($manifest.databaseDump.file), $($manifest.resumeArchive.file))." -ForegroundColor Green

    # Do not silently serve an old image when the checked-out source has newer
    # application changes. Routine startup never builds images.
    foreach ($imageCheck in @(
        @{ Service='API'; Image='applypilot-api:latest'; SourcePath='backend/src/main' },
        @{ Service='Web'; Image='applypilot-web:latest'; SourcePath='frontend/src' }
    )) {
        $sourceCommitText = (& git log -1 --format=%cI -- $imageCheck.SourcePath 2>$null)
        if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace([string]$sourceCommitText)) { throw "Could not verify the latest $($imageCheck.Service) source revision; no Compose services were started." }
        $imageData = @(& docker image inspect $imageCheck.Image 2>$null | ConvertFrom-Json)
        if ($LASTEXITCODE -ne 0 -or $imageData.Count -eq 0) { throw "The existing $($imageCheck.Service) image is missing; routine startup will not build it." }
        $sourceCommitTime = [DateTimeOffset]::Parse(([string]$sourceCommitText).Trim(), [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).UtcDateTime
        # ConvertFrom-Json already parses Docker's ISO timestamp into a UTC DateTime.
        # Casting it to string first would apply the machine's locale and can swap month/day.
        $imageCreatedTime = ([DateTime]$imageData[0].Created).ToUniversalTime()
        if ($imageCreatedTime -lt $sourceCommitTime) { throw "The existing $($imageCheck.Service) image predates the latest source change. Refusing to start outdated code; routine startup will not rebuild it." }
    }
    Write-Host 'PASS: existing API and web images are not older than their current source.' -ForegroundColor Green

    # Normal startup starts dependencies. CheckOnly verifies the existing containers
    # without changing service state, so it is safe to run during local diagnostics.
    if (-not $CheckOnly) {
        docker compose up -d --no-build postgres redis document-worker
        if ($LASTEXITCODE -ne 0) { throw 'Could not start PostgreSQL, Redis, and document worker.' }
        if ($fixtureExecutorEnabled) {
            docker compose --profile fixture-execution up -d --no-build browser-executor
            if ($LASTEXITCODE -ne 0) { throw 'The optional controlled-fixture Playwright executor is enabled but its prebuilt image/service could not start.' }
            $fixtureDeadline=[DateTime]::UtcNow.AddSeconds(30);$fixtureReady=$false
            while([DateTime]::UtcNow -lt $fixtureDeadline){
                docker compose --profile fixture-execution exec -T browser-executor node -e "fetch('http://localhost:8090/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" *> $null
                if($LASTEXITCODE -eq 0){$fixtureReady=$true;break}
                Start-Sleep -Seconds 2
            }
            if(-not $fixtureReady){throw 'The controlled-fixture browser executor did not become healthy.'}
        }
    } else {
        $runningServices = @(& docker compose ps --status running --services)
        if ($LASTEXITCODE -ne 0) { throw 'Could not inspect existing Compose services.' }
        foreach ($service in @('postgres','redis','document-worker','api','web')) {
            if ($runningServices -notcontains $service) { throw "CheckOnly requires existing service '$service' to be running; no service was started." }
        }
        if ($fixtureExecutorEnabled) {
            $fixtureServices=@(& docker compose --profile fixture-execution ps --status running --services)
            if ($LASTEXITCODE -ne 0 -or $fixtureServices -notcontains 'browser-executor') { throw 'CheckOnly requires the configured browser-executor to already be running; no service was started.' }
        }
        Write-Host 'PASS: CheckOnly will verify existing services without starting, rebuilding, or restarting them.' -ForegroundColor Green
    }
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    $ready = $false
    while ([DateTime]::UtcNow -lt $deadline) {
        docker compose exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' *> $null; $pg = ($LASTEXITCODE -eq 0)
        docker compose exec -T redis redis-cli ping 2>$null | Out-Null; $redis = ($LASTEXITCODE -eq 0)
        docker compose exec -T document-worker python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health',timeout=2)" *> $null; $worker = ($LASTEXITCODE -eq 0)
        if ($pg -and $redis -and $worker) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw "PostgreSQL, Redis, or document worker did not become ready within $TimeoutSeconds seconds. No API/web build was started." }
    Write-Host 'PASS: PostgreSQL, Redis and document worker are ready.' -ForegroundColor Green

    $migrationQuery = 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atqc "SELECT max(version::integer) FROM flyway_schema_history WHERE success"'
    $flywayOutput = @(& docker compose exec -T postgres sh -c $migrationQuery 2>$null)
    $flywayExitCode = $LASTEXITCODE
    $flyway = (($flywayOutput -join "`n")).Trim()
    if ($flywayExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($flyway)) { throw "Primary database Flyway version query returned no value (exit $flywayExitCode). API startup stopped before migration." }
    $migrationFiles = Get-ChildItem -LiteralPath '.\backend\src\main\resources\db\migration' -Filter 'V*__*.sql' -File
    $sourceVersions = @($migrationFiles | ForEach-Object { if ($_.Name -match '^V(\d+)__') { [int]$Matches[1] } })
    if ($sourceVersions.Count -eq 0) { throw 'No versioned Flyway migrations were found; API startup stopped.' }
    $latestSourceVersion = ($sourceVersions | Measure-Object -Maximum).Maximum
    if ([int]$flyway -gt $latestSourceVersion) { throw "Primary database Flyway V$flyway is newer than this source (V$latestSourceVersion). API startup stopped." }
    if ([string]$manifest.flywayVersion -ne $flyway) { throw "Live database Flyway V$flyway does not match the paired backup Flyway V$($manifest.flywayVersion). Create a fresh paired backup before startup." }
    $countsQuery = 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atqc "SELECT ''users=''||(SELECT count(*) FROM users)||'',jobs=''||(SELECT count(*) FROM saved_jobs)||'',resumes=''||(SELECT count(*) FROM resumes)||'',applications=''||(SELECT count(*) FROM application_tracking)"'
    $countsOutput = @(& docker compose exec -T postgres sh -c $countsQuery 2>$null)
    $countsExitCode = $LASTEXITCODE
    $counts = (($countsOutput -join "`n")).Trim()
    if ($countsExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($counts)) { throw 'Could not query read-only record counts; API startup stopped.' }
    $expected = $manifest.recordCounts
    $expectedCounts = "users=$($expected.users),jobs=$($expected.jobs),resumes=$($expected.resumes),applications=$($expected.applications)"
    if ($counts -ne $expectedCounts) { throw "Primary DB counts '$counts' do not match paired manifest '$expectedCounts'; API startup stopped." }
    Write-Host "PASS: database Flyway V$flyway; current aggregate counts: $counts" -ForegroundColor Green

    if ($CheckOnly) {
        foreach ($probe in @(@{Name='API';Url='http://localhost:8081/api/health'},@{Name='Web';Url='http://localhost:5174/'})) {
            try { $response=Invoke-WebRequest -Uri $probe.Url -TimeoutSec 4 -UseBasicParsing; if ([int]$response.StatusCode -ne 200) { throw "HTTP $([int]$response.StatusCode)" }; Write-Host ("PASS: {0} HTTP {1}" -f $probe.Name,[int]$response.StatusCode) -ForegroundColor Green }
            catch { throw "CheckOnly failed: $($probe.Name) readiness check failed ($($_.Exception.Message))." }
        }
        Write-Host 'CheckOnly complete. No Compose service was started, rebuilt, or restarted.' -ForegroundColor Green
        return
    }

    docker compose up -d --no-build api web
    if ($LASTEXITCODE -ne 0) { throw 'API/web startup failed using the existing local images. No build was attempted and data volumes were not removed.' }
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    $apiReady = $false; $webReady = $false
    while ([DateTime]::UtcNow -lt $deadline) {
        try { $r = Invoke-WebRequest -Uri 'http://localhost:8081/api/health' -TimeoutSec 4 -UseBasicParsing; $apiReady = ([int]$r.StatusCode -eq 200) } catch { $apiReady = $false }
        try { $r = Invoke-WebRequest -Uri 'http://localhost:5174/' -TimeoutSec 4 -UseBasicParsing; $webReady = ([int]$r.StatusCode -eq 200) } catch { $webReady = $false }
        if ($apiReady -and $webReady) { break }
        Start-Sleep -Seconds 2
    }
    if (-not ($apiReady -and $webReady)) { throw 'API/web did not become healthy within the timeout. Run Get-ApplyPilotStatus.ps1 and inspect redacted service logs.' }
    if (-not $CheckOnly -and $llmProvider -eq 'ollama') {
        try { & (Join-Path $PSScriptRoot 'Start-ApplyPilotOllama.ps1') -MinFreeMiB $ollamaStartMinimum }
        catch { Write-Host ("Ollama was not started; ApplyPilot remains available with local AI unavailable: " + $_.Exception.Message) -ForegroundColor Yellow }
    }
    $watcherPath = Join-Path $PSScriptRoot 'Watch-ApplyPilotResources.ps1'
    $watcherProcesses = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains('Watch-ApplyPilotResources.ps1') })
    if ($watcherProcesses.Count -eq 0) {
        Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -WorkingDirectory $repoRoot -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$watcherPath`"",'-PauseBelowMiB',"$PauseBelowMiB",'-ResumeAboveMiB',"$ResumeAboveMiB") | Out-Null
        Start-Sleep -Seconds 2
    }
    $resourceState = (& docker compose exec -T redis redis-cli GET applypilot:agent:host-resource 2>$null)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace([string]$resourceState)) {
        Write-Host 'WARNING: host resource monitor has not published state; background agent tasks will remain paused until it reports.' -ForegroundColor Yellow
    } else { Write-Host "Host resource gate: $resourceState" }
    Write-Host ''
    Write-Host 'ApplyPilot is ready.' -ForegroundColor Green
    Write-Host 'Web:       http://localhost:5174'
    Write-Host 'API health http://localhost:8081/api/health'
    Write-Host 'PostgreSQL localhost:5434 | Redis localhost:6379 | worker internal port 8000'
    Write-Host 'Host-memory watcher: active; agent queue pauses below 1792 MiB and resumes above 2304 MiB.'
    Write-Host "Flyway before API startup: V$flyway | Counts before startup: $counts"
} finally {
    Pop-Location
}
