$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
    $pidPath = Join-Path $env:LOCALAPPDATA 'ApplyPilot\resource-watcher.pid'
    if (Test-Path -LiteralPath $pidPath) {
        $watcherIdText = Get-Content -LiteralPath $pidPath -Raw -ErrorAction SilentlyContinue
        $watcherProcess = $null
        if ($watcherIdText -match '^\d+$') { $watcherProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $watcherIdText" -ErrorAction SilentlyContinue }
        if ($null -ne $watcherProcess -and $watcherProcess.CommandLine -and $watcherProcess.CommandLine.Contains('Watch-ApplyPilotResources.ps1')) {
            Stop-Process -Id ([int]$watcherIdText) -Force -ErrorAction Stop
            Write-Host 'Stopped only the ApplyPilot host-memory watcher.'
        } else {
            Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
        }
    }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker CLI is unavailable. No command was run.' }
    docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Engine is unavailable. No command was run.' }
    # `stop` keeps containers and all named volumes. Never use `down -v` for routine shutdown.
    docker compose stop
    if ($LASTEXITCODE -ne 0) { throw 'One or more Compose services could not be stopped.' }
    $fixtureRunning=@(& docker compose --profile fixture-execution ps --status running --services 2>$null)
    if ($LASTEXITCODE -eq 0 -and $fixtureRunning -contains 'browser-executor') {
        docker compose --profile fixture-execution stop browser-executor
        if ($LASTEXITCODE -ne 0) { throw 'Could not safely stop the controlled-fixture browser executor.' }
    }
    $ollamaMarker=Join-Path $env:LOCALAPPDATA 'ApplyPilot\ollama-managed-by-applypilot'
    if (Test-Path -LiteralPath $ollamaMarker) {
        $managedContainer=(Get-Content -LiteralPath $ollamaMarker -Raw -ErrorAction SilentlyContinue).Trim()
        if ($managedContainer -eq 'vetassist-ollama-rc') {
            $running=(& docker inspect --format '{{.State.Running}}' $managedContainer 2>$null)
            if ($LASTEXITCODE -eq 0 -and ([string]$running).Trim() -eq 'true') {
                docker stop $managedContainer
                if ($LASTEXITCODE -ne 0) { throw 'Could not safely stop the ApplyPilot-managed Ollama container.' }
            }
        }
        Remove-Item -LiteralPath $ollamaMarker -Force -ErrorAction SilentlyContinue
    }
    Write-Host 'ApplyPilot services stopped. PostgreSQL, Redis and resume volumes were retained.' -ForegroundColor Green
} finally { Pop-Location }
