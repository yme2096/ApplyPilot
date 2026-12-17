param([switch]$StartAtLogin)
$ErrorActionPreference = 'Stop'
$version = & node.exe --version
if ($LASTEXITCODE -ne 0 -or [int]($version.TrimStart('v').Split('.')[0]) -lt 20) {
    throw 'Install Node.js 20 or newer and Google Chrome first.'
}
Push-Location $PSScriptRoot
try {
    & npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    if ($StartAtLogin) {
        $startup = [Environment]::GetFolderPath('Startup')
        $shortcut = Join-Path $startup 'ApplyPilot Review Bridge.lnk'
        if (Test-Path -LiteralPath $shortcut) { throw 'The startup shortcut already exists; inspect it first.' }
        $shell = New-Object -ComObject WScript.Shell
        $link = $shell.CreateShortcut($shortcut)
        $link.TargetPath = (Get-Command powershell.exe).Source
        $link.Arguments = '-NoProfile -File "' + (Join-Path $PSScriptRoot 'Start-ApplyPilotBridge.ps1') + '" resume'
        $link.WorkingDirectory = $PSScriptRoot
        $link.Save()
        Write-Host 'Review bridge will resume at Windows sign-in.'
    }
    Write-Host 'Installed. Run Start-ApplyPilotBridge.ps1 login next.'
} finally { Pop-Location }
