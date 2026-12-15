[CmdletBinding()]
param([int]$MinFreeMiB = 4608)

$ErrorActionPreference='Stop'
$repoRoot=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
function Get-EnvValue([string]$Name,[string]$Default) {
    $escaped=[regex]::Escape($Name)
    $line=Get-Content -LiteralPath '.env' | Where-Object { $_ -match "^\s*$escaped\s*=" } | Select-Object -First 1
    if(-not $line){return $Default}
    $value=([string]$line).Substring(([string]$line).IndexOf('=')+1).Trim()
    if(($value.StartsWith('"') -and $value.EndsWith('"'))-or($value.StartsWith("'")-and $value.EndsWith("'"))){$value=$value.Substring(1,$value.Length-2)}
    return $value
}
try {
    if(-not(Test-Path -LiteralPath '.env')){throw 'ApplyPilot .env is missing; Ollama state was not changed.'}
    if((Get-EnvValue 'LLM_PROVIDER' 'none') -ne 'ollama'){Write-Host 'Ollama is not the configured provider; no service was started.';return}
    $container=Get-EnvValue 'AP_OLLAMA_CONTAINER' 'vetassist-ollama-rc'
    $model=Get-EnvValue 'OLLAMA_MODEL' 'qwen2.5:3b'
    $base=Get-EnvValue 'OLLAMA_BASE_URL' 'http://host.docker.internal:11434'
    $uri=[uri]$base
    if($uri.Host -notin @('localhost','127.0.0.1','host.docker.internal') -or $uri.Port -lt 1){throw 'Ollama endpoint is not local; refusing to start or send data to a remote provider.'}
    $endpoint="http://localhost:$($uri.Port)"
    $running=(& docker inspect --format '{{.State.Running}}' $container 2>$null)
    if($LASTEXITCODE -ne 0){throw "Existing local Ollama container '$container' was not found. No software or model was installed."}
    $startedByApplyPilot=$false
    if(([string]$running).Trim() -ne 'true'){
        $freeMiB=[int][math]::Floor((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1024)
        if($freeMiB -lt $MinFreeMiB){Write-Host "Ollama remains stopped: $freeMiB MiB free; automatic startup requires $MinFreeMiB MiB. ApplyPilot remains available with local AI unavailable." -ForegroundColor Yellow;return}
        docker start $container *> $null
        if($LASTEXITCODE -ne 0){throw 'The existing Ollama container could not be started.'}
        $startedByApplyPilot=$true
    }
    $deadline=[DateTime]::UtcNow.AddSeconds(25);$tags=$null;$tagsReadable=$false
    while([DateTime]::UtcNow -lt $deadline){try{$tags=Invoke-RestMethod -Uri "$endpoint/api/tags" -TimeoutSec 2;$tagsReadable=$true;break}catch{Start-Sleep -Seconds 2}}
    if(-not $tagsReadable){
        if($startedByApplyPilot){docker stop $container *> $null;if($LASTEXITCODE -ne 0){throw 'Ollama did not become ready and could not be safely stopped.'}}
        throw 'The existing local Ollama service did not become ready in time. No model download was attempted.'
    }
    $modelNames=@($tags.models | ForEach-Object { [string]$_.name })
    if(-not $modelNames.Contains($model) -and -not $modelNames.Contains($model+':latest')){
        if($startedByApplyPilot){docker stop $container *> $null}
        throw "Configured model '$model' is not already installed. No model download was attempted."
    }
    if($startedByApplyPilot){
        $marker=Join-Path $env:LOCALAPPDATA 'ApplyPilot\ollama-managed-by-applypilot'
        New-Item -ItemType Directory -Path (Split-Path $marker) -Force | Out-Null
        Set-Content -LiteralPath $marker -Value $container -NoNewline
        Write-Host 'PASS: existing local Ollama container started; configured model is present.' -ForegroundColor Green
    }else{Write-Host 'PASS: existing Ollama service and configured local model are available.' -ForegroundColor Green}
} finally {Pop-Location}
