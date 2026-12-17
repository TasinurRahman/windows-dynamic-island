$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $dir
Start-Process -FilePath (Join-Path $dir "node_modules\electron\dist\electron.exe") -ArgumentList "." -WorkingDirectory $dir
