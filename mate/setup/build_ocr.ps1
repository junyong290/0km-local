param([Parameter(Mandatory=$true)][string]$Out)
$ErrorActionPreference='Stop'
$framework=Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
$ref=Join-Path ${env:ProgramFiles(x86)} 'Reference Assemblies/Microsoft/Framework/.NETFramework/v4.8'
$metadata=Get-ChildItem (Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/UnionMetadata') -Filter Windows.winmd -Recurse | Where-Object {$_.Directory.Name -match '^10\.'} | Sort-Object FullName -Descending | Select-Object -First 1
if(!$metadata){throw 'Windows 10/11 SDK metadata required to build local OCR'}
& (Join-Path $framework 'csc.exe') /nologo /target:exe /optimize+ "/out:$Out" "/reference:$($metadata.FullName)" "/reference:$ref/Facades/System.Runtime.dll" "/reference:$ref/Facades/System.Runtime.InteropServices.WindowsRuntime.dll" "/reference:$framework/System.Runtime.WindowsRuntime.dll" "/reference:$framework/System.Web.Extensions.dll" (Join-Path $PSScriptRoot '../pdf/MateOcr.cs')
if($LASTEXITCODE){throw 'Windows OCR build failed'}
