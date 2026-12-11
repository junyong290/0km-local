param([string]$MysqlHome=$env:ZKM_V5_MYSQL_HOME, [int]$Port=13385)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$state = if ($env:ZKM_V5_RUNTIME) { [IO.Path]::GetFullPath($env:ZKM_V5_RUNTIME) } else { Join-Path $root '.runtime' }
$db = Join-Path $state 'mysql'
$secret = Join-Path $state 'app.pass'
if (!$MysqlHome) { throw 'Set ZKM_V5_MYSQL_HOME to an extracted MySQL Community Server 8.4 directory.' }
$server = Join-Path $MysqlHome 'bin/mysqld.exe'
$admin = Join-Path $MysqlHome 'bin/mysql.exe'
New-Item -ItemType Directory -Force $state | Out-Null
$marker=Join-Path $state 'zkm-v5-native-runtime'
$legacyProvisioned=Join-Path $state 'provisioned'
if(!(Test-Path $marker)){
  if((Test-Path $db) -and (!(Test-Path $legacyProvisioned) -or (Get-Content -Raw -LiteralPath $legacyProvisioned).Trim() -ne 'zkm_v5_studio' -or !(Test-Path $secret))){
    throw 'Existing data directory has no 0km Studio ownership marker. Choose a fresh ZKM_V5_RUNTIME.'
  }
  [IO.File]::WriteAllText($marker,'zkm-v5-native-runtime/1')
}
if([IO.File]::ReadAllText($marker) -ne 'zkm-v5-native-runtime/1'){throw 'Unexpected runtime ownership marker'}
if (!(Test-Path $secret)) {
  [IO.File]::WriteAllText($secret,[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))
}
$password=[IO.File]::ReadAllText($secret)
$argsBase = @('--no-defaults', "--basedir=`"$MysqlHome`"", "--datadir=`"$db`"", "--port=$Port", '--bind-address=127.0.0.1','--mysqlx=OFF','--innodb-buffer-pool-size=64M','--table-open-cache=256','--table-definition-cache=400','--temptable-max-ram=32M','--performance-schema-max-table-instances=512','--performance-schema-max-table-handles=512', '--default-time-zone=+00:00', "--log-error=`"$(Join-Path $state 'mysql.log')`"")
if (!(Test-Path (Join-Path $db 'mysql'))) {
  if ((Test-NetConnection 127.0.0.1 -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue)) { throw "Port $Port already in use" }
  New-Item -ItemType Directory -Force $db | Out-Null
  $init=Start-Process $server -ArgumentList ($argsBase + '--initialize-insecure') -WindowStyle Hidden -Wait -PassThru
  if ($init.ExitCode -ne 0) { throw 'MySQL initialization failed. See .runtime/mysql.log' }
}
# Bootstrap credentials are generated once. A server-side init file runs only on a new, empty schema.
$setup=Join-Path $state 'bootstrap.sql'
if (!(Test-Path (Join-Path $state 'provisioned'))) {
  $rootSecret=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $sql="CREATE DATABASE IF NOT EXISTS zkm_v5_studio CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`nCREATE USER IF NOT EXISTS 'zkm_v5_app'@'localhost' IDENTIFIED BY '$password';`nGRANT ALL ON zkm_v5_studio.* TO 'zkm_v5_app'@'localhost';`nALTER USER 'root'@'localhost' IDENTIFIED BY '$rootSecret';"
  [IO.File]::WriteAllText($setup,$sql)
  $argsBase += "--init-file=`"$setup`""
}
$client=[Net.Sockets.TcpClient]::new()
try { $client.Connect('127.0.0.1',$Port) } catch {}
$active=$client.Connected
$client.Dispose()
if (!$active) {
  $proc=Start-Process $server -ArgumentList $argsBase -WindowStyle Hidden -PassThru
  [IO.File]::WriteAllText((Join-Path $state 'mysql.pid'),[string]$proc.Id)
}
$env:MYSQL_PWD=$password
try {
  for ($i=0; $i -lt 180; $i++) {
    $dbDir=& $admin '--no-defaults' '--protocol=TCP' '--host=127.0.0.1' "--port=$Port" '--user=zkm_v5_app' -N -B zkm_v5_studio -e 'SELECT @@datadir' 2>$null
    if ($LASTEXITCODE -eq 0 -and ![string]::IsNullOrWhiteSpace($dbDir)) {
      if ([IO.Path]::GetFullPath($dbDir).TrimEnd('\','/') -ne [IO.Path]::GetFullPath($db).TrimEnd('\','/')) {throw 'Port belongs to another data directory'}
      Set-Content -LiteralPath (Join-Path $state 'provisioned') -Value 'zkm_v5_studio'
      if(Test-Path $setup){Remove-Item -LiteralPath $setup}
      Write-Output "MySQL ready on 127.0.0.1:$Port (zkm_v5_studio)"
      return
    }
    Start-Sleep -Milliseconds 300
  }
  throw 'Isolated database did not become available. See .runtime/mysql.log'
} finally {Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue}
