param(
    [Parameter(Mandatory = $true)][string]$PackagedJar,
    [Parameter(Mandatory = $true)][string]$Scratch,
    [string]$ReportPath
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$jarPath = (Resolve-Path -LiteralPath $PackagedJar).Path
$digest = (Get-FileHash -LiteralPath $jarPath -Algorithm SHA256).Hash.ToLowerInvariant()
$scratchPath = [IO.Path]::GetFullPath($Scratch)
$cachePath = Join-Path $scratchPath $digest
$classDir = Join-Path $cachePath 'BOOT-INF/classes'
$libDir = Join-Path $cachePath 'BOOT-INF/lib'
$probeDir = Join-Path $cachePath 'diagnostic-classes'
$null = New-Item -ItemType Directory -Force -Path $probeDir
if (-not $ReportPath) { $ReportPath = Join-Path $project 'tests/evidence/v51/performance/room-server-components.json' }
$layout = Join-Path $project 'client/public/models/hangang-sunset.json'
$marker = Join-Path $cachePath '.extracted'
if (-not (Test-Path -LiteralPath $marker)) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($jarPath)
    try {
        $prefix = [IO.Path]::GetFullPath($cachePath) + [IO.Path]::DirectorySeparatorChar
        foreach ($entry in $zip.Entries) {
            if (($entry.FullName -notlike 'BOOT-INF/classes/*' -and $entry.FullName -notlike 'BOOT-INF/lib/*.jar') -or -not $entry.Name) { continue }
            $path = [IO.Path]::GetFullPath((Join-Path $cachePath $entry.FullName))
            if (-not $path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid JAR path' }
            $null = New-Item -Force -ItemType Directory -Path ([IO.Path]::GetDirectoryName($path))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $path, $true)
        }
    } finally { $zip.Dispose() }
    [IO.File]::WriteAllText($marker, $digest)
}
$cp = $classDir + [IO.Path]::PathSeparator + $libDir + [IO.Path]::DirectorySeparatorChar + '*'
$source = Join-Path $PSScriptRoot 'RoomTimingProbe.java'
& javac '-J-XX:ActiveProcessorCount=1' '-J-Xms16m' '-J-Xmx96m' '-proc:none' '-encoding' 'UTF-8' '-cp' $cp '-d' $probeDir $source
if ($LASTEXITCODE -ne 0) { throw "Probe compilation failed, javac exit $LASTEXITCODE" }
$runtimeCp = $probeDir + [IO.Path]::PathSeparator + $cp
& java '-XX:ActiveProcessorCount=1' '-XX:+UseSerialGC' '-Xms16m' '-Xmx96m' '-cp' $runtimeCp 'kr.zerokm.studio.RoomTimingProbe' $layout ([IO.Path]::GetFullPath($ReportPath)) $digest
if ($LASTEXITCODE -ne 0) { throw "Probe failed, Java exit $LASTEXITCODE" }
