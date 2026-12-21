$ErrorActionPreference = 'Stop'
$files = @('bridge.mjs','dpapi.mjs','safety.mjs','policy.mjs','fill.mjs','control.mjs','posting.mjs','form-mapper.js',
    'package.json','package-lock.json','README.md','Install-ApplyPilotBridge.ps1','Start-ApplyPilotBridge.ps1',
    'Install-ApplyPilotBridge.cmd','Start-ApplyPilotBridge.cmd','Manage-ApplyPilotBridge.ps1')
$release = Join-Path $PSScriptRoot 'releases'
New-Item -ItemType Directory -Path $release -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$path = Join-Path $release 'applypilot-windows-bridge.zip'
$stream = [IO.File]::Open($path, [IO.FileMode]::Create)
try {
    $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $false)
    try {
        foreach ($file in $files) {
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip, (Join-Path $PSScriptRoot $file), $file) | Out-Null
        }
    } finally { $zip.Dispose() }
} finally { $stream.Dispose() }
Write-Host "Created $path"
