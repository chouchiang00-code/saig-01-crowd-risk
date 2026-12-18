@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "PIP_DISABLE_PIP_VERSION_CHECK=1"
set "OPT="
if /i "%~1"=="--offline" set "OPT=--no-index --find-links=wheels"
if exist ".venv\Scripts\python.exe" goto choose
if defined SAIG_PYTHON goto custom
where uv.exe >nul 2>nul
if not errorlevel 1 goto uvcreate
where py.exe >nul 2>nul
if errorlevel 1 goto fallback
py -3.12 -m venv .venv
if errorlevel 1 goto fail
goto deps
:custom
"%SAIG_PYTHON%" -m venv .venv
if errorlevel 1 goto fail
goto deps
:fallback
python -m venv .venv
if errorlevel 1 goto fail
:choose
if exist ".venv\Scripts\pip.exe" goto deps
goto uvdeps
:uvcreate
set "UVOPT="
if /i "%~1"=="--offline" set "UVOPT=--offline"
uv venv %UVOPT% --python 3.12 .venv
if errorlevel 1 goto fail
:uvdeps
set "UVOPT="
if /i "%~1"=="--offline" set "UVOPT=--offline"
if /i "%~1"=="--offline" if exist "wheels\*.whl" set "UVOPT=--offline --no-index --find-links=wheels"
uv pip install %UVOPT% --python ".venv\Scripts\python.exe" -r requirements.txt
if errorlevel 1 goto fail
goto verify
:deps
".venv\Scripts\python.exe" -m pip install %OPT% -r requirements.txt
if errorlevel 1 goto fail
:verify
".venv\Scripts\python.exe" prepare_models.py
if errorlevel 1 goto models
".venv\Scripts\python.exe" -B server.py --check
if errorlevel 1 goto fail
echo Ready. Run start.cmd to launch.
exit /b 0
:models
echo Dependencies installed. See README.md for model setup.
exit /b 2
:fail
echo Setup failed. Check Python 3.12 x64 and README.md.
exit /b 1
