param([switch]$ApiOnly,[switch]$ServeOnly,[switch]$Build,[switch]$Check,[switch]$NoBrowser,[string]$MysqlHome=$env:ZKM_V5_MYSQL_HOME)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$server=Join-Path $root 'server'
$client=Join-Path $root 'client'
$state=Join-Path $server $(if($Check){'.runtime/check'}else{'.runtime/studio'})
$env:ZKM_V5_RUNTIME=$state
$env:ZKM_V5_DB_PORT=if($Check){'13388'}else{'13387'}
$env:ZKM_V5_SERVER_PORT=if($Check){'18389'}else{'18387'}
$env:ZERO_CLIENT_PORT=if($Check){'18390'}else{'18388'}
$env:ZERO_API_ORIGIN="http://127.0.0.1:$env:ZKM_V5_SERVER_PORT"
$env:SERVER_SERVLET_SESSION_COOKIE_NAME=if($Check){'STUDIO_CHECK_SID'}else{'STUDIO_PRIVATE_SID'}
$env:ZKM_V5_CATALOG=Join-Path $root 'data/catalog.json'
$env:ZKM_V5_DATA_ROOT=Join-Path $root 'data'
$env:ZKM_V5_MODELS=Join-Path $client 'public/models'
$env:ZKM_V5_TEST_EVIDENCE=Join-Path $state 'evidence'
Remove-Item Env:ZKM_V5_DB_PASSWORD,Env:ZKM_V5_LIVE_TEST -ErrorAction SilentlyContinue
if(!$MysqlHome){$MysqlHome=Join-Path $server '.runtime/mysql-tools'}
if(!(Test-Path "$MysqlHome/bin/mysqld.exe")){throw 'Set ZKM_V5_MYSQL_HOME to a MySQL 8.4 installation.'}
New-Item -ItemType Directory -Force $state | Out-Null
function Running($port,$file){
  $listeners=@(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
  if(!$listeners.Count){return $false}
  if(!(Test-Path $file) -or $listeners[0].OwningProcess -ne [int](Get-Content $file)){throw "Another app uses port $port"}
  return $true
}
function Ready($url,$processId){
  for($i=0;$i -lt 180;$i++){
    if(!(Get-Process -Id $processId -ErrorAction SilentlyContinue)){throw "Process exited. See $state"}
    try { if((Invoke-WebRequest $url -TimeoutSec 4).StatusCode -eq 200){return} }catch{}
    Start-Sleep 1
  }
  throw "Timeout at $url. See $state"
}
$api=Running $env:ZKM_V5_SERVER_PORT "$state/api.pid"
$web=Running $env:ZERO_CLIENT_PORT "$state/web.pid"
if($Build -and ($api -or $web)){throw 'Stop this Studio instance before rebuilding.'}
$old=Get-Location
try {
  Set-Location $client
  if(!(Test-Path 'node_modules/vite/bin/vite.js') -or !(Test-Path 'node_modules/qrcode-generator/package.json')){npm.cmd ci; if($LASTEXITCODE){throw 'npm ci failed'}}
  if($Build -or !(Test-Path 'dist/index.html')){npm.cmd run build; if($LASTEXITCODE){throw 'Client build failed'}}
  Set-Location $server
  $mvn=if(Get-Command mvn.cmd -ErrorAction SilentlyContinue){'mvn.cmd'}else{'.\mvnw.cmd'}
  $cache=Join-Path $server '.runtime/m2'
  # An empty cache left by an interrupted build must not mask Maven's normal repository.
  $options=if(Test-Path "$cache/org/springframework/boot/spring-boot-starter-parent"){@("-Dmaven.repo.local=$cache")}else{@()}
  if($Build -or !(Test-Path 'target/studio-api-0.1.0.jar')){& $mvn @options package; if($LASTEXITCODE){throw 'Server build failed'}}
  & ./scripts/start-db.ps1 -MysqlHome $MysqlHome -Port $env:ZKM_V5_DB_PORT
  if(!$api){& ./scripts/start-api.ps1 -Background}
  Remove-Item Env:ZKM_V5_DB_PASSWORD -ErrorAction SilentlyContinue
  Ready "$env:ZERO_API_ORIGIN/api/v1/health" ([int](gc "$state/api.pid"))
  # Isolated load runs need neither Vite nor a concurrent Maven test process.
  if($ApiOnly){Write-Output $env:ZERO_API_ORIGIN;return}
  if(!$web){
    $p=Start-Process node -ArgumentList @('node_modules/vite/bin/vite.js','--host','127.0.0.1','--strictPort') -WorkingDirectory $client -WindowStyle Hidden -PassThru -RedirectStandardOutput "$state/web.log" -RedirectStandardError "$state/web.err"
    $p.Id | Set-Content "$state/web.pid"
  }
  $url="http://127.0.0.1:$env:ZERO_CLIENT_PORT/"
  Ready ($url+'api/v1/spaces') ([int](gc "$state/web.pid"))
  Write-Output $url
  if($Check -and !$ServeOnly){
    $env:ZKM_V5_LIVE_TEST='true'
    $env:ZKM_V5_DB_PASSWORD=[IO.File]::ReadAllText((Join-Path $state 'app.pass')).Trim()
    $previousMavenOpts=$env:MAVEN_OPTS
    try {
      # Bound both JVMs. The API, database and browser may already be resident.
      $limits='-Xms32m -Xmx256m -XX:ActiveProcessorCount=2 -XX:+UseSerialGC'
      $env:MAVEN_OPTS="$previousMavenOpts $limits"
      & $mvn @options '-DforkCount=1' '-DreuseForks=true' "-DargLine=$limits" test
      if($LASTEXITCODE){throw 'Studio verification failed'}
    } finally {
      $env:MAVEN_OPTS=$previousMavenOpts
      Remove-Item Env:ZKM_V5_DB_PASSWORD,Env:ZKM_V5_LIVE_TEST -ErrorAction SilentlyContinue
    }
  }
  if(!$NoBrowser){Start-Process $url}
} finally { Set-Location $old }
