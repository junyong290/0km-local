# Explorer starts Windows PowerShell 5.1. Locate PowerShell 7 even outside Codex.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runtime = (Get-Command pwsh.exe -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1).Source
if (!$runtime) {
    $runtime = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
    if (!(Test-Path -LiteralPath $runtime)) {
        $runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' |
            Sort-Object Version -Descending |
            ForEach-Object { Join-Path $_.InstallLocation 'dependencies\native\powershell\pwsh.exe' } |
            Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
}
if (!$runtime) { throw 'PowerShell 7 is required. Install it or restore the Codex runtime.' }
$env:Path = (Split-Path -Parent $runtime) + ';' + $env:Path
& $runtime -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $root 'Start-Studio.ps1') -NoBrowser
if ($LASTEXITCODE -ne 0) { throw 'Studio could not start. See the error above.' }
$url = 'http://127.0.0.1:18388/#/'
$chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if ($chrome) {
    Start-Process -FilePath $chrome -ArgumentList $url
} else {
    Start-Process $url
}
