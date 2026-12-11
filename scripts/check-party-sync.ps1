# Read-only cross-check for a specifically identified room. Does not record a device or collect member identities.
param([Parameter(Mandatory)][string]$Departure,[Parameter(Mandatory)][ValidatePattern('^[0-9]{2}[A-F]$')][string]$SeatA,
 [Parameter(Mandatory)][ValidatePattern('^[0-9]{2}[A-F]$')][string]$SeatB,[switch]$Check)
$ErrorActionPreference='Stop'
if($SeatA -eq $SeatB){throw 'Two distinct seats required'}
if($Departure -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$'){throw 'Pass the departure minute with an explicit offset, e.g. YYYY-MM-DDTHH:mm+09:00'}
$start=[DateTimeOffset]::Parse($Departure,[cultureinfo]::InvariantCulture).ToUnixTimeMilliseconds()
$end=$start+60000
$server=(Resolve-Path "$PSScriptRoot/../server").Path
$runtime=Join-Path $server $(if($Check){'.runtime/check'}else{'.runtime/studio'})
$port=if($Check){13388}else{13387}
$mysql=if($env:ZKM_V5_MYSQL_HOME){Join-Path $env:ZKM_V5_MYSQL_HOME 'bin/mysql.exe'}else{Join-Path $server '.runtime/mysql-tools/bin/mysql.exe'}
$prev=$env:MYSQL_PWD
try{
 $env:MYSQL_PWD=[IO.File]::ReadAllText("$runtime/app.pass").Trim()
 $options=@('--no-defaults','--protocol=TCP','--host=127.0.0.1',"--port=$port",'--user=zkm_v5_app','--batch','--skip-column-names','zkm_v5_studio')
 $actual=& $mysql @options -e 'SELECT @@datadir'
 if($LASTEXITCODE -or [IO.Path]::GetFullPath($actual).TrimEnd('\','/') -ne (Join-Path $runtime 'mysql')){throw 'Unexpected database directory'}
 # Only previously validated seats and integer epoch values are interpolated.
 $query=@"
START TRANSACTION READ ONLY;
SELECT JSON_OBJECT('passengers',COUNT(*),'readyBeforeDeparture',SUM(p.ready_ms<=f.departure),
 'boarded',COUNT(j.id),'distinctStarts',COUNT(DISTINCT j.start_ms),
 'scheduledStarts',SUM(CASE WHEN j.start_ms=f.departure THEN 1 ELSE 0 END),
 'minBoardingDelayMs',MIN(p.joined_ms-f.departure),'maxBoardingDelayMs',MAX(p.joined_ms-f.departure),
 'arrived',SUM(CASE WHEN j.state='ARRIVED' THEN 1 ELSE 0 END))
FROM study_flight f JOIN study_passenger p ON p.flight_id=f.id
LEFT JOIN journey j ON j.id=p.journey_id
WHERE f.departure >= $start AND f.departure < $end AND p.seat IN ('$SeatA','$SeatB')
GROUP BY f.id HAVING COUNT(DISTINCT p.seat)=2 LIMIT 2;
COMMIT;
"@
 $rows=@(& $mysql @options -e $query)
 if($LASTEXITCODE){throw 'Read-only lookup failed'}
 if($rows.Count -ne 1){throw "No unique match for that minute and seat pair (matches: $($rows.Count))."}
 $rows[0]
}finally{$env:MYSQL_PWD=$prev}
