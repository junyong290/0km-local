param([Parameter(Mandatory)][int]$TargetId,[Parameter(Mandatory)][string]$Jar,[switch]$Send)
$ErrorActionPreference='Stop'
$p=Get-CimInstance Win32_Process -Filter "ProcessId=$TargetId"
if (!$p -or $p.Name -ne 'java.exe' -or !$p.CommandLine.Contains($Jar)) {throw 'Expected 0km process only'}
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class StudioConsole {
 [DllImport("kernel32.dll")] public static extern bool FreeConsole();
 [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AttachConsole(uint pid);
 [DllImport("kernel32.dll")] public static extern uint GetConsoleProcessList(uint[] ids, uint count);
 [DllImport("kernel32.dll")] public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
 [DllImport("kernel32.dll")] public static extern bool GenerateConsoleCtrlEvent(uint type, uint group);
}
'@
[void][StudioConsole]::FreeConsole()
if(![StudioConsole]::AttachConsole($TargetId)){throw "No console: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"}
try {
 $ids=[uint32[]]::new(64)
 $count=[StudioConsole]::GetConsoleProcessList($ids,64)
 if (!$count -or $count -gt 64) {throw 'Cannot identify console'}
 $others=@($ids | Where-Object {$_ -and $_ -ne $PID})
 if($Send){
   if($others.Count -ne 1 -or $others[0] -ne $TargetId){throw 'Shared console'}
   if(![StudioConsole]::SetConsoleCtrlHandler([IntPtr]::Zero,$true)){throw 'Signal setup failed'}
   if(![StudioConsole]::GenerateConsoleCtrlEvent(0,0)){throw 'Could not request Ctrl+C'}
   Start-Sleep -Milliseconds 500
 }
} finally {[void][StudioConsole]::FreeConsole()}
