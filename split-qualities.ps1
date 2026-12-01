param(
    [string]$InputFile
)

# Find ffmpeg
$ffmpegCmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffmpegCmd) {
    $wingetBin = Get-ChildItem -Path "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Filter "ffmpeg.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($wingetBin) {
        $ffmpeg = $wingetBin.FullName
    } else {
        Write-Host "ERROR: ffmpeg not found! Please install it with: winget install Gyan.FFmpeg" -ForegroundColor Red
        exit 1
    }
} else {
    $ffmpeg = $ffmpegCmd.Source
}

if (-not $InputFile) {
    $InputFile = Read-Host "Drag and drop your 1080p video file here and press Enter"
}
$InputFile = $InputFile.Trim('"').Trim("'")

if (-not (Test-Path $InputFile -PathType Leaf)) {
    Write-Host "ERROR: File not found: $InputFile" -ForegroundColor Red
    exit 1
}

$baseName = [System.IO.Path]::GetFileNameWithoutExtension($InputFile)
$outDir = Join-Path $PSScriptRoot ("encoded\" + $baseName)
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Encoding: $baseName" -ForegroundColor White
Write-Host " Output:   $outDir" -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan

$qualities = @(
    @{ Name = "1080p"; Height = 1080; Crf = 22 },
    @{ Name = "720p";  Height = 720;  Crf = 23 },
    @{ Name = "480p";  Height = 480;  Crf = 24 },
    @{ Name = "360p";  Height = 360;  Crf = 25 }
)

foreach ($q in $qualities) {
    $outFile = Join-Path $outDir ($q.Name + ".mp4")
    Write-Host "`nCreating $($q.Name)..." -ForegroundColor Yellow
    & $ffmpeg -y -i "$InputFile" -vf "scale=-2:$($q.Height)" -c:v libx264 -preset fast -crf $($q.Crf) -movflags +faststart -c:a aac -b:a 128k "$outFile"
    if ($LASTEXITCODE -eq 0) {
        $sizeMB = [math]::Round((Get-Item $outFile).Length / 1MB, 1)
        Write-Host "Done: $($q.Name).mp4 ($sizeMB MB)" -ForegroundColor Green
    } else {
        Write-Host "Failed: $($q.Name)" -ForegroundColor Red
    }
}

Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host " ALL QUALITIES READY!" -ForegroundColor Green
Write-Host " Upload the files in: $outDir" -ForegroundColor White
Write-Host " to your Hugging Face Dataset, then send me the 4 links!" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
