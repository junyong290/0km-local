param([Parameter(Mandatory)][string]$EvidenceDir,[string]$SpaceSlug='hangang-sunset')
$ErrorActionPreference='Stop'
$EvidenceDir=[IO.Path]::GetFullPath($EvidenceDir)
$base='http://127.0.0.1:18385/api/v1'
$session=[Microsoft.PowerShell.Commands.WebRequestSession]::new()
$csrf=(Invoke-RestMethod "$base/auth/csrf" -WebSession $session).token
function Request([string]$method,[string]$path,[hashtable]$data) {
 $options=@{Method=$method;Uri="$base$path";WebSession=$session;Headers=@{'X-CSRF-TOKEN'=$csrf;'Idempotency-Key'=[guid]::NewGuid().ToString()};ContentType='application/json; charset=utf-8'}
 if ($null -ne $data){$options.Body=$data | ConvertTo-Json -Depth 5}
 return Invoke-RestMethod @options
}
$id=[guid]::NewGuid().ToString('N').Substring(0,12)
$user=Request POST '/auth/signup' @{email="retention-$id@test.invalid";password=[guid]::NewGuid().ToString();nickname="보존검증$id"}
$csrf=(Invoke-RestMethod "$base/auth/csrf" -WebSession $session).token
$space=Request GET "/spaces/$SpaceSlug"
$room=$space.roomId
$tab=[guid]::NewGuid().ToString()
$m=Request POST "/rooms/$room/join" @{tabId=$tab;transitionIntent='ENTER_ONLY'}
$null=Request POST "/rooms/$room/leave" @{tabId=$tab;controllerVersion=$m.controllerVersion;expectedVersion=$m.version}
$review=Request POST "/spaces/$($space.id)/reviews" @{rating=5;body="원천 갱신 보존 시험 $id"}
$null=Request POST '/me/favorites' @{type='SPACE';targetId=$space.id}
try{
 & (Join-Path $PSScriptRoot 'import-catalog.ps1') -EvidenceFile (Join-Path $EvidenceDir 'import-pass-1.json')
 & (Join-Path $PSScriptRoot 'import-catalog.ps1') -EvidenceFile (Join-Path $EvidenceDir 'import-pass-2.json')
 $first=Get-Content -Raw -Encoding utf8 (Join-Path $EvidenceDir 'import-pass-1.json') | ConvertFrom-Json
 $second=Get-Content -Raw -Encoding utf8 (Join-Path $EvidenceDir 'import-pass-2.json') | ConvertFrom-Json
 $rows1=$first.after.landmarks | ConvertTo-Json -Compress
 $rows2=$second.after.landmarks | ConvertTo-Json -Compress
 $keptReview=@((Request GET "/spaces/$($space.id)/reviews") | Where-Object id -eq $review.id).Count -eq 1
 $keptFavorite=@((Request GET '/me/favorites') | Where-Object targetId -eq $space.id).Count -eq 1
 $states=@($first.before,$first.after,$second.before,$second.after)
 $visitHashes=@($states.spaceVisitFingerprint | Sort-Object -Unique)
 $linkedHashes=@($states.reviewAndFavoriteFingerprint | Sort-Object -Unique)
 $revisions=@($states | ForEach-Object {ConvertTo-Json -Compress -InputObject $_.sourceRevisions} | Sort-Object -Unique)
 if(!$keptFavorite -or !$keptReview -or $rows1 -ne $rows2 -or $second.after.rowCount -ne 6 -or $visitHashes.Count -ne 1 -or $linkedHashes.Count -ne 1 -or $revisions.Count -ne 1 -or $second.after.spaceVisitCount -lt 1){throw 'Reimport assertions failed'}
 $proof=[ordered]@{firstCount=$first.after.rowCount;secondCount=$second.after.rowCount;identicalSourceLandmarkSpaceRoomIds=$true;sourceRevisionCount=$second.after.sourceRevisions.Count;sourceRevisionsUnchanged=$true;reviewId=$review.id;reviewRetained=$keptReview;favoriteSpaceId=$space.id;favoriteRetained=$keptFavorite;spaceVisitRows=$second.after.spaceVisitCount;spaceVisitsUnchanged=$true;spaceVisitFingerprint=$visitHashes[0]}
 $proof | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $EvidenceDir 'retention.json')
 $proof | ConvertTo-Json
} finally {
 $null=Request DELETE "/reviews/$($review.id)"
 $null=Request DELETE "/me/favorites/SPACE/$($space.id)"
}
