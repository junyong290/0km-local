param([switch]$Background)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$state=if($env:ZKM_V5_RUNTIME){[IO.Path]::GetFullPath($env:ZKM_V5_RUNTIME)}else{Join-Path $root '.runtime'}
if(!$env:ZKM_V5_DB_PASSWORD){$env:ZKM_V5_DB_PASSWORD=[IO.File]::ReadAllText((Join-Path $state 'app.pass'))}
$env:ZKM_V5_RUNTIME=$state
# The service and the importer build their own fixed local JDBC target in IsolatedDatabase.
$jar=Join-Path $root 'target/studio-api-0.1.0.jar'
if(!(Test-Path $jar)){throw 'Build with .\mvnw.cmd package before starting the API.'}
# Local single-instance defaults. Keep the HTTP and WebSocket workers proportional
# to this small service even on machines reporting many logical cores.
$vm=@('-Xms48m','-Xmx256m','-XX:ActiveProcessorCount=4','-XX:+UseG1GC','-XX:G1PeriodicGCInterval=30000','-Dfile.encoding=UTF-8')
if($Background){
  New-Item -ItemType Directory -Force $state | Out-Null
  $runningJar=Join-Path $state 'studio-api.jar'
  Copy-Item -LiteralPath $jar -Destination $runningJar -Force
  $proc=Start-Process java -ArgumentList ($vm + @('-jar',"`"$runningJar`"")) -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $state 'api.log') -RedirectStandardError (Join-Path $state 'api.err')
  [IO.File]::WriteAllText((Join-Path $state 'api.pid'),[string]$proc.Id)
  Write-Output "0km API process $($proc.Id). Log: $state/api.log"
} else {
  Push-Location $root
  try{& java @vm -jar $jar}finally{Pop-Location}
}
