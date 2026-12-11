@echo off
pushd "%~dp0" || exit /b 1
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File ".\scripts\presentation.ps1" -Mode close
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
