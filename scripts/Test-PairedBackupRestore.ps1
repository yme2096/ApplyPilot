param(
    [string]$ManifestPath = ''
)

$ErrorActionPreference = 'Stop'
$originalResumeVolume = 'applypilot_resume_data'
$localBackupRoot = Join-Path $env:LOCALAPPDATA 'ApplyPilot\backups'
if ([string]::IsNullOrWhiteSpace($ManifestPath)) {
    $ManifestPath = (Get-ChildItem -LiteralPath $localBackupRoot -Filter '*.manifest.json' -File |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).FullName
}
if (-not $ManifestPath -or -not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
    throw 'No paired backup manifest was found.'
}

$manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
$manifestRoot = Split-Path -Parent $ManifestPath
$dumpPath = Join-Path $manifestRoot $manifest.databaseDump.file
$resumeArchivePath = Join-Path $manifestRoot $manifest.resumeArchive.file
foreach ($file in @(@{Path=$dumpPath; Hash=$manifest.databaseDump.sha256}, @{Path=$resumeArchivePath; Hash=$manifest.resumeArchive.sha256})) {
    if (-not (Test-Path -LiteralPath $file.Path -PathType Leaf)) { throw "Backup archive is missing: $($file.Path)" }
    if ((Get-FileHash -LiteralPath $file.Path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.Hash.ToLowerInvariant()) {
        throw "Backup checksum mismatch: $($file.Path)"
    }
}
if ($manifest.databaseDump.pgRestoreList -ne 'PASS' -or $manifest.resumeArchive.tarRead -ne 'PASS') {
    throw 'Backup manifest does not record successful archive validation.'
}
if (-not (docker volume inspect $originalResumeVolume 2>$null)) { throw 'Original resume volume is missing; stopping.' }

$suffix = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$pgVolume = "applypilot-qa-restore-pg-$suffix"
$resumeVolume = "applypilot-qa-restore-resume-$suffix"
$pgContainer = "applypilot-qa-restore-pg-$suffix"
$pgPassword = [guid]::NewGuid().ToString('N')
$createdContainers = [System.Collections.Generic.List[string]]::new()
foreach ($volume in @($pgVolume, $resumeVolume)) {
    docker volume inspect $volume *> $null
    if ($LASTEXITCODE -eq 0) { throw "Refusing to reuse an existing restore volume: $volume" }
    docker volume create $volume *> $null
    if ($LASTEXITCODE -ne 0) { throw "Could not create isolated volume: $volume" }
}

try {
    docker run -d --name $pgContainer --network none `
        -e POSTGRES_DB=applypilot -e POSTGRES_USER=qa_restore -e "POSTGRES_PASSWORD=$pgPassword" `
        -v "${pgVolume}:/var/lib/postgresql/data" postgres:16-alpine *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start isolated restore PostgreSQL.' }
    $createdContainers.Add($pgContainer)

    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        docker exec $pgContainer pg_isready -U qa_restore -d applypilot *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Isolated restore PostgreSQL did not become ready.' }

    docker cp $dumpPath "${pgContainer}:/tmp/paired-backup.dump" *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy the verified database dump into isolated PostgreSQL.' }
    docker exec $pgContainer pg_restore --exit-on-error --no-owner --no-privileges -U qa_restore -d applypilot /tmp/paired-backup.dump *> $null
    if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed in the new isolated database.' }

    $sql = "SELECT (SELECT count(*) FROM users),(SELECT count(*) FROM saved_jobs),(SELECT count(*) FROM resumes),(SELECT count(*) FROM application_tracking); SELECT version FROM flyway_schema_history WHERE success=true ORDER BY installed_rank DESC LIMIT 1;"
    $databaseResult = docker exec $pgContainer psql -U qa_restore -d applypilot -Atc $sql
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify restored database counts and Flyway version.' }
    $rows = @($databaseResult -split "`r?`n" | Where-Object { $_.Trim() })
    $counts = $rows[0].Split('|')
    $expected = $manifest.recordCounts
    if ([int]$counts[0] -ne [int]$expected.users -or [int]$counts[1] -ne [int]$expected.jobs -or
        [int]$counts[2] -ne [int]$expected.resumes -or [int]$counts[3] -ne [int]$expected.applications -or
        [string]$rows[1] -ne [string]$manifest.flywayVersion) {
        throw 'Restored record counts or Flyway version do not match the paired backup manifest.'
    }

    docker run --rm --network none --user 0:0 --entrypoint tar `
        -v "${resumeVolume}:/restored" -v "${manifestRoot}:/backup:ro" `
        postgres:16-alpine -xzf "/backup/$($manifest.resumeArchive.file)" -C /restored
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract the resume archive into the new isolated restore volume; see tar error above.' }

    $compare = 'import os,hashlib,json,sys; f=lambda root:{os.path.relpath(os.path.join(d,n),root).replace(os.sep,"/"):hashlib.sha256(open(os.path.join(d,n),"rb").read()).hexdigest() for d,_,ns in os.walk(root) for n in ns}; a=f("/source"); b=f("/restored"); print(json.dumps({"sourceFiles":len(a),"restoredFiles":len(b),"allPathsAndSha256Match":a==b})); sys.exit(0 if a==b else 1)'
    $comparison = docker run --rm --network none `
        -v "${originalResumeVolume}:/source:ro" -v "${resumeVolume}:/restored:ro" `
        --entrypoint python applypilot-document-worker -c $compare
    if ($LASTEXITCODE -ne 0) { throw 'Resume file comparison failed between original and restored volumes.' }

    $version = docker exec $pgContainer psql -U qa_restore -d applypilot -Atc 'SELECT current_setting(''server_version'')'
    $summary = [ordered]@{
        status = 'PASS'
        manifest = [IO.Path]::GetFileName($ManifestPath)
        databaseVersion = $version
        flywayVersion = [string]$rows[1]
        users = [int]$counts[0]
        jobs = [int]$counts[1]
        resumes = [int]$counts[2]
        applications = [int]$counts[3]
        resumeFilesCompared = $manifest.resumeArchive.fileCount
        resumeComparison = $comparison | ConvertFrom-Json
        isolatedPostgresVolume = $pgVolume
        isolatedResumeVolume = $resumeVolume
        originalVolumeModified = $false
    }
    $summary | ConvertTo-Json -Depth 5
}
finally {
    foreach ($container in $createdContainers) {
        docker rm -f $container *> $null
    }
    Write-Output "Restore volumes retained for audit: $pgVolume ; $resumeVolume"
}
