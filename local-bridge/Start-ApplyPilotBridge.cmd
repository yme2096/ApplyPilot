@echo off
setlocal
if not exist "%~dp0node_modules\playwright\package.json" (
    echo Run Install-ApplyPilotBridge.cmd in this folder first.
    exit /b 1
)
node.exe "%~dp0bridge.mjs" %*
exit /b %errorlevel%
