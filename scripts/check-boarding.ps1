# Only the isolated -Check API, Web and MySQL ports. No operator accounts.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
if ($env:ZKM_V5_ADMIN_ID -or $env:ZKM_CHECK_OPERATOR -or $env:ZERO_TEST_ORIGIN) {
  throw 'Run in a shell without identity or test origin overrides.'
}
$dir = "work/boarding-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path $dir | Out-Null
function Invoke-BoardingCheck([string]$Program,[string[]]$Arguments) {
  & $Program @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Check failed. See $dir" }
}
Invoke-BoardingCheck node @('--experimental-strip-types','--import','./tests/client/cabin-imports.mjs','--test','--test-concurrency=1','tests/client/*.test.mjs','scripts/test-beta-access.mjs')
Invoke-BoardingCheck pwsh.exe @('-NoProfile','-File','Start-Studio.ps1','-Check','-ServeOnly','-NoBrowser')
# The memory guard checks PID ownership and all three test ports before launching the suite.
Invoke-BoardingCheck pwsh.exe @('-NoProfile','-File','scripts/check-memory.ps1','-Suite','Backend','-Capacity','-OutputDir',"$dir/backend")
Get-Content "$dir/backend/run.log" -Tail 12
if (!(Test-Path 'server/.runtime/check/invite.key') -or !(Test-Path 'server/.runtime/check/invite.crt')) {
  throw 'Missing local test TLS certificate and key. See docs/ticket-audio.md.'
}
$env:ZERO_CHECK_TLS_PORT = '18404'
foreach ($test in 'join-journey','reconnect-flight') {
  $env:ZERO_INVITE_EVIDENCE = "$dir/$test"
  Invoke-BoardingCheck node @("tests/client/$test.cjs")
}
Write-Host "Boarding checks complete. See $dir"
