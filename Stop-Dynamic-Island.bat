@echo off
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'electron.exe' -and $_.CommandLine -like '*dynamic-island*') -or ($_.CommandLine -like '*system_bridge.py*') -or ($_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*WinAudio*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Dynamic Island stopped.
