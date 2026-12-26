@echo off
chcp 65001 >nul
cd /d "%~dp0"

call npm run tauri dev

if errorlevel 1 (
  echo 启动失败
)

pause
