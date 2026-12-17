@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
node scripts\beta-console.mjs status
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
