param(
  [ValidateSet('Status','CheckCloud','Repair','Backup','RestoreIsolated')]
  [string]$Action = 'Status',
  [string]$Path,
  [string]$Destination
)
$ErrorActionPreference = 'Stop'
$state = Join-Path $env:LOCALAPPDATA 'ApplyPilot\browser-bridge'
$origin = 'https://applypilot-real-free.onrender.com'
$allowed = @('session.dpapi','queue.json')
function Get-HashBytes([byte[]]$Bytes) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant() }
  finally { $sha.Dispose() }
}
switch ($Action) {
  'Status' {
    & (Join-Path $PSScriptRoot 'Start-ApplyPilotBridge.ps1') status
    if ($LASTEXITCODE -ne 0) { throw 'Bridge status failed.' }
  }
  'CheckCloud' {
    $response = Invoke-WebRequest -Uri "$origin/api/health" -TimeoutSec 120 -UseBasicParsing
    Write-Host "Cloud health HTTP $($response.StatusCode)"
  }
  'Repair' {
    & (Join-Path $PSScriptRoot 'Install-ApplyPilotBridge.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Dependency repair failed.' }
    Write-Host 'Dependencies checked. Existing account state was preserved.'
  }
  'Backup' {
    if (!$Path) { throw 'Provide a new private backup ZIP path.' }
    Add-Type -AssemblyName System.IO.Compression
    $file = [IO.File]::Open([IO.Path]::GetFullPath($Path),[IO.FileMode]::CreateNew)
    try {
      $zip = [IO.Compression.ZipArchive]::new($file,[IO.Compression.ZipArchiveMode]::Create,$false)
      try {
        $hashes = @{}
        foreach ($name in $allowed) {
          $source = Join-Path $state $name
          if (!(Test-Path -LiteralPath $source -PathType Leaf)) { continue }
          $bytes = [IO.File]::ReadAllBytes($source)
          $hashes[$name] = Get-HashBytes $bytes
          $stream = $zip.CreateEntry($name).Open()
          try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
        }
        if ($hashes.Count -eq 0) { throw 'No bridge state found to back up.' }
        $bytes = [Text.Encoding]::UTF8.GetBytes(($hashes | ConvertTo-Json))
        $stream = $zip.CreateEntry('manifest.json').Open()
        try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
      } finally { $zip.Dispose() }
    } finally { $file.Dispose() }
    Write-Host 'Backup created. Keep it private; Windows-protected sessions require the original Windows user.'
  }
  'RestoreIsolated' {
    if (!$Path -or !$Destination) { throw 'Provide a backup ZIP and a new isolated destination directory.' }
    $target = [IO.Path]::GetFullPath($Destination)
    $primary = [IO.Path]::GetFullPath($state)
    if ($target.Equals($primary,[StringComparison]::OrdinalIgnoreCase) -or
        $target.StartsWith($primary + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or
        (Test-Path -LiteralPath $target)) { throw 'Choose a new directory outside the active bridge state.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead([IO.Path]::GetFullPath($Path))
    try {
      if ($zip.Entries.Count -gt 3) { throw 'Unexpected backup entries.' }
      $entries = @{}
      foreach ($entry in $zip.Entries) {
        if (($entry.FullName -notin ($allowed + @('manifest.json'))) -or $entries.ContainsKey($entry.FullName) -or $entry.Length -gt 1048576) {
          throw 'Invalid backup entry.'
        }
        $memory = [IO.MemoryStream]::new()
        $inputStream = $entry.Open()
        try { $inputStream.CopyTo($memory); $entries[$entry.FullName] = $memory.ToArray() }
        finally { $inputStream.Dispose(); $memory.Dispose() }
      }
      if (!$entries.ContainsKey('manifest.json')) { throw 'Missing backup manifest.' }
      $manifest = [Text.Encoding]::UTF8.GetString($entries['manifest.json']) | ConvertFrom-Json
      foreach ($name in $allowed) {
        $expected = $manifest.$name
        if ($entries.ContainsKey($name) -ne [bool]$expected) { throw 'Incomplete backup.' }
        if ($expected -and (Get-HashBytes $entries[$name]) -ne $expected) { throw 'Backup integrity check failed.' }
      }
      if ($entries.Count -lt 2) { throw 'Empty backup.' }
      New-Item -ItemType Directory -Path $target -ErrorAction Stop | Out-Null
      foreach ($name in $allowed) {
        if ($entries.ContainsKey($name)) { [IO.File]::WriteAllBytes((Join-Path $target $name),$entries[$name]) }
      }
      # Never enable background review when inspecting a restored queue.
      [IO.File]::WriteAllText((Join-Path $target 'review-enabled'),'false')
      Write-Host "Verified backup restored to isolated directory: $target"
    } finally { $zip.Dispose() }
  }
}
