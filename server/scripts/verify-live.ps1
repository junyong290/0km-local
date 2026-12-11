param([switch]$Capacity,[string]$AdminCredentialsFile)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$state=if($env:ZKM_V5_RUNTIME){[IO.Path]::GetFullPath($env:ZKM_V5_RUNTIME)}else{Join-Path $root '.runtime'}
$env:ZKM_V5_RUNTIME=$state
if(!$env:ZKM_V5_DB_PASSWORD){$env:ZKM_V5_DB_PASSWORD=[IO.File]::ReadAllText((Join-Path $state 'app.pass'))}
if($AdminCredentialsFile){$env:ZKM_V5_TEST_ADMIN_FILE=(Resolve-Path -LiteralPath $AdminCredentialsFile).Path}
$env:ZKM_V5_LIVE_TEST='true'
$env:ZKM_V5_CAPACITY_TEST=if($Capacity){'true'}else{'false'}
Push-Location $root
try {
  & ./mvnw.cmd test
  if($LASTEXITCODE -ne 0){throw 'Live tests failed'}
} finally {Pop-Location}
