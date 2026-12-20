param(
    [ValidateSet('login','list','verify','enqueue','run','watch','resume','restart','status','disable','forget')]
    [string]$Command = 'resume',
    [string]$BundleId
)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'node_modules\playwright\package.json'))) {
        throw 'Bridge dependencies are missing. Run .\Install-ApplyPilotBridge.ps1 in this folder first.'
    }
    if ($Command -eq 'restart') { $Command='resume' }
    $arguments = @('bridge.mjs', $Command)
    if ($BundleId) { $arguments += $BundleId }
    & node.exe @arguments
    exit $LASTEXITCODE
} finally { Pop-Location }
