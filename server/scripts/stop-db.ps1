param([string]$MysqlHome=$env:ZKM_V5_MYSQL_HOME,[int]$Port=13385,[switch]$VerifyOnly)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$state=if($env:ZKM_V5_RUNTIME){[IO.Path]::GetFullPath($env:ZKM_V5_RUNTIME)}else{Join-Path $root '.runtime'}
$db=(Resolve-Path (Join-Path $state 'mysql')).Path
$recorded=[int](Get-Content -LiteralPath (Join-Path $state 'mysql.pid'))
if(!$MysqlHome){throw 'Set ZKM_V5_MYSQL_HOME to your MySQL 8.4 server binaries.'}
$native=(Resolve-Path (Join-Path $MysqlHome 'bin/mysqld.exe')).Path
$listener=Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort $Port -State Listen
if(@($listener).Count -ne 1){throw 'Expected a single project listener.'}
$server=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
if($server.ExecutablePath -ne $native -or !($recorded -in @($server.ProcessId,$server.ParentProcessId))){throw 'Listener PID or binary does not match this runtime.'}
$env:MYSQL_PWD=[IO.File]::ReadAllText((Join-Path $state 'app.pass'))
try{
  $actual=& (Join-Path $MysqlHome 'bin/mysql.exe') --no-defaults --protocol=TCP '--host=127.0.0.1' "--port=$Port" '--user=zkm_v5_app' -N -B zkm_v5_studio -e 'SELECT @@datadir'
  if($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($actual).TrimEnd('\','/') -ne $db){throw 'Refusing to stop an unrelated data directory.'}
}finally{Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue}
# MySQL 8.4 creates a Windows shutdown event for each individual SQL server PID.
$eventName=if($server.ParentProcessId -eq $recorded){"mysqld${recorded}_shutdown"}else{"MYSQLShutdown$($server.ProcessId)"}
$event=[Threading.EventWaitHandle]::OpenExisting($eventName)
try{
  if($VerifyOnly){Write-Output "Verified project shutdown event for PID $($server.ProcessId), port $Port, datadir $db";return}
  if(!$event.Set()){throw 'MySQL shutdown event failed'}
}finally{$event.Dispose()}
Wait-Process -Id $server.ProcessId -Timeout 90 -ErrorAction SilentlyContinue
if(Get-Process -Id $server.ProcessId -ErrorAction SilentlyContinue){throw 'MySQL is still shutting down. Check mysql.log before restarting.'}
Write-Output "MySQL stopped on port $Port. The data directory is preserved."
