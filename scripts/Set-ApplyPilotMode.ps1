[CmdletBinding()]
param([Parameter(Mandatory)][ValidateSet('DAYTIME','OVERNIGHT')][string]$Mode)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
    docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Engine is unavailable. No mode was changed.' }
    docker compose exec -T redis redis-cli SET applypilot:agent:runtime-mode $Mode
    if ($LASTEXITCODE -ne 0) { throw 'Could not store runtime mode in ApplyPilot Redis.' }
    Write-Host "ApplyPilot runtime pacing set to $Mode."
    if ($Mode -eq 'OVERNIGHT') {
        Write-Host 'Scheduled discovery additionally requires APP_AGENT_AUTOPILOT_ENABLED=true and per-account discovery enabled.'
    }
    Write-Host 'External employer submission remains disabled in backend policy.'
} finally { Pop-Location }
