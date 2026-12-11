$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '../client')
Write-Host '0km | Kakao Developers > App > Platform key > JavaScript key'
Write-Host 'Use ONLY your public JavaScript key. Never paste an admin, REST or secret key.'
$key=(Read-Host 'JavaScript key').Trim()
if($key -notmatch '^[a-f0-9]{32}$'){throw 'Check the JavaScript key format.'}
$file=Join-Path $PWD '.env.local'
$old=if(Test-Path $file){[IO.File]::ReadAllText($file)}else{''}
$line='VITE_KAKAO_JS_KEY='+$key
$pattern='(?m)^[ \t]*(?:export[ \t]+)?VITE_KAKAO_JS_KEY[ \t]*=.*$'
$new=if($old -match $pattern){$old -replace $pattern,$line}else{$old+"`n"+$line+"`n"}
[IO.File]::WriteAllText($file,$new,[Text.UTF8Encoding]::new($false))
Remove-Variable key,line,old,new
& npm.cmd run build
if($LASTEXITCODE){throw 'Build failed. Please report the error without the key.'}
Write-Host 'Saved locally. Refresh the 0km host tab. Keep the invitation tunnel running.'
