@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
node scripts\beta-console.mjs open
set "rc=%errorlevel%"
popd

exit /b %rc%
