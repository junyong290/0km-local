param([Parameter(Mandatory)][string]$MysqlHome,[Parameter(Mandatory)][string]$RunFolder)
$ErrorActionPreference='Stop'
$state=(Resolve-Path -LiteralPath $env:ZKM_V5_RUNTIME).Path
$exe=Join-Path $MysqlHome 'bin/mysql.exe'
$env:MYSQL_PWD=[IO.File]::ReadAllText((Join-Path $state 'app.pass'))
try {
  $opts=@('--no-defaults','--protocol=TCP','--host=127.0.0.1','--port=13386','--user=zkm_v5_app',
          '--batch','--skip-column-names',('--server-public-key-path='+ (Join-Path $state 'mysql/public_key.pem')),'zkm_v5_studio')
  $dir=& $exe @opts -e 'SELECT @@datadir'
  if($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($dir).TrimEnd('\','/') -ne (Join-Path $state 'mysql')){throw 'Unexpected MySQL instance'}
  $status=& $exe @opts -e "SHOW GLOBAL STATUS WHERE Variable_name IN ('Innodb_row_lock_current_waits','Innodb_row_lock_waits','Innodb_row_lock_time','Innodb_deadlocks','Aborted_connects','Threads_connected','Threads_running','Connections','Questions')"
  if($LASTEXITCODE -ne 0){throw 'MySQL metrics query failed'}
  $values=[ordered]@{}
  foreach($row in $status){$kv=$row.Split("`t");$values[$kv[0]]=[long]$kv[1]}
  $rooms=& $exe @opts -e 'SELECT s.slug,COUNT(m.id),COUNT(DISTINCT m.user_id),COUNT(m.seat_id),COUNT(DISTINCT m.seat_id) FROM room r JOIN study_space s ON s.id=r.space_id LEFT JOIN membership m ON m.room_id=r.id GROUP BY s.slug ORDER BY s.slug'
  if($LASTEXITCODE -ne 0){throw 'Room population query failed'}
  $roomMetrics=@($rooms | ForEach-Object {$f=$_.Split("`t");[ordered]@{slug=$f[0];members=[int]$f[1];distinctUsers=[int]$f[2];claimedSeats=[int]$f[3];distinctSeats=[int]$f[4]}})
  $sample=[ordered]@{at=[DateTimeOffset]::UtcNow.ToString('o');status=$values;rooms=$roomMetrics}
  ($sample | ConvertTo-Json -Compress -Depth 5) | Add-Content -LiteralPath (Join-Path $RunFolder 'mysql-metrics.ndjson') -Encoding utf8
} finally {Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue}
