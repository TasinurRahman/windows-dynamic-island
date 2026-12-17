$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$electronExe = Join-Path $dir "node_modules\electron\dist\electron.exe"
$startupDir = [Environment]::GetFolderPath("Startup")

# Remove any stale old shortcut
$oldShortcut = Join-Path $startupDir "Freefall Dynamic Island.lnk"
if (Test-Path $oldShortcut) { Remove-Item $oldShortcut -Force -ErrorAction SilentlyContinue }

$shortcutPath = Join-Path $startupDir "Dynamic Island.lnk"
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = $electronExe
$sc.Arguments = "`"$dir`""
$sc.WorkingDirectory = $dir
$sc.Description = "Windows Dynamic Island"
$sc.Save()

# Also register in HKCU Run for reliable Windows 10/11 auto-start
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
Set-ItemProperty -Path $runKey -Name "DynamicIsland" -Value "`"$electronExe`" `"$dir`""

Write-Host "Auto-start enabled at: $shortcutPath"
