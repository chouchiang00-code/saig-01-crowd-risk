@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if not exist ".venv\Scripts\python.exe" (
 echo Run install.cmd first. See README.md.
 pause
 exit /b 1
)
".venv\Scripts\python.exe" -B -u server.py --open %*
if errorlevel 1 (
 echo Check the model and dependencies. See README.md.
 pause
 exit /b 1
)
