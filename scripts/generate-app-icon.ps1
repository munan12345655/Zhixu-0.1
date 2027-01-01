param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\assets')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outputPath = [IO.Path]::GetFullPath($OutputDirectory)
[IO.Directory]::CreateDirectory($outputPath) | Out-Null

function New-TilePath {
    $path = [Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddArc(64, 64, 368, 368, 180, 90)
    $path.AddArc(816, 64, 144, 144, 270, 90)
    $path.AddArc(592, 592, 368, 368, 0, 90)
    $path.AddArc(64, 816, 144, 144, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-PagePath([bool]$TopPage, [single]$Offset = 0) {
    $path = [Drawing.Drawing2D.GraphicsPath]::new()
    if ($TopPage) {
        $path.AddLines([Drawing.PointF[]]@(
            [Drawing.PointF]::new(512, 240),
            [Drawing.PointF]::new(800, 395),
            [Drawing.PointF]::new(512, 550),
            [Drawing.PointF]::new(224, 395)
        ))
        $path.CloseFigure()
    } else {
        $path.AddLines([Drawing.PointF[]]@(
            [Drawing.PointF]::new(224, (530 + $Offset)),
            [Drawing.PointF]::new(512, (685 + $Offset)),
            [Drawing.PointF]::new(800, (530 + $Offset))
        ))
    }
    return $path
}

function New-AppBitmap([int]$Size) {
    $sampleSize = if ($Size -lt 256) { $Size * 8 } elseif ($Size -eq 256) { 1024 } else { $Size * 2 }
    $sample = [Drawing.Bitmap]::new($sampleSize, $sampleSize, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($sample)
    try {
        $graphics.Clear([Drawing.Color]::Transparent)
        $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $graphics.CompositingQuality = [Drawing.Drawing2D.CompositingQuality]::HighQuality
        $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $graphics.ScaleTransform(($sampleSize / 1024.0), ($sampleSize / 1024.0))

        $tile = New-TilePath
        $green = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2d7659'))
        try { $graphics.FillPath($green, $tile) } finally {
            $green.Dispose()
            $tile.Dispose()
        }

        # Optical sizing keeps the white strokes legible in the taskbar.
        $stroke = if ($Size -le 16) { 64 } elseif ($Size -le 24) { 56 } elseif ($Size -le 32) { 50 } else { 46 }
        $pen = [Drawing.Pen]::new([Drawing.Color]::White, $stroke)
        $pen.StartCap = [Drawing.Drawing2D.LineCap]::Round
        $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
        $pen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
        try {
            foreach ($page in @((New-PagePath $true), (New-PagePath $false), (New-PagePath $false 135))) {
                try { $graphics.DrawPath($pen, $page) } finally { $page.Dispose() }
            }
        } finally { $pen.Dispose() }
    } finally { $graphics.Dispose() }

    $bitmap = [Drawing.Bitmap]::new($Size, $Size, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $downsample = [Drawing.Graphics]::FromImage($bitmap)
    $attributes = [Drawing.Imaging.ImageAttributes]::new()
    try {
        $downsample.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceCopy
        $downsample.CompositingQuality = [Drawing.Drawing2D.CompositingQuality]::HighQuality
        $downsample.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $downsample.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $attributes.SetWrapMode([Drawing.Drawing2D.WrapMode]::TileFlipXY)
        $target = [Drawing.Rectangle]::new(0, 0, $Size, $Size)
        $downsample.DrawImage($sample, $target, 0, 0, $sampleSize, $sampleSize, [Drawing.GraphicsUnit]::Pixel, $attributes)
    } catch {
        $bitmap.Dispose()
        throw
    } finally {
        $attributes.Dispose()
        $downsample.Dispose()
        $sample.Dispose()
    }
    return $bitmap
}

function Get-PngBytes([Drawing.Bitmap]$Bitmap) {
    $stream = [IO.MemoryStream]::new()
    try {
        $Bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
        return ,$stream.ToArray()
    } finally { $stream.Dispose() }
}

$pngPath = Join-Path $outputPath 'app-icon.png'
$fullSize = New-AppBitmap 1024
try { $fullSize.Save($pngPath, [Drawing.Imaging.ImageFormat]::Png) } finally { $fullSize.Dispose() }

$frames = foreach ($size in @(16, 24, 32, 48, 64, 128, 256)) {
    $bitmap = New-AppBitmap $size
    try {
        [pscustomobject]@{ Size = $size; Bytes = (Get-PngBytes $bitmap) }
    } finally { $bitmap.Dispose() }
}

$icoPath = Join-Path $outputPath 'app.ico'
$file = [IO.File]::Create($icoPath)
$writer = [IO.BinaryWriter]::new($file)
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$frames.Count)
    [uint32]$offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $dimension = if ($frame.Size -eq 256) { 0 } else { $frame.Size }
        $writer.Write([byte]$dimension)
        $writer.Write([byte]$dimension)
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Bytes.Length)
        $writer.Write($offset)
        $offset += [uint32]$frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Bytes) }
} finally {
    $writer.Dispose()
    $file.Dispose()
}

Write-Output "PNG: $pngPath (1024 x 1024, RGBA)"
Write-Output "ICO: $icoPath (16, 24, 32, 48, 64, 128, 256 px; PNG frames)"
