@echo off
setlocal
pushd "%~dp0" || exit /b 1
echo Starting 0km Studio at http://127.0.0.1:18388/#/
echo Chrome opens when the database, API and website are ready.
echo Startup log: "%~dp0server\.runtime\studio\startup.log"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js is missing from Windows PATH. Install Node.js 22.12 or newer.
  if exist "server\.runtime\studio" echo %date% %time% FAILED Node.js missing from Windows PATH>>"server\.runtime\studio\startup.log"
  popd
  pause
  exit /b 1
)
node.exe "%~dp0scripts\start-desktop.cjs" %*
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%
