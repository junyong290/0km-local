@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
node scripts\beta-console.mjs start
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
