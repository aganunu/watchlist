@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python android\build_snapshot_candidate.py %*
) else (
  py -3 android\build_snapshot_candidate.py %*
)
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" echo Build failed. No verified APK was released.
echo.
pause
exit /b %RC%
