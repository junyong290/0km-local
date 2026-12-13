param([switch]$Check,[string]$MysqlHome=$env:ZKM_V5_MYSQL_HOME)
$ErrorActionPreference='Stop'
$server=Join-Path $PSScriptRoot 'server'
$state=Join-Path $server $(if($Check){'.runtime/check'}else{'.runtime/studio'})
$ports=if($Check){@(18390,18389,13388)}else{@(18388,18387,13387)}
if(!$MysqlHome){$MysqlHome=Join-Path $server '.runtime/mysql-tools'}
function Owner($port,$name){
  $listener=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
  if(!$listener){return}
  $id=[int](Get-Content "$state/$name.pid")
  if($listener.OwningProcess -ne $id){throw "Unexpected listener on $port"}
  Get-CimInstance Win32_Process -Filter "ProcessId=$id"
}
if(!$Check){
  $monitor=Join-Path $state 'watch.enabled'
  if(Test-Path -LiteralPath $monitor){Remove-Item -LiteralPath $monitor}
}
$web=Owner $ports[0] 'web'
$api=Owner $ports[1] 'api'
if($web){
  if($web.Name -ne 'node.exe' -or !$web.CommandLine.Contains('node_modules/vite/bin/vite.js')){throw 'Unexpected web process'}
  Stop-Process -Id $web.ProcessId
}
if($api){
  $jar=Join-Path $state 'studio-api.jar'
  if($api.Name -ne 'java.exe' -or !$api.CommandLine.Contains($jar)){throw 'Unexpected API process'}
  & pwsh.exe -NoProfile -File "$PSScriptRoot/scripts/stop-studio-api.ps1" -TargetId $api.ProcessId -Jar $jar -Send
  if($LASTEXITCODE){throw 'API shutdown failed'}
  if(Get-Process -Id $api.ProcessId -ErrorAction SilentlyContinue){Wait-Process -Id $api.ProcessId -Timeout 90}
}
$env:ZKM_V5_RUNTIME=$state
if(Get-NetTCPConnection -State Listen -LocalPort $ports[2] -ErrorAction SilentlyContinue){
  & "$server/scripts/stop-db.ps1" -MysqlHome $MysqlHome -Port $ports[2]
}
