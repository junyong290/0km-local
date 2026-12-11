# PowerShell 7. Only the disposable -Check API is restarted, never the personal instance.
param([string]$OutputDir="work/full-$(Get-Date -Format yyyyMMdd-HHmmss)")
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$state=(Resolve-Path server/.runtime/check).Path
$jar=Join-Path $state 'studio-api.jar'
if((Get-FileHash $jar).Hash -ne (Get-FileHash server/target/studio-api-0.1.0.jar).Hash){throw 'Build and start the matching -Check API first'}
if($env:ZKM_V5_ADMIN_ID -or $env:ZKM_CHECK_OPERATOR){throw 'Use a fresh shell without operator overrides'}
function CheckApi {
  $id=[int](Get-Content "$state/api.pid")
  $p=Get-CimInstance Win32_Process -Filter "ProcessId=$id"
  $listener=Get-NetTCPConnection -State Listen -LocalPort 18389
  if($listener.LocalAddress -ne '127.0.0.1' -or $listener.OwningProcess -ne $id -or
     $p.Name -ne 'java.exe' -or !$p.CommandLine.Contains($jar)){throw 'Expected local -Check API'}
  return $id
}
function StopCheckApi {
  $id=CheckApi
  & pwsh.exe -NoProfile -File scripts/stop-studio-api.ps1 -TargetId $id -Jar $jar -Send
  if($LASTEXITCODE){throw 'Cannot safely signal isolated API'}
  if(Get-Process -Id $id -ErrorAction SilentlyContinue){Wait-Process -Id $id -Timeout 90}
}
function StartCheckApi {
  & pwsh.exe -NoProfile -File Start-Studio.ps1 -Check -ServeOnly -NoBrowser
  if($LASTEXITCODE){throw 'Check API failed to start'}
}
$null=CheckApi
$base='http://127.0.0.1:18389/api/v1/auth'
$csrf=Invoke-RestMethod "$base/csrf" -SessionVariable session
$tag=[guid]::NewGuid().ToString('N').Substring(0,10)
$account=@{nickname="qa$tag";email="qa-$tag@test.invalid";password=[guid]::NewGuid().ToString()}
$body=$account|ConvertTo-Json -Compress
$me=Invoke-RestMethod "$base/signup" -WebSession $session -Method Post -ContentType application/json -Body $body -Headers @{'X-CSRF-TOKEN'=$csrf.token;'Idempotency-Key'=[guid]::NewGuid().ToString()}
$operator=[guid]::Parse($me.id).ToString()
StopCheckApi
try {
  $env:ZKM_V5_ADMIN_ID=$operator
  StartCheckApi
  Remove-Item Env:ZKM_V5_ADMIN_ID
  $env:ZKM_CHECK_OPERATOR=$body
  & pwsh.exe -NoProfile -File scripts/check-memory.ps1 -Suite Backend -Capacity -OutputDir $OutputDir
  if($LASTEXITCODE){throw 'Full verification failed'}
  if(!(Select-String "$OutputDir/run.log" -Pattern 'Tests run: [1-9][0-9]*, Failures: 0, Errors: 0, Skipped: 0\s*$' | Where-Object {$_.Line -notmatch ' -- in '})){
    throw 'No complete unskipped result'
  }
} finally {
  Remove-Item Env:ZKM_CHECK_OPERATOR,Env:ZKM_V5_ADMIN_ID -ErrorAction SilentlyContinue
  if(Get-NetTCPConnection -State Listen -LocalPort 18389 -ErrorAction SilentlyContinue){StopCheckApi}
  StartCheckApi
}
