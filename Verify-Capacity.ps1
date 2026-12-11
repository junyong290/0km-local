# Run in PowerShell 7. Only starts the isolated check stack. No personal data is used.
param([string]$Python=$env:ZKM_LOAD_PYTHON)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
# Check before starting the API or MySQL. The Node runner also checks during setup and the hold.
$mem=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
if(!$mem -or $mem.AvailableMBytes -lt 1800 -or ($mem.CommitLimit-$mem.CommittedBytes) -lt 3GB){
  throw 'Load test not started: need 1800 MiB available RAM and 3 GiB commit headroom.'
}
if(!$Python){
  $bundled='C:/Program Files/Blender Foundation/Blender 5.2/5.2/python/bin/python.exe'
  $Python=if(Test-Path $bundled){$bundled}else{(Get-Command python.exe).Source}
}
$env:ZKM_LOAD_PYTHON=$Python
$env:STUDIO_CHECK='1'
$env:ZKM_LOAD_RELEASE='v52'
$env:ZKM_LOAD_SECONDS='1800'
Remove-Item Env:ZKM_LOAD_SMOKE,Env:ZKM_LOAD_GPU,Env:ZKM_LOAD_SEAT_DIAGNOSTIC -ErrorAction SilentlyContinue
$state=Join-Path $PSScriptRoot 'server/.runtime/check'
$existing=@(Get-NetTCPConnection -State Listen -LocalPort 13388,18389,18390 -ErrorAction SilentlyContinue)
$start=Get-Date
try {
  & ./Start-Studio.ps1 -Check -NoBrowser -ApiOnly
  Write-Host '100 participants across four rooms. Account setup precedes the 1800 second hold.'
  & node tests/load/room-load.mjs
  $exit=$LASTEXITCODE
  $file=Get-ChildItem "$state/load/run-*/results.json" | Where-Object LastWriteTime -ge $start | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if(!$file){throw 'No new result. See the console and the isolated check logs.'}
  $r=Get-Content $file.FullName -Raw | ConvertFrom-Json
  Write-Host $file.FullName
  $r | Select-Object heldSeconds,minConnected,minFresh,overflowVerified,stopReason,errorsByCode | Format-List
  $r.latencies | ConvertTo-Json -Depth 4
  if($exit -or $r.stopReason -or $r.heldSeconds -lt 1800 -or $r.minConnected -ne 100 -or $r.minFresh -ne 100 -or !$r.overflowVerified -or $r.errors.Count -or $r.totals.unexpectedClose){throw 'The sustained connection check did not pass.'}
  Write-Host '100 connections sustained for 30 minutes. Checking delivery latency separately.'
  foreach($name in 'ws.emitToDelivery','seat.commitToPeer','chat.emitToPeer'){
    $metric=$r.latencies.$name
    if(!$metric.n -or $metric.p95Ms -gt 300){throw "Missing samples or p95 exceeded 300 ms for $name"}
  }
  Write-Host 'All three publication/commit delivery checks passed. See the report for end-to-end timings.'
} finally {
  if(!$existing.Count -and (Test-Path "$state/zkm-v5-native-runtime")){& ./Stop-Studio.ps1 -Check}
}
