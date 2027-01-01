# skillhub-search —— 安装脚本（Windows / PowerShell 5.1+）
#
# 作用：把扩展文件复制到 WorkBuddy / WorkBuddyAI 的 bundled 扩展扫描目录：
#   %LOCALAPPDATA%\Programs\WorkBuddy\versions\<ver>\resources\app.asar.unpacked\resources\extensions\skillhub-search
#   %LOCALAPPDATA%\Programs\WorkBuddyAI\versions\<ver>\resources\app.asar.unpacked\resources\extensions\skillhub-search
# 不修改宿主核心文件，只新增一个扩展目录。
#
# 说明：
#   - 宿主扩展扫描只接受 bundled 目录里的 builtin 扩展，装在用户目录会被拒绝（unsigned builtin）。
#   - WorkBuddy / WorkBuddyAI 升级后会新增 versions\<新版本> 目录 → 重跑本脚本即可恢复：
#       powershell -ExecutionPolicy Bypass -File install.ps1
#   - 卸载：
#       powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
#   - 重启生效：完全退出对应客户端（托盘右键 → 退出）再重新打开。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File install.ps1
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall

param(
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$extId = 'skillhub-search'
$src = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'extension'

function Write-Line($text, $color) {
    if ($color) { Write-Host $text -ForegroundColor $color } else { Write-Host $text }
}

# ---- 收集所有 bundled 扩展根目录 ----
$roots = New-Object System.Collections.Generic.List[string]

foreach ($app in @('WorkBuddy', 'WorkBuddyAI')) {
    $versionRoot = Join-Path $env:LOCALAPPDATA "Programs\$app\versions"
    if (Test-Path $versionRoot) {
        Get-ChildItem $versionRoot -Directory | ForEach-Object {
            $p = Join-Path $_.FullName 'resources\app.asar.unpacked\resources\extensions'
            if (Test-Path $p) { $roots.Add($p) }
        }
    }
    $fallback = Join-Path $env:LOCALAPPDATA "Programs\$app\resources\app.asar.unpacked\resources\extensions"
    if (Test-Path $fallback) { $roots.Add($fallback) }
}

$roots = $roots | Select-Object -Unique
if (-not $roots -or $roots.Count -eq 0) {
    Write-Line "未找到 WorkBuddy bundled 扩展目录（是否已安装 WorkBuddy？）" 'Red'
    exit 1
}

$files = @(
    'extension.json',
    'distribution.json',
    'assets\icon.svg',
    'ui\assets\remoteEntry.js',
    'ui\assets\Main.js'
)

foreach ($root in $roots) {
    $dest = Join-Path $root $extId
    if ($Uninstall) {
        if (Test-Path $dest) {
            Remove-Item $dest -Recurse -Force
            Write-Line "[已卸载] $dest" 'Yellow'
        } else {
            Write-Line "[跳过] 未安装：$dest"
        }
        continue
    }
    New-Item -ItemType Directory -Force -Path (Join-Path $dest 'assets') | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $dest 'ui\assets') | Out-Null
    foreach ($f in $files) {
        $from = Join-Path $src $f
        if (-not (Test-Path $from)) { Write-Line "缺少源文件：$from" 'Red'; exit 1 }
        Copy-Item -Path $from -Destination (Join-Path $dest $f) -Force
    }
    Write-Line "[已安装] $dest" 'Green'
}

if ($Uninstall) {
    Write-Line ''
    Write-Line '卸载完成。完全退出并重启 WorkBuddy 后，侧边栏入口消失。' 'Yellow'
    exit 0
}

Write-Line ''
Write-Line '安装完成，接下来：' 'Green'
Write-Line '  1. 完全退出 WorkBuddy（托盘右键 → 退出），重新打开' 'Yellow'
Write-Line '  2. 左侧栏出现「SkillHub」入口，点击即可检索' 'Yellow'
Write-Line '  3. 检索需要本机服务在运行：双击 E:\workbuddy\skillhub-search\start-skillhub.bat' 'Yellow'
Write-Line ''
Write-Line '提示：WorkBuddy 升级后重跑本脚本即可恢复扩展。' 'Yellow'
