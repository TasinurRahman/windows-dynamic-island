@echo off
title Windows Dynamic Island - Easy Setup
cd /d "%~dp0"
echo ============================================
echo   Windows Dynamic Island - Setup ^& Launch
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found! Please install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

where python >nul 2>nul
if errorlevel 1 (
  where py >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] Python 3 not found! Please install Python 3 from https://www.python.org/
    pause
    exit /b 1
  )
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo Enabling Windows auto-start...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Enable-AutoStart.ps1"

echo Starting Windows Dynamic Island...
start "" /B cmd /c "Start-Dynamic-Island.bat"
echo Done! Look at the top center of your screen.
timeout /t 3 >nul
