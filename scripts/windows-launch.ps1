param(
  [int]$Port = 8787,
  [switch]$NoBrowser,
  [switch]$Reinstall
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Root

try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
  # Keep going on older consoles.
}

function Write-Step([string]$Message) {
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Ok([string]$Message) {
  Write-Host "    $Message" -ForegroundColor Green
}

function Fail([string]$Message) {
  Write-Host ""
  Write-Host "启动失败：$Message" -ForegroundColor Red
  Write-Host "可以把上面的提示截图发回给分享者。"
  exit 1
}

$NodeVersionWanted = "24.22.3"
$MinNodeVersion = [version]"22.12.0"

function Get-NodeVersion([string]$Exe) {
  try {
    $raw = & $Exe -p "process.versions.node" 2>$null
    if ($LASTEXITCODE -eq 0 -and $raw) {
      $line = ($raw | Select-Object -First 1).ToString().Trim()
      if ($line) { return [version]$line }
    }
  } catch {
    return $null
  }
  return $null
}

function Get-NpmCli([string]$NodeDir) {
  $candidate = Join-Path $NodeDir "node_modules\npm\bin\npm-cli.js"
  if (Test-Path -LiteralPath $candidate) { return $candidate }
  return $null
}

Write-Host ""
Write-Host "ViralForge · 爆款复刻工坊" -ForegroundColor White
Write-Host "本地一键启动（仅运行在你自己电脑上）" -ForegroundColor DarkGray

# 1) Find a suitable Node.js: an existing 22.12+ install, or a private portable copy.
$nodeExe = $null
$nodeDir = $null
$systemNode = Get-Command node.exe -ErrorAction SilentlyContinue
if ($systemNode) {
  $systemVersion = Get-NodeVersion $systemNode.Source
  if ($systemVersion -and $systemVersion -ge $MinNodeVersion) {
    $systemDir = Split-Path -Parent $systemNode.Source
    if (Get-NpmCli $systemDir) {
      $nodeExe = $systemNode.Source
      $nodeDir = $systemDir
      Write-Ok "使用已安装的 Node.js $systemVersion"
    }
  }
}

if (-not $nodeExe) {
  $runtimeRoot = Join-Path $Root ".runtime"
  $folderName = "node-v$NodeVersionWanted-win-x64"
  $portableDir = Join-Path $runtimeRoot $folderName
  $portableNode = Join-Path $portableDir "node.exe"

  if (-not (Test-Path -LiteralPath $portableNode)) {
    Write-Step "未检测到 Node.js 22.12+，正在下载便携版 Node.js $NodeVersionWanted（约 36MB，只需下载一次）"
    New-Item -ItemType Directory -Force -Path $runtimeRoot | Out-Null
    $zip = Join-Path $runtimeRoot "$folderName.zip"
    $url = "https://nodejs.org/dist/v$NodeVersionWanted/$folderName.zip"
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }

    $downloaded = $false
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
      & $curl.Source -L --fail --retry 3 --connect-timeout 20 --max-time 600 -o $zip $url
      if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $zip)) { $downloaded = $true }
    }
    if (-not $downloaded) {
      try {
        $ProgressPreference = "SilentlyContinue"
        Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing -TimeoutSec 600
        if (Test-Path -LiteralPath $zip) { $downloaded = $true }
      } catch {
        $downloaded = $false
      }
    }
    if (-not $downloaded) {
      Fail "下载 Node.js 失败。请检查网络后重新双击 start-viralforge.bat；也可以手动安装 Node.js 22.12+ 再试。"
    }
    Write-Host "    下载完成，正在解压..."
    Expand-Archive -LiteralPath $zip -DestinationPath $runtimeRoot -Force
    Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
  }

  $nodeExe = $portableNode
  $nodeDir = $portableDir
  if (-not (Test-Path -LiteralPath $nodeExe) -or -not (Get-NpmCli $nodeDir)) {
    Fail "便携版 Node.js 解压不完整。请删除 .runtime 文件夹后重新双击 start-viralforge.bat。"
  }
  Write-Ok "使用便携版 Node.js $NodeVersionWanted（保存在 .runtime 文件夹）"
}

$npmCli = Get-NpmCli $nodeDir
if (-not $npmCli) {
  Fail "找不到 npm。请安装官方 Node.js 22.12+（含 npm）后重试。"
}
$env:PATH = "$nodeDir;$env:PATH"

# 2) Install dependencies on first run (or when the friend asks to reinstall).
$needInstall = $Reinstall -or -not (Test-Path -LiteralPath (Join-Path $Root "node_modules\tsx\package.json")) -or -not (Test-Path -LiteralPath (Join-Path $Root "node_modules\vite\package.json"))
if ($needInstall) {
  Write-Step "首次运行：正在安装项目依赖（可能需要几分钟，请保持联网并耐心等待）"
  Write-Host "    如果网络较慢，这一步会比较久；安装完成后以后启动就很快。"
  if (-not $env:FFMPEG_BINARIES_URL) {
    # ffmpeg-static downloads a ~30MB binary in a postinstall script. The
    # default GitHub release URL is often slow/unreachable; npmmirror is a
    # maintained mirror and can be overridden by setting FFMPEG_BINARIES_URL.
    $env:FFMPEG_BINARIES_URL = "https://registry.npmmirror.com/-/binary/ffmpeg-static"
    Write-Host "    ffmpeg 下载使用镜像 registry.npmmirror.com（可用 FFMPEG_BINARIES_URL 覆盖）"
  }
  & $nodeExe $npmCli install --no-audit --no-fund --no-package-lock
  if ($LASTEXITCODE -ne 0) {
    Fail "依赖安装失败。请检查网络后重新双击；如果还是失败，可尝试换一个网络环境或让分享者帮忙。"
  }
  Write-Ok "依赖安装完成"
}

# 3) Build the web UI when missing or when sources are newer than the build.
$distIndex = Join-Path $Root "app\dist\index.html"
$needBuild = -not (Test-Path -LiteralPath $distIndex)
if (-not $needBuild) {
  $newestSource = Get-ChildItem -LiteralPath (Join-Path $Root "app\src") -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($newestSource -and $newestSource.LastWriteTime -gt (Get-Item -LiteralPath $distIndex).LastWriteTime) {
    $needBuild = $true
  }
}
if ($needBuild) {
  Write-Step "正在构建前端界面..."
  & $nodeExe $npmCli run build
  if ($LASTEXITCODE -ne 0) {
    Fail "前端构建失败。请把上方的错误信息截图发回给分享者。"
  }
  Write-Ok "前端构建完成"
}

# 4) Reuse an already running ViralForge on the same port if there is one.
$url = "http://127.0.0.1:$Port"
try {
  $existing = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 2
  if ($existing -and $existing.ok) {
    Write-Step "ViralForge 已经在运行：$url"
    if (-not $NoBrowser) { Start-Process $url }
    exit 0
  }
} catch {
  # Not running yet; that's the normal path.
}

# 5) Start the local server and open the browser.
if (-not $NoBrowser) {
  $browserCommand = "Start-Sleep -Milliseconds 2500; Start-Process '$url'"
  Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-WindowStyle", "Hidden", "-Command", $browserCommand -WindowStyle Hidden
}

$env:PORT = "$Port"
Write-Step "正在启动 ViralForge..."
Write-Host ""
Write-Host "  打开地址：$url" -ForegroundColor Yellow
Write-Host "  保持这个黑色窗口开着；关闭窗口或按 Ctrl+C 会停止服务。" -ForegroundColor Yellow
Write-Host "  第一次启动如果浏览器没有自动打开，请稍等几秒后手动打开上面的地址。" -ForegroundColor DarkGray
Write-Host ""

& $nodeExe --import tsx server/index.ts
if ($LASTEXITCODE -ne 0) {
  Fail "服务意外退出（退出码 $LASTEXITCODE）。如果 8787 端口被其他软件占用，请关闭占用程序后重试。"
}
