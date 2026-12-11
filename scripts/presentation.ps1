param([ValidateSet('status','open','close','demo')][string]$Mode='status',[string]$ApprovedHost='')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$state=Join-Path $PWD 'server/.runtime/studio'
$t=Join-Path $env:ProgramFiles 'Tailscale/tailscale.exe'
$env:Path=(Split-Path $t)+';'+$env:Path
function TS([string[]]$Arguments){
  & $t @Arguments
  if($LASTEXITCODE){throw 'Tailscale command failed. Check sign-in, device permission and the message above.'}
}
function Probe($url){
  try{(Invoke-WebRequest -UseBasicParsing -TimeoutSec 7 -Uri $url).StatusCode -eq 200}catch{$false}
}
if($Mode -eq 'demo'){
  & .\Start-Studio.ps1 -Check -ServeOnly -NoBrowser
  if(!(Probe 'http://127.0.0.1:18389/api/v1/health')){throw 'Check API unavailable'}
  node scripts/demo-account.mjs
  if($LASTEXITCODE){throw 'Demo account creation failed'}
  Start-Process "$env:ProgramFiles/Google/Chrome/Application/chrome.exe" -ArgumentList '--new-window','http://127.0.0.1:18390/#/auth'
  return
}
if($Mode -eq 'status'){
  "Web 18388     $(Probe 'http://127.0.0.1:18388/')"
  "API 18387     $(Probe 'http://127.0.0.1:18387/api/v1/health')"
  "MySQL 13387   $([bool](Get-NetTCPConnection -LocalPort 13387 -State Listen -ErrorAction SilentlyContinue))"
  "Log           $state/startup.log"
  if(!(Test-Path $t)){return}
}
$s=TS @('status','--json') | ConvertFrom-Json
$dns=([string]$s.Self.DNSName).TrimEnd('.')
$origin='https://'+$dns
$cfg=Join-Path $state 'fixed-invite.txt'
$approved=if(Test-Path $cfg){(Get-Content $cfg -Raw).Trim()}else{''}
if($Mode -eq 'status'){
  "Tailscale     $($s.BackendState) $dns"
  TS @('funnel','status')
  if($approved){"Invite HTTPS   $(Probe ($approved+'/invite-health'))";"Log            $state/fixed-invite.log"}
  return
}
if($s.BackendState -ne 'Running' -or $dns -notmatch '^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$'){throw 'Connect Tailscale first.'}
$config=TS @('serve','status','--json') | ConvertFrom-Json
$web=$config.Web."${dns}:443"
$ours=$web -and ($web.Handlers.PSObject.Properties.Name -join ',') -eq '/' -and $web.Handlers.'/'.Proxy -eq 'http://127.0.0.1:18440'
if(($config.TCP.'443' -or $web) -and !$ours){throw 'Port 443 has another mapping. Left unchanged.'}
if($approved -and $approved -ne $origin){throw 'The approved device name changed. Review Tailscale and Kakao domains.'}
if($Mode -eq 'close'){
  if($ours){TS @('funnel','--https=443','off')}
  node scripts/fixed-invite.mjs disable
  TS @('funnel','status')
  return
}
if(!$approved){
  if(!$ApprovedHost){$ApprovedHost=Read-Host "PUBLIC HTTPS for invited users persists across restart. Type $dns to approve"}
  if($ApprovedHost -cne $dns){throw 'No publication approved'}
  if(Get-NetTCPConnection -State Listen -LocalPort 18440 -ErrorAction SilentlyContinue){throw 'Unexpected gateway on 18440'}
  node scripts/fixed-invite.mjs enable --allow-public-invitations $origin
  if($LASTEXITCODE){throw 'Could not pin invite origin'}
}
if(Get-ScheduledTask -TaskName '0km Studio - local launcher' -ErrorAction SilentlyContinue){
  Start-ScheduledTask -TaskName '0km Studio - local launcher'
}else{
  node scripts/start-desktop.cjs --no-browser
  if($LASTEXITCODE){throw 'Local launch failed'}
}
$ok=$false
for($i=0;$i -lt 60;$i++){
  $p=Get-NetTCPConnection -State Listen -LocalPort 18440 -ErrorAction SilentlyContinue
  if($p -and $p.LocalAddress -eq '127.0.0.1'){
    $cmd=(Get-CimInstance Win32_Process -Filter "ProcessId=$($p.OwningProcess)").CommandLine
    if(!$cmd.Contains((Join-Path $PSScriptRoot 'fixed-invite.mjs')) -or $cmd -notmatch ' "?serve"?$'){throw 'Wrong gateway process'}
    $ok=$true;break
  }
  Start-Sleep 2
}
if(!$ok){throw 'Gateway did not start. Check startup.log.'}
TS @('funnel','--bg','--https=443','http://127.0.0.1:18440')
for($i=0;$i -lt 20;$i++){
  if(Test-Path "$state/invite-origin.properties"){
    $lease=ConvertFrom-StringData (Get-Content "$state/invite-origin.properties" -Raw)
    if($lease.ZKM_STUDY_PUBLIC_ORIGIN -eq $origin -and [long]$lease.expires -gt [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()){
      "Ready $origin/invite-health";return
    }
  }
  Start-Sleep 3
}
throw 'HTTPS verification pending. Inspect fixed-invite.log. Use Stop-Fixed.cmd to close.'
