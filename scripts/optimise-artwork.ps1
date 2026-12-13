# Re-encodes the source artwork (design/artwork/*.png) into the light JPEGs
# the app ships: a full-size version for desktops and a 960 px one for phones
# and tablets. Uses only Windows' built-in .NET imaging, no packages.
#
#   powershell -ExecutionPolicy Bypass -File scripts/optimise-artwork.ps1

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$sourceDir = Join-Path $root "design/artwork"
$outDir = Join-Path $root "src/assets/art"
New-Item -ItemType Directory -Force $outDir | Out-Null

$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }

function Save-Jpeg($image, [int]$width, [string]$path, [long]$quality) {
    $height = [int][Math]::Round($image.Height * $width / $image.Width)
    $bitmap = New-Object System.Drawing.Bitmap $width, $height
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.DrawImage($image, 0, 0, $width, $height)
    $params = New-Object System.Drawing.Imaging.EncoderParameters 1
    $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), $quality
    $bitmap.Save($path, $codec, $params)
    $graphics.Dispose()
    $bitmap.Dispose()
}

Get-ChildItem $sourceDir -Filter *.png | ForEach-Object {
    $image = [System.Drawing.Image]::FromFile($_.FullName)
    $name = $_.BaseName
    Save-Jpeg $image $image.Width (Join-Path $outDir "$name.jpg") 80
    Save-Jpeg $image 960 (Join-Path $outDir "$name-960.jpg") 78
    $image.Dispose()
    Write-Output $name
}
