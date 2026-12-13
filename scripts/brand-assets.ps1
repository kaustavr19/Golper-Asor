# Builds every logo asset from the masters in design/brand/:
#   lantern-icon.png  -> favicon, app icons (any, maskable, Apple touch)
#   wordmark.webp     -> public/brand/wordmark.png (cut out, transparent)
#   og-background.png -> public/og-image.png (link-preview card with the wordmark)
# Run: powershell -ExecutionPolicy Bypass -File scripts/brand-assets.ps1
Add-Type -AssemblyName System.Drawing, PresentationCore, WindowsBase
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public static class Brand {
  static byte[] Read(Bitmap b, out BitmapData d) {
    d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
    var px = new byte[d.Stride * b.Height]; Marshal.Copy(d.Scan0, px, 0, px.Length); return px;
  }
  // Bounding box of everything clearly brighter than the dark background.
  public static Rectangle Bounds(Bitmap src) {
    var b = new Bitmap(src); BitmapData d; var px = Read(b, out d);
    int x0 = b.Width, y0 = b.Height, x1 = -1, y1 = -1;
    for (int y = 0; y < b.Height; y++) for (int x = 0; x < b.Width; x++) {
      int i = y * d.Stride + x * 4;
      if (Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])) > 70) { x0 = Math.Min(x0, x); y0 = Math.Min(y0, y); x1 = Math.Max(x1, x); y1 = Math.Max(y1, y); }
    }
    b.UnlockBits(d); b.Dispose();
    return Rectangle.FromLTRB(x0, y0, x1 + 1, y1 + 1);
  }
  // Turns light artwork on a dark background into the same artwork on transparency.
  public static Bitmap Knockout(Bitmap src, int br, int bg, int bb) {
    var b = new Bitmap(src.Width, src.Height, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(b)) g.DrawImage(src, 0, 0, src.Width, src.Height);
    BitmapData d; var px = Read(b, out d);
    int bgMax = Math.Max(br, Math.Max(bg, bb));
    for (int i = 0; i < px.Length; i += 4) {
      int c = Math.Max(px[i], Math.Max(px[i + 1], px[i + 2]));
      double a = Math.Min(1.0, Math.Max(0.0, (c - bgMax - 6) / (215.0 - bgMax)));
      if (a <= 0) { px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0; continue; }
      px[i]     = (byte)Math.Min(255, Math.Max(0, bb + (px[i] - bb) / a));
      px[i + 1] = (byte)Math.Min(255, Math.Max(0, bg + (px[i + 1] - bg) / a));
      px[i + 2] = (byte)Math.Min(255, Math.Max(0, br + (px[i + 2] - br) / a));
      px[i + 3] = (byte)Math.Round(a * 255);
    }
    Marshal.Copy(px, 0, d.Scan0, px.Length); b.UnlockBits(d); return b;
  }
}
"@

$root = Join-Path $PSScriptRoot ".."
$brand = Join-Path $root "design\brand"
$icons = Join-Path $root "public\icons"
New-Item -ItemType Directory -Force $icons, (Join-Path $root "public\brand") | Out-Null
$night = [System.Drawing.Color]::FromArgb(255, 11, 10, 16)

function Save-Scaled($img, [System.Drawing.Rectangle]$crop, [int]$size, [string]$path) {
  $out = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($out)
  $g.InterpolationMode = "HighQualityBicubic"; $g.PixelOffsetMode = "HighQuality"; $g.SmoothingMode = "AntiAlias"
  $g.Clear($night)
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $size, $size), $crop, "Pixel")
  $out.Save($path, [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $out.Dispose()
}
function Square-Around([System.Drawing.Rectangle]$box, [double]$fill, [int]$limit) {
  $side = [int][Math]::Min($limit, [Math]::Max($box.Width, $box.Height) / $fill)
  $cx = $box.X + $box.Width / 2; $cy = $box.Y + $box.Height / 2
  New-Object System.Drawing.Rectangle ([int]($cx - $side / 2)), ([int]($cy - $side / 2)), $side, $side
}

# ---- Icons from the lantern ----
$lantern = [System.Drawing.Image]::FromFile((Join-Path $brand "lantern-icon.png"))
$full = New-Object System.Drawing.Rectangle 0, 0, $lantern.Width, $lantern.Height
$mark = [Brand]::Bounds($lantern)
Save-Scaled $lantern $full 512 (Join-Path $icons "maskable-512.png")             # keeps the generous safe zone
Save-Scaled $lantern (Square-Around $mark 0.72 1024) 512 (Join-Path $icons "icon-512.png")
Save-Scaled $lantern (Square-Around $mark 0.72 1024) 192 (Join-Path $icons "icon-192.png")
Save-Scaled $lantern (Square-Around $mark 0.70 1024) 180 (Join-Path $icons "apple-touch-icon.png")
Save-Scaled $lantern (Square-Around $mark 0.90 1024) 48 (Join-Path $icons "favicon-48.png")
Save-Scaled $lantern (Square-Around $mark 0.92 1024) 32 (Join-Path $icons "favicon-32.png")
$lantern.Dispose()

# ---- Transparent wordmark (the master is WebP, decoded through Windows imaging) ----
$stream = [System.IO.File]::OpenRead((Join-Path $brand "wordmark.webp"))
$decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($stream, "None", "OnLoad")
$png = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
$png.Frames.Add($decoder.Frames[0]); $mem = New-Object System.IO.MemoryStream; $png.Save($mem); $stream.Close()
$word = New-Object System.Drawing.Bitmap $mem
$corner = $word.GetPixel(4, 4)
$box = [Brand]::Bounds($word)
$pad = [int]($box.Height * 0.04)
$box = [System.Drawing.Rectangle]::FromLTRB([Math]::Max(0, $box.Left - $pad), [Math]::Max(0, $box.Top - $pad), [Math]::Min($word.Width, $box.Right + $pad), [Math]::Min($word.Height, $box.Bottom + $pad))
$cropped = $word.Clone($box, $word.PixelFormat)
$cut = [Brand]::Knockout($cropped, $corner.R, $corner.G, $corner.B)
$height = 168; $width = [int]($cut.Width * $height / $cut.Height)
$wm = New-Object System.Drawing.Bitmap $width, $height
$g = [System.Drawing.Graphics]::FromImage($wm); $g.InterpolationMode = "HighQualityBicubic"; $g.PixelOffsetMode = "HighQuality"
$g.DrawImage($cut, 0, 0, $width, $height); $g.Dispose()
$wm.Save((Join-Path $root "public\brand\wordmark.png"), [System.Drawing.Imaging.ImageFormat]::Png)
Write-Output "wordmark $width x $height (aspect $([Math]::Round($width / $height, 3)))"

# ---- Link-preview card ----
$og = New-Object System.Drawing.Bitmap 1200, 630
$g = [System.Drawing.Graphics]::FromImage($og)
$g.InterpolationMode = "HighQualityBicubic"; $g.SmoothingMode = "AntiAlias"; $g.TextRenderingHint = "AntiAliasGridFit"
$bgImg = [System.Drawing.Image]::FromFile((Join-Path $brand "og-background.png"))
$scale = [Math]::Max(1200 / $bgImg.Width, 630 / $bgImg.Height)
$g.DrawImage($bgImg, [int]((1200 - $bgImg.Width * $scale) / 2), [int]((630 - $bgImg.Height * $scale) / 2), [int]($bgImg.Width * $scale), [int]($bgImg.Height * $scale))
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(240, 11, 10, 16))), 0, 0, 1200, 630)
$w = 820; $h = [int]($w * $cut.Height / $cut.Width)
$g.DrawImage($cut, [int]((1200 - $w) / 2), [int](300 - $h / 2 - 20), $w, $h)
$font = New-Object System.Drawing.Font "Segoe UI Semibold", 22, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = "Center"
$dot = "  " + [char]0x00B7 + "  "  # kept as a char code: Windows PowerShell reads this file as ANSI
$g.DrawString("SUNDAY SUSPENSE$($dot)GOPPO MIR-ER THEK$($dot)BENGALI STORY RADIO", $font, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 231, 167, 76))), (New-Object System.Drawing.RectangleF 0, ([float](300 + $h / 2 + 18)), 1200, 40), $fmt)
$og.Save((Join-Path $root "public\og-image.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $og.Dispose(); $bgImg.Dispose()
Write-Output "done"
