@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
choice /C YN /N /M "Reset beta access for all browsers? [Y/N] "
if errorlevel 2 exit /b 0
node scripts\beta-console.mjs rotate
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
