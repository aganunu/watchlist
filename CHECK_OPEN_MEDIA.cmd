@echo off
setlocal
cd /d "%~dp0"
node tools\check_commons_live.cjs %*
set "RC=%ERRORLEVEL%"
pause
exit /b %RC%
