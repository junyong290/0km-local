@echo off
pushd "%~dp0"
pwsh.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start-Studio.ps1" %*
if errorlevel 1 pause
popd
