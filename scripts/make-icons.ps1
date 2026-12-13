# Generates the installable-app icons in public/icons/ from scratch:
# a dark night-sky tile with the amber গ glyph and a faint broadcast ring.
# Run: powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot "..\public\icons"
New-Item -ItemType Directory -Force $out | Out-Null

function New-Icon([int]$size, [string]$name, [double]$safe) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.TextRenderingHint = "AntiAliasGridFit"
  $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 24, 20, 30)), ([System.Drawing.Color]::FromArgb(255, 8, 8, 12)), 90
  $g.FillRectangle($bg, $rect)

  # Content is drawn inside a "safe" square so maskable crops keep it whole.
  $inner = $size * $safe
  $cx = $size / 2; $cy = $size / 2
  $ringPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70, 231, 167, 76)), ([float]($size * 0.012))
  foreach ($k in 0.92, 0.74) {
    $r = $inner * $k / 2
    $g.DrawEllipse($ringPen, [float]($cx - $r), [float]($cy - $r), [float]($r * 2), [float]($r * 2))
  }
  $font = New-Object System.Drawing.Font "Nirmala UI", ([float]($inner * 0.5)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.Alignment = "Center"; $fmt.LineAlignment = "Center"
  $amber = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 231, 167, 76))
  $box = New-Object System.Drawing.RectangleF 0, ([float]($size * 0.02)), $size, $size
  $g.DrawString([string][char]0x0997, $font, $amber, $box, $fmt)

  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

New-Icon 192 "icon-192.png" 0.9
New-Icon 512 "icon-512.png" 0.9
New-Icon 512 "maskable-512.png" 0.66
New-Icon 180 "apple-touch-icon.png" 0.82
Write-Output "Icons written to $out"
