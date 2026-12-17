@echo off
setlocal
cd /d "%~dp0"
pwsh.exe -NoProfile -File scripts/check-boarding.ps1
set "result=%errorlevel%"
if not "%1"=="--quiet" pause
exit /b %result%
