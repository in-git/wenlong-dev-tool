@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo [1/1] Building frontend and Tauri installers...
call npm run tauri build
if errorlevel 1 goto fail

set "OUTDIR=%~dp0release"
if not exist "%OUTDIR%" mkdir "%OUTDIR%"
del /q "%OUTDIR%\*.msi" 2>nul
del /q "%OUTDIR%\*-setup.exe" 2>nul
set "BUNDLE=%CARGO_TARGET_DIR%"
if not defined BUNDLE set "BUNDLE=D:\data\wenlong-project-manager-target"
set "BUNDLE=%BUNDLE%\release\bundle"
copy /y "%BUNDLE%\msi\*.msi" "%OUTDIR%\" >nul
copy /y "%BUNDLE%\nsis\*-setup.exe" "%OUTDIR%\" >nul
if errorlevel 1 goto fail

echo.
echo Build finished. Output:
echo   %OUTDIR%
dir /b "%OUTDIR%"
exit /b 0

:fail
echo.
echo Build failed. See the log above.
exit /b 1
