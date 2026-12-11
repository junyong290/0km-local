param([string]$Ffmpeg='ffmpeg',[string]$Evidence=(Join-Path $PSScriptRoot '../../../departure-review'))
$ErrorActionPreference='Stop'
$take=Get-Content -LiteralPath (Join-Path $Evidence 'take.txt') -Raw
$take=$take.Trim()
$delay=[int](Get-Content -LiteralPath (Join-Path $take 'delay.txt'))
if($delay -lt 0){throw 'Audio predates the recording. Inspect sync.json before encoding.'}
# Preserve the CDP frame clock. The offset aligns the actual rip in the Chrome
# output bus with its input event, even when the audio clock was suspended earlier.
& $Ffmpeg -loglevel error -y -f concat -safe 0 -i "$take/frames.txt" -i "$take/sound.webm" -vf 'fps=30,format=yuv420p' -af "adelay=${delay}:all=1,apad" -shortest -c:v libx264 -threads 2 -preset veryfast -crf 17 -c:a aac -b:a 192k -movflags +faststart "$Evidence/boarding.mp4"
if($LASTEXITCODE){throw 'Video encoding failed'}
& $Ffmpeg -loglevel error -y -i "$Evidence/boarding.mp4" -vn -c:a copy "$Evidence/flight.m4a"
if($LASTEXITCODE){throw 'Audio extraction failed'}
