param([string]$Dotnet="dotnet",[string]$Python="python",[string]$Wix="wix",[string]$Out=(Join-Path $PSScriptRoot "build"))
$ErrorActionPreference="Stop"
$Out=[IO.Path]::GetFullPath($Out)
New-Item -ItemType Directory -Force $Out | Out-Null
& $Dotnet publish (Join-Path $PSScriptRoot desktop/Mate.csproj) -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -o (Join-Path $Out payload)
if($LASTEXITCODE){throw "Desktop build failed"}
& (Join-Path $PSScriptRoot setup/build_ocr.ps1) -Out (Join-Path $Out MateOcr.exe)
& $Python -m PyInstaller --noconfirm --onedir --windowed --add-binary "$Out/MateOcr.exe;." --exclude-module numpy --exclude-module networkx --exclude-module onnxruntime --exclude-module pymupdf4llm --exclude-module pymupdf_layout --name MatePdf --workpath (Join-Path $Out pybuild) --specpath $Out --distpath (Join-Path $Out frozen) (Join-Path $PSScriptRoot pdf/mate_pdf.py)
if($LASTEXITCODE){throw "PDF build failed"}
Copy-Item (Join-Path $PSScriptRoot licenses) (Join-Path $Out payload) -Recurse -Force
& $Python (Join-Path $PSScriptRoot setup/example.py) (Join-Path $Out payload/example.pdf)
if($LASTEXITCODE){throw "Example generation failed"}
& $Python (Join-Path $PSScriptRoot setup/make_msi.py) (Join-Path $Out payload) (Join-Path $Out frozen/MatePdf) (Join-Path $Out 0km-MATE-4.3.3-x64.msi) (Get-Command $Wix).Source
if($LASTEXITCODE){throw "MSI build failed"}
