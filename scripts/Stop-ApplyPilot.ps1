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
    Write-Host 'ApplyPilot services stopped. PostgreSQL, Redis and resume volumes were retained.' -ForegroundColor Green
} finally { Pop-Location }
