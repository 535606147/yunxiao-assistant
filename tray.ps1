$ErrorActionPreference = "SilentlyContinue"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runtimeDir = Join-Path $root "runtime\private"
if (!(Test-Path -LiteralPath $runtimeDir)) {
  New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
}

$hashBytes = [System.Security.Cryptography.MD5]::Create().ComputeHash(
  [System.Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant())
)
$rootHash = -join ($hashBytes | ForEach-Object { $_.ToString("x2") })
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\YunxiaoAssistantTray-$rootHash", [ref]$createdNew)
if (-not $createdNew) {
  return
}

$pidFile = Join-Path $runtimeDir "tray.pid"
Set-Content -LiteralPath $pidFile -Value $PID -Encoding ASCII

function New-YunxiaoTrayIcon {
  $bitmap = New-Object System.Drawing.Bitmap 32, 32
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $background = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(34, 104, 76))
  $shine = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(76, 186, 136))
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 3
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.FillEllipse($background, 2, 2, 28, 28)
  $graphics.FillEllipse($shine, 8, 6, 9, 9)
  $graphics.DrawLine($pen, 9, 17, 14, 22)
  $graphics.DrawLine($pen, 14, 22, 24, 11)
  return [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
}

function Open-YunxiaoAssistant {
  $launcher = Join-Path $root "start-hidden.vbs"
  Start-Process -FilePath "$env:SystemRoot\System32\wscript.exe" -ArgumentList "`"$launcher`"" -WindowStyle Hidden
}

function Show-ServiceStatus {
  try {
    $response = Invoke-WebRequest "http://127.0.0.1:3000/health" -UseBasicParsing -TimeoutSec 3
    if ($response.StatusCode -eq 200) {
      $script:notifyIcon.ShowBalloonTip(2500, "云效助手", "后台服务正在运行。", [System.Windows.Forms.ToolTipIcon]::Info)
      return
    }
  } catch {
  }
  $script:notifyIcon.ShowBalloonTip(2500, "云效助手", "暂时没有连接到后台服务，请重新启动云效助手。", [System.Windows.Forms.ToolTipIcon]::Warning)
}

$script:appContext = New-Object System.Windows.Forms.ApplicationContext
$script:notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$script:notifyIcon.Icon = New-YunxiaoTrayIcon
$script:notifyIcon.Text = "云效助手 - 后台运行中"
$script:notifyIcon.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$openItem = New-Object System.Windows.Forms.ToolStripMenuItem("打开云效助手")
$openItem.add_Click({ Open-YunxiaoAssistant })
[void]$menu.Items.Add($openItem)
$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem("查看运行状态")
$statusItem.add_Click({ Show-ServiceStatus })
[void]$menu.Items.Add($statusItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$exitItem = New-Object System.Windows.Forms.ToolStripMenuItem("退出托盘图标")
$exitItem.add_Click({
  $script:notifyIcon.Visible = $false
  $script:appContext.ExitThread()
})
[void]$menu.Items.Add($exitItem)

$script:notifyIcon.ContextMenuStrip = $menu
$script:notifyIcon.add_MouseDoubleClick({
  if ($_.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    Open-YunxiaoAssistant
  }
})

try {
  [System.Windows.Forms.Application]::Run($script:appContext)
} finally {
  $script:notifyIcon.Visible = $false
  $script:notifyIcon.Dispose()
  Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
  if ($mutex) {
    try { $mutex.ReleaseMutex() } catch {}
    $mutex.Dispose()
  }
}
