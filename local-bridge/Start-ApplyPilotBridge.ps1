param(
    [ValidateSet('login','list','verify','enqueue','run','watch','resume','disable','forget')]
    [string]$Command = 'resume',
    [string]$BundleId
)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $arguments = @('bridge.mjs', $Command)
    if ($BundleId) { $arguments += $BundleId }
    & node.exe @arguments
    exit $LASTEXITCODE
} finally { Pop-Location }
