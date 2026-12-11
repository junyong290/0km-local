# PowerShell 7. Monitor only the child launched here. Never stop Studio or user applications.
param([Parameter(Mandatory)][ValidateSet('Backend','Party')]$Suite,[switch]$Capacity,[string]$OutputDir)
$ErrorActionPreference='Stop'
if ($PSVersionTable.PSVersion.Major -lt 7) {throw 'Use pwsh 7'}
$root=Split-Path $PSScriptRoot
Set-Location $root
$state=Join-Path $root 'server/.runtime/check'
foreach($pair in @(@(18389,'api'),@(18390,'web'),@(13388,'mysql'))){
  $listener=Get-NetTCPConnection -LocalPort $pair[0] -State Listen
  $owner=[int](gc "$state/$($pair[1]).pid")
  $matchesOwner=$listener.OwningProcess -eq $owner
  if($pair[1] -eq 'mysql'){
    # Windows mysqld can delegate the listener to a supervised child.
    $db=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    $matchesOwner=($matchesOwner -or $db.ParentProcessId -eq $owner) -and $db.Name -eq 'mysqld.exe' -and $db.CommandLine.Contains("$state\mysql")
  }
  if($listener.LocalAddress -ne '127.0.0.1' -or !$matchesOwner){
    throw 'Expected isolated Studio -Check -ServeOnly'
  }
}
if(!$OutputDir){$OutputDir="work/check-$Suite-$(Get-Date -Format yyyyMMdd-HHmmss)"}
$dir=(New-Item -ItemType Directory -Path $OutputDir).FullName
Write-Host $dir
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class StudioMemory {
 [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx([In,Out] ulong[] data);
 [DllImport("psapi.dll")] static extern bool GetPerformanceInfo([Out] ulong[] data,uint size);
 public static string Sample(){
   var m=new ulong[8]; m[0]=64;
   if(!GlobalMemoryStatusEx(m))throw new System.Exception("Memory probe failed");
   // x64 PERFORMANCE_INFORMATION has a padded DWORD followed by SIZE_T counters.
   var p=new ulong[13];
   if(System.IntPtr.Size!=8 || !GetPerformanceInfo(p,104))throw new System.Exception("Kernel pool probe failed");
   return (m[2]>>20)+","+(m[4]>>20)+","+((p[9]*p[10])>>20);
 }
}
'@
'time,availableMiB,commitHeadroomMiB,nonpagedMiB'|Set-Content "$dir/memory.csv"
function CheckMemory([int]$reserve){
  $sample=[StudioMemory]::Sample()
  "$(Get-Date -Format o),$sample"|Add-Content "$dir/memory.csv"
  $ram,$commit,$pool=$sample.Split(',')
  if([long]$ram -lt $reserve -or [long]$commit -lt 2048){throw "Low memory guard: $ram MiB available RAM, $commit MiB commit headroom, $pool MiB nonpaged pool"}
}
CheckMemory 1600
if($Suite -eq 'Backend'){
  $env:ZKM_V5_CAPACITY_TEST=$Capacity.IsPresent.ToString().ToLowerInvariant()
  $exe='pwsh.exe'
  $argsList=@('-NoProfile','-File','Start-Studio.ps1','-Check','-NoBrowser')
}else{
  $env:ZERO_STUDY_EVIDENCE=$dir
  $exe='node.exe'
  $argsList=@('tests/client/party-chime.cjs')
}
$lock=[IO.File]::Open("$state/verification.lock",'OpenOrCreate','ReadWrite','None')
$p=$null
try{
  $p=Start-Process $exe -ArgumentList $argsList -WorkingDirectory $root -PassThru -WindowStyle Hidden -RedirectStandardOutput "$dir/run.log" -RedirectStandardError "$dir/error.log"
  while(!$p.WaitForExit(1000)){CheckMemory 768}
  if($p.ExitCode -ne 0){throw "Verification failed. See $dir"}
}finally{
  try {if($p -and !$p.HasExited){$p.Kill($true);$p.WaitForExit()}} finally {$lock.Dispose()}
}
