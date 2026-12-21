$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
  & npm.cmd run build:cloud
  if ($LASTEXITCODE -ne 0) { throw 'Cloud extension build failed.' }
  $release=Join-Path $PSScriptRoot 'releases'
  New-Item -ItemType Directory -Path $release -Force | Out-Null
  $archive=Join-Path $release 'applypilot-cloud.zip'
  Compress-Archive -Path (Join-Path $PSScriptRoot 'cloud\*') -DestinationPath $archive -Force
  Write-Host "Created $archive"
} finally { Pop-Location }
