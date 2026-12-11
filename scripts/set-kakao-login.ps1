param([switch]$Verify,[switch]$ProtectExisting)
$ErrorActionPreference='Stop'
$dir=Join-Path $PSScriptRoot '../server/.runtime/studio'
if(!(Test-Path "$dir/app.pass")){throw 'Start the existing Studio first.'}
function Secret($label){
  $v=Read-Host $label -AsSecureString
  $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($v)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p).Trim() }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}
$file=Join-Path $dir 'kakao-login.properties'
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
function Protect-File([string]$path){
  $item=Get-Item -LiteralPath $path -Force
  if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected link. No credentials written.'}
  # Start with an empty DACL. Only Access is marked dirty. Never read or
  # persist SACL, owner or group, even on Windows PowerShell 5.1.
  $acl=[Security.AccessControl.FileSecurity]::new()
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))
  if($PSVersionTable.PSEdition -eq 'Desktop'){$item.SetAccessControl($acl)}
  else{[IO.FileSystemAclExtensions]::SetAccessControl($item,$acl)}
  Assert-Private $path
}
function Assert-Private([string]$path){
  $acl=Get-Acl -LiteralPath $path
  $rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  if(!$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $sid.Value -or
    $rules[0].AccessControlType -ne 'Allow' -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value){
    throw 'The file is not private to the current Windows account.'
  }
}
function Confirm-Config([string]$path){
  Assert-Private $path
  $raw=[IO.File]::ReadAllText($path)
  if($raw -cnotmatch '\Akey=[a-zA-Z0-9_-]{20,128}\r?\nsecret=(?:[a-zA-Z0-9_-]{12,256})?\r?\n?\z'){throw 'Incomplete configuration.'}
  Write-Host 'REST API key present. Current-user-only access verified.'
  Write-Host ('Login Client Secret present: '+[bool]($raw -cmatch '(?m)^secret=\S+'))
}
if($Verify -or $ProtectExisting){
  if(!(Test-Path -LiteralPath $file)){throw 'No saved login configuration.'}
  if($ProtectExisting){Protect-File $file}
  Confirm-Config $file
  return
}
Write-Host 'Kakao Developers > App > Platform key > REST API key'
Write-Host 'Register http://127.0.0.1:18388/api/v1/auth/kakao/callback'
$key=Secret 'REST API key (never enter an admin key)'
$secret=Secret 'Login Client Secret (leave empty ONLY if disabled in Kakao)'
if($key -notmatch '^[a-zA-Z0-9_-]{20,128}$' -or ($secret -and $secret -notmatch '^[a-zA-Z0-9_-]{12,256}$')){throw 'Invalid key format'}
if(!$secret -and (Read-Host 'Is the login secret disabled? Type YES') -cne 'YES'){throw 'Cancelled'}
$tmp=Join-Path $dir ([guid]::NewGuid().ToString()+'.tmp')
try {
  [IO.File]::Open($tmp,[IO.FileMode]::CreateNew).Dispose()
  Protect-File $tmp
  [IO.File]::WriteAllText($tmp,"key=$key`nsecret=$secret`n",[Text.Encoding]::ASCII)
  if(Test-Path -LiteralPath $file){
    Protect-File $file
    [IO.File]::Replace($tmp,$file,[System.Management.Automation.Language.NullString]::Value)
  }else{[IO.File]::Move($tmp,$file)}
  Confirm-Config $file
} finally {
  Remove-Variable key,secret -ErrorAction SilentlyContinue
  if(Test-Path -LiteralPath $tmp){[IO.File]::Delete($tmp)}
}
Write-Host 'Saved for this Windows user. Refresh the login page after the API update.'
