$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$state=if($env:ZKM_V5_RUNTIME){[IO.Path]::GetFullPath($env:ZKM_V5_RUNTIME)}else{Join-Path $root '.runtime'}
$pidfile=Join-Path $state 'api.pid'
if(Test-Path $pidfile){
  $apiId=[int](Get-Content -LiteralPath $pidfile)
  $running=Get-CimInstance Win32_Process -Filter "ProcessId=$apiId"
  $runtimeJar=Join-Path $state 'studio-api.jar'
  $projectJar=Join-Path $root 'target/studio-api-0.1.0.jar'
  if($running){
    if($running.Name -ne 'java.exe' -or !($running.CommandLine.Contains($runtimeJar) -or $running.CommandLine.Contains($projectJar))){
      throw 'PID file points to a different process; stop aborted.'
    }
    Stop-Process -Id $apiId -Force
    Wait-Process -Id $apiId -Timeout 15 -ErrorAction SilentlyContinue
  }
}
& (Join-Path $PSScriptRoot 'start-api.ps1') -Background
