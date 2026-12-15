[CmdletBinding()]
param(
    [int]$PauseBelowMiB = 1792,
    [int]$ResumeAboveMiB = 2304,
    [int]$IntervalSeconds = 10,
    [switch]$RunOnce
)

$ErrorActionPreference = 'Continue'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stateDir = Join-Path $env:LOCALAPPDATA 'ApplyPilot'
$pidPath = Join-Path $stateDir 'resource-watcher.pid'
$resourceKey = 'applypilot:agent:host-resource'
New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
Set-Location $repoRoot
$lastState = 'CRITICAL'
if (-not $RunOnce) { Set-Content -LiteralPath $pidPath -Value $PID -NoNewline }
Write-Host "ApplyPilot resource watch started (pause <$PauseBelowMiB MiB; resume >=$ResumeAboveMiB MiB)."
try {
    # Preserve the Redis hysteresis state across watcher restarts. If no valid
    # state exists, stay paused in the middle band until memory reaches the
    # explicit recovery threshold.
    try {
        $storedState = (& docker compose exec -T redis redis-cli GET $resourceKey 2>$null)
        if ($LASTEXITCODE -eq 0 -and ([string]$storedState).Trim() -in @('NORMAL','CRITICAL')) {
            $lastState = ([string]$storedState).Trim()
        }
    } catch { $lastState = 'CRITICAL' }
    while ($true) {
        try {
            $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
            $freeMiB = [int][math]::Floor($os.FreePhysicalMemory / 1024)
            if ($freeMiB -lt $PauseBelowMiB) { $next = 'CRITICAL' }
            elseif ($freeMiB -ge $ResumeAboveMiB) { $next = 'NORMAL' }
            else { $next = $lastState }
            docker compose exec -T redis redis-cli SETEX $resourceKey 30 $next *> $null
            if ($LASTEXITCODE -eq 0) {
                if ($next -ne $lastState) { Write-Host ("Resource state: {0}; free RAM {1:N0} MiB" -f $next,$freeMiB) }
                $lastState = $next
            } else { $lastState = 'UNKNOWN' }
        } catch { $lastState = 'UNKNOWN' }
        if ($RunOnce) { break }
        Start-Sleep -Seconds ([math]::Max(2,$IntervalSeconds))
    }
} finally {
    if (-not $RunOnce -and (Test-Path -LiteralPath $pidPath)) {
        $recorded = Get-Content -LiteralPath $pidPath -Raw -ErrorAction SilentlyContinue
        if ($recorded -eq [string]$PID) { Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue }
    }
}
