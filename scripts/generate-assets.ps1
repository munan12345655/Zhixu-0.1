$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$assetsDirectory = Join-Path (Split-Path $PSScriptRoot -Parent) "assets"
[System.IO.Directory]::CreateDirectory($assetsDirectory) | Out-Null

function Color([string] $hex) {
    return [System.Drawing.ColorTranslator]::FromHtml($hex)
}

function New-RoundedPath([single] $x, [single] $y, [single] $w, [single] $h, [single] $r) {
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = $r * 2
    $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
    $path.AddArc(($x + $w - $diameter), $y, $diameter, $diameter, 270, 90)
    $path.AddArc(($x + $w - $diameter), ($y + $h - $diameter), $diameter, $diameter, 0, 90)
    $path.AddArc($x, ($y + $h - $diameter), $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

function RoundRect($g, [single] $x, [single] $y, [single] $w, [single] $h, [single] $r, [string] $fill, [string] $stroke = "", [single] $width = 2) {
    $path = New-RoundedPath $x $y $w $h $r
    $brush = [System.Drawing.SolidBrush]::new((Color $fill))
    $g.FillPath($brush, $path)
    $brush.Dispose()
    if ($stroke) {
        $pen = [System.Drawing.Pen]::new((Color $stroke), $width)
        $g.DrawPath($pen, $path)
        $pen.Dispose()
    }
    $path.Dispose()
}

function Line($g, [single] $x1, [single] $y1, [single] $x2, [single] $y2, [string] $color, [single] $width = 3) {
    $pen = [System.Drawing.Pen]::new((Color $color), $width)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($pen, $x1, $y1, $x2, $y2)
    $pen.Dispose()
}

function Oval($g, [single] $x, [single] $y, [single] $w, [single] $h, [string] $fill, [string] $stroke = "", [single] $width = 2) {
    $brush = [System.Drawing.SolidBrush]::new((Color $fill))
    $g.FillEllipse($brush, $x, $y, $w, $h)
    $brush.Dispose()
    if ($stroke) {
        $pen = [System.Drawing.Pen]::new((Color $stroke), $width)
        $g.DrawEllipse($pen, $x, $y, $w, $h)
        $pen.Dispose()
    }
}

function Polygon($g, [single[]] $coordinates, [string] $fill, [string] $stroke = "", [single] $width = 2) {
    $points = [System.Drawing.PointF[]]::new($coordinates.Length / 2)
    for ($i = 0; $i -lt $points.Length; $i++) {
        $points[$i] = [System.Drawing.PointF]::new($coordinates[$i * 2], $coordinates[$i * 2 + 1])
    }
    $brush = [System.Drawing.SolidBrush]::new((Color $fill))
    $g.FillPolygon($brush, $points)
    $brush.Dispose()
    if ($stroke) {
        $pen = [System.Drawing.Pen]::new((Color $stroke), $width)
        $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
        $g.DrawPolygon($pen, $points)
        $pen.Dispose()
    }
}

function Arc($g, [single] $x, [single] $y, [single] $w, [single] $h, [single] $start, [single] $sweep, [string] $color, [single] $width = 4) {
    $pen = [System.Drawing.Pen]::new((Color $color), $width)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawArc($pen, $x, $y, $w, $h, $start, $sweep)
    $pen.Dispose()
}

function New-Canvas {
    $bitmap = [System.Drawing.Bitmap]::new(1200, 750, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.Clear([System.Drawing.Color]::Transparent)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $graphics.ScaleTransform(1.5, 1.5)
    return @{ Bitmap = $bitmap; Graphics = $graphics }
}

function Save-Canvas($canvas, [string] $name) {
    $canvas.Graphics.Dispose()
    $path = Join-Path $assetsDirectory $name
    $canvas.Bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $canvas.Bitmap.Dispose()
    Write-Output $path
}

function Monitor($g, [single] $x, [single] $y, [single] $scale) {
    $state = $g.Save()
    $g.TranslateTransform($x, $y)
    $g.ScaleTransform($scale, $scale)
    Oval $g -8 153 188 15 "#DEE9ED"
    RoundRect $g 72 116 25 35 3 "#9EB9C7"
    RoundRect $g 42 148 84 9 4 "#ADC8D5"
    RoundRect $g 5 7 169 120 10 "#B8D6E6" "#49758A" 2
    RoundRect $g 0 0 169 120 10 "#F3FAFD" "#49758A" 2
    RoundRect $g 10 11 149 91 5 "#D7EEFA"
    Line $g 14 103 154 103 "#BDD8E6" 2
    Oval $g 80 109 6 6 "#7396A8"
    RoundRect $g 22 22 43 58 5 "#FFFFFF"
    RoundRect $g 76 22 68 13 4 "#80B9D7"
    Line $g 78 48 136 48 "#A3CBE1" 5
    Line $g 78 61 121 61 "#A3CBE1" 5
    Line $g 78 74 132 74 "#A3CBE1" 5
    RoundRect $g 32 34 23 24 4 "#9CCDDD"
    Line $g 43 41 43 50 "#FFFFFF" 3
    Line $g 39 46 47 46 "#FFFFFF" 3
    $g.Restore($state)
}

$network = New-Canvas
$g = $network.Graphics
Oval $g 298 385 216 21 "#DCE8EE"
Line $g 237 249 237 190 "#91BBD1" 5
Line $g 237 190 336 190 "#91BBD1" 5
Line $g 560 244 560 188 "#91BBD1" 5
Line $g 465 188 560 188 "#91BBD1" 5
Oval $g 230 183 14 14 "#F5FBFF" "#8FB9CE" 3
Oval $g 553 181 14 14 "#F5FBFF" "#8FB9CE" 3
Polygon $g @(332, 125, 374, 99, 498, 99, 458, 125) "#D0E8F5" "#4A7993" 2
Polygon $g @(458, 125, 498, 99, 498, 344, 458, 373) "#8AB7D2" "#4A7993" 2
RoundRect $g 332 124 127 250 9 "#B7D7EB" "#4A7993" 2
RoundRect $g 343 139 105 59 6 "#EDF8FF" "#6F9DB7" 1.5
RoundRect $g 343 210 105 59 6 "#EDF8FF" "#6F9DB7" 1.5
RoundRect $g 343 281 105 59 6 "#EDF8FF" "#6F9DB7" 1.5
foreach ($y in @(154, 225, 296)) {
    Line $g 356 $y 404 $y "#B5D2E3" 4
    Line $g 356 ($y + 12) 390 ($y + 12) "#B5D2E3" 4
    Oval $g 428 ($y + 11) 7 7 "#5FAE91"
}
Line $g 357 357 433 357 "#749EB6" 4
Monitor $g 94 235 1
Monitor $g 535 223 1
Save-Canvas $network "network.png"

$iot = New-Canvas
$g = $iot.Graphics
Oval $g 272 394 264 21 "#E2EAE3"
Line $g 244 261 313 261 "#B0C8B8" 5
Line $g 491 256 574 256 "#B0C8B8" 5
Line $g 402 128 402 87 "#B0C8B8" 5
foreach ($position in @(329, 361, 393, 425, 457)) {
    RoundRect $g $position 131 14 33 4 "#D4B98B" "#B89E75" 1.5
    RoundRect $g $position 349 14 33 4 "#D4B98B" "#B89E75" 1.5
}
foreach ($position in @(181, 213, 245, 277, 309)) {
    RoundRect $g 281 $position 33 14 4 "#D4B98B" "#B89E75" 1.5
    RoundRect $g 487 $position 33 14 4 "#D4B98B" "#B89E75" 1.5
}
RoundRect $g 310 167 188 188 22 "#6E9C84" "#537A65" 2
RoundRect $g 302 156 188 188 22 "#A3C3AA" "#537A65" 2
RoundRect $g 329 183 134 134 14 "#DCEBDA" "#6F9978" 2
RoundRect $g 351 205 90 90 9 "#F1F6E9" "#8BA98A" 2
Line $g 371 226 421 226 "#9DB79A" 4
Line $g 371 241 411 241 "#9DB79A" 4
Line $g 371 256 421 256 "#9DB79A" 4
Oval $g 380 271 8 8 "#80A784"
Oval $g 394 271 8 8 "#80A784"
Oval $g 408 271 8 8 "#80A784"
Oval $g 324 321 6 6 "#628D6D"
RoundRect $g 131 202 105 132 20 "#E7CBA8" "#B9956D" 2
RoundRect $g 125 194 105 132 20 "#FAEBD8" "#B9956D" 2
RoundRect $g 143 212 69 68 10 "#FFF9F0" "#D9BF9E" 1.5
Line $g 178 224 178 251 "#B58B62" 7
Oval $g 167 246 22 22 "#D7AD79"
Oval $g 173 252 10 10 "#FFF9F0"
RoundRect $g 164 299 28 5 2.5 "#C8A984"
Arc $g 131 124 93 93 219 102 "#CDA676" 4
Arc $g 149 142 57 57 219 102 "#CDA676" 4
Oval $g 173 175 8 8 "#CDA676"
RoundRect $g 575 219 93 118 16 "#AAC2B1" "#73987F" 2
RoundRect $g 568 211 93 118 16 "#EDF4E8" "#73987F" 2
Oval $g 590 230 49 49 "#D4E3D1" "#9CB89A" 1.5
Oval $g 604 244 21 21 "#86A98A"
RoundRect $g 595 294 38 5 2.5 "#ADC3AC"
Arc $g 572 138 84 84 220 100 "#8BAF91" 4
Arc $g 589 155 50 50 220 100 "#8BAF91" 4
Oval $g 611 181 7 7 "#8BAF91"
RoundRect $g 374 58 56 35 8 "#EFF4E9" "#9DB89C" 2
Oval $g 387 69 8 8 "#9FB39B"
Oval $g 405 69 8 8 "#9FB39B"
Save-Canvas $iot "iot.png"

$empty = New-Canvas
$g = $empty.Graphics
Oval $g 246 385 307 20 "#E7ECE8"
Polygon $g @(278, 149, 316, 125, 506, 125, 472, 149) "#E6ECE4" "#AAB8AD" 2
Polygon $g @(472, 149, 506, 125, 506, 353, 472, 378) "#CFD9CD" "#AAB8AD" 2
RoundRect $g 278 148 195 231 10 "#A9BCA9" "#829C86" 2
RoundRect $g 289 137 184 229 8 "#F4F6EE" "#AAB8AD" 2
Line $g 311 150 311 351 "#DAE1D6" 2
foreach ($y in @(171, 209, 247, 285, 323)) {
    RoundRect $g 272 ($y - 7) 29 11 5 "#D8E0D5" "#97A791" 1.5
}
RoundRect $g 332 176 113 66 5 "#E7EDE1"
Polygon $g @(348, 219, 369, 196, 388, 213, 400, 202, 428, 227, 348, 227) "#BDCEB6"
Oval $g 415 186 12 12 "#D4DECD"
Line $g 334 264 437 264 "#C7D2C0" 5
Line $g 334 282 421 282 "#D1DACC" 5
Line $g 334 300 431 300 "#D1DACC" 5
Polygon $g @(435, 137, 454, 137, 454, 186, 445, 179, 435, 186) "#90AB90"
$state = $g.Save()
$g.TranslateTransform(535, 278)
$g.RotateTransform(19)
RoundRect $g -8 -81 16 151 4 "#D5C5A4" "#B5A789" 1.5
RoundRect $g -8 -81 16 20 4 "#ACBCAA" "#879E86" 1.5
Line $g -2 -57 -2 57 "#F2E8D4" 3
Polygon $g @(-8, 70, 8, 70, 0, 92) "#E9DDC5" "#B5A789" 1.5
Polygon $g @(-3, 84, 3, 84, 0, 92) "#7F8B7D"
$g.Restore($state)
Save-Canvas $empty "empty.png"
