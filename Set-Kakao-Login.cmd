@echo off
pushd "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts\set-kakao-login.ps1
pause
popd
