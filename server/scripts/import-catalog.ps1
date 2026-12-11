param([string]$EvidenceFile)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$state=if($env:ZKM_V5_RUNTIME){[IO.Path]::GetFullPath($env:ZKM_V5_RUNTIME)}else{Join-Path $root '.runtime'}
if(!$env:ZKM_V5_DB_PASSWORD){$env:ZKM_V5_DB_PASSWORD=[IO.File]::ReadAllText((Join-Path $state 'app.pass'))}
$jar=Join-Path $root 'target/studio-api-0.1.0.jar'
if($EvidenceFile){$EvidenceFile=[IO.Path]::GetFullPath($EvidenceFile)}
Push-Location $root
try {
  $options=@('-Dfile.encoding=UTF-8','-Dloader.main=kr.zerokm.studio.ImportCli','-cp',$jar,'org.springframework.boot.loader.launch.PropertiesLauncher')
  if($EvidenceFile){$options+=$EvidenceFile}
  & java @options
  if($LASTEXITCODE -ne 0){throw "Import failed ($LASTEXITCODE)"}
} finally {Pop-Location}
