param([Parameter(Mandatory)][string]$CredentialsFile,[Parameter(Mandatory)][string]$EvidenceFile)
$ErrorActionPreference='Stop'
$creds=Get-Content -Raw -Encoding UTF8 -LiteralPath $CredentialsFile | ConvertFrom-Json
$base='http://127.0.0.1:18385/api/v1'
$session=[Microsoft.PowerShell.Commands.WebRequestSession]::new()
$token=(Invoke-RestMethod "$base/auth/csrf" -WebSession $session).token
function Invoke-Admin([string]$method,[string]$path,[hashtable]$data) {
  $params=@{Uri="$base$path";Method=$method;WebSession=$session;Headers=@{'X-CSRF-TOKEN'=$token};ContentType='application/json; charset=utf-8'}
  if($data){$params.Body=$data|ConvertTo-Json}
  return Invoke-RestMethod @params
}
$me=Invoke-Admin POST '/auth/login' @{email=$creds.email;password=$creds.password}
if(!$me.canAdmin){throw 'Explicit ZKM_V5_ADMIN_ID required for the test operator.'}
$token=(Invoke-RestMethod "$base/auth/csrf" -WebSession $session).token
$run=Invoke-Admin POST '/admin/import-runs' @{}
for($i=0;$i -lt 60;$i++){ $run=Invoke-Admin GET "/admin/import-runs/$($run.id)";if($run.status -ne 'STAGING'){break};Start-Sleep -Milliseconds 200 }
if($run.status -ne 'VALIDATED'){throw "Staging result $($run.status)"}
$published=Invoke-Admin POST "/admin/import-runs/$($run.id)/publish" @{}
if($published.status -ne 'PUBLISHED' -or $published.recordCount -ne 6){throw 'Publish failed'}
$landmark=Invoke-Admin GET '/landmarks/lotte-world-tower'
$ok=$false
try{
  $null=Invoke-Admin PATCH "/admin/landmarks/$($landmark.id)" @{visible=$false}
  try{ $null=Invoke-Admin GET "/landmarks/$($landmark.id)" }catch{ if([int]$_.Exception.Response.StatusCode -eq 404){$ok=$true}else{throw} }
  if(!$ok){throw 'Hidden landmark remained public'}
}finally{ $null=Invoke-Admin PATCH "/admin/landmarks/$($landmark.id)" @{visible=$true} }
$after=Invoke-Admin GET "/landmarks/$($landmark.id)"
if($after.id -ne $landmark.id){throw 'Restored key changed'}
$result=@{importRun=$run.id;validatedCount=$run.recordCount;publishState=$published.status;hiddenLookupStatus=404;restoredLandmarkId=$after.id;sha256=$published.sha256}
$result|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath $EvidenceFile
$result|ConvertTo-Json
