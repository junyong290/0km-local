@echo off
pushd "%~dp0" || exit /b 1
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File ".\scripts\presentation.ps1" -Mode status
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
