param(
    [switch]$CreateShortcut
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = '1.0.4402.50'
$cache = Join-Path $root "build\dependencies\webview2-$version"
$package = Join-Path $root "build\dependencies\microsoft.web.webview2.$version.nupkg"
$build = Join-Path $root ('build\desktop-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $build 'payload'
$web = Join-Path $stage 'web'
$dist = Join-Path $root 'dist'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The .NET Framework C# compiler is unavailable.' }
foreach ($directory in @($cache, $stage, $web, $dist)) { [IO.Directory]::CreateDirectory($directory) | Out-Null }

if (-not (Test-Path -LiteralPath (Join-Path $cache 'lib\net462\Microsoft.Web.WebView2.Core.dll'))) {
    if (-not (Test-Path -LiteralPath $package)) {
        $uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
        Invoke-WebRequest -Uri $uri -OutFile $package -TimeoutSec 120
    }
    [IO.Compression.ZipFile]::ExtractToDirectory($package, $cache)
}

$icon = Join-Path $root 'assets\app.ico'
if (-not (Test-Path -LiteralPath $icon)) { & (Join-Path $PSScriptRoot 'generate-app-icon.ps1') }
$webFiles = @(
    'index.html', 'practice.html', 'styles.css', 'study.css', 'app.js',
    'study-store.js', 'study.js',
    'data-backup.js', 'data-backup.css'
)
foreach ($file in $webFiles) { Copy-Item -LiteralPath (Join-Path $root $file) -Destination (Join-Path $web $file) }
Copy-Item -LiteralPath (Join-Path $root 'assets') -Destination (Join-Path $web 'assets') -Recurse

$core = Join-Path $cache 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $cache 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
Copy-Item -LiteralPath $core,$forms -Destination $stage
Copy-Item -LiteralPath (Join-Path $cache 'runtimes\win-x64\native\WebView2Loader.dll') -Destination $stage
foreach ($license in @('LICENSE.txt', 'NOTICE.txt', 'ThirdPartyNotices.txt')) {
    $source = Join-Path $cache $license
    if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination (Join-Path $stage $license) }
}

$hostDll = Join-Path $stage 'Zhixu.Host.dll'
& $compiler /nologo /target:library /platform:x64 /optimize+ `
    "/out:$hostDll" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
    "/reference:$core" "/reference:$forms" (Join-Path $root 'desktop\DesktopHost.cs')
if ($LASTEXITCODE -ne 0) { throw 'Desktop host compilation failed.' }

$payload = Join-Path $build 'payload.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $payload, [IO.Compression.CompressionLevel]::Optimal, $false)
$exe = Join-Path $root '知序复习.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ `
    "/out:$exe" "/win32icon:$icon" "/win32manifest:$(Join-Path $root 'desktop\app.manifest')" `
    /reference:System.Windows.Forms.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll `
    "/resource:$payload,Zhixu.Payload.zip" (Join-Path $root 'desktop\Bootstrap.cs')
if ($LASTEXITCODE -ne 0) { throw 'Desktop launcher compilation failed.' }

$release = Join-Path $build 'release\知序复习'
[IO.Directory]::CreateDirectory($release) | Out-Null
Copy-Item -LiteralPath $exe -Destination $release
Copy-Item -LiteralPath (Join-Path $root 'desktop\使用说明.txt') -Destination $release
Copy-Item -LiteralPath (Join-Path $root 'assets\lucide.LICENSE') -Destination (Join-Path $release 'Lucide-LICENSE.txt')
foreach ($license in @('LICENSE.txt', 'NOTICE.txt', 'ThirdPartyNotices.txt')) {
    $source = Join-Path $stage $license
    if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination (Join-Path $release "WebView2-$license") }
}
$zip = Join-Path $dist '知序复习-Windows便携版.zip'
if (Test-Path -LiteralPath $zip) {
    $previous = Join-Path $dist ('知序复习-Windows便携版-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.zip')
    Move-Item -LiteralPath $zip -Destination $previous
}
[IO.Compression.ZipFile]::CreateFromDirectory((Split-Path $release -Parent), $zip, [IO.Compression.CompressionLevel]::Optimal, $false)

if ($CreateShortcut) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $shortcut = Join-Path $desktop '知序复习.lnk'
    $shell = New-Object -ComObject WScript.Shell
    if (Test-Path -LiteralPath $shortcut) {
        $existing = $shell.CreateShortcut($shortcut)
        if ($existing.TargetPath -ne $exe) { throw 'A different desktop shortcut already uses this name; it was not overwritten.' }
    }
    $link = $shell.CreateShortcut($shortcut)
    $link.TargetPath = $exe
    $link.WorkingDirectory = $root
    $link.IconLocation = "$exe,0"
    $link.Description = '知序个人复习空间'
    $link.Save()
    Write-Output "Shortcut: $shortcut"
}

Write-Output "Executable: $exe"
Write-Output "Portable package: $zip"
Write-Output "Build directory: $build"
