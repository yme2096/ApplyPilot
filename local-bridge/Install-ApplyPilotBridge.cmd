@echo off
setlocal
pushd "%~dp0" || exit /b 1
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
    echo Install Node.js 20 or later and Chrome before running this installer.
    exit /b 1
)
call npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund
if errorlevel 1 (
    echo Installation failed. Check the internet connection, then retry from the extracted folder.
    exit /b 1
)
echo Bridge installed. Run Start-ApplyPilotBridge.cmd login here.
popd
exit /b 0
