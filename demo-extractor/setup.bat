@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Python launcher was not found. Install Python 3.11 or newer first.
  pause
  exit /b 1
)
py -3 -m venv .venv
if errorlevel 1 goto failed
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
if errorlevel 1 goto failed
python -m pip install -r requirements.txt
if errorlevel 1 goto failed
python -m pip install --force-reinstall "polars[rtcompat]>=2,<3"
if errorlevel 1 goto failed
python -c "import polars; print('Polars runtime compatibility check passed.')"
if errorlevel 1 goto failed
echo.
echo Setup complete. Drop .dem files or folders onto run-extractor.bat.
pause
exit /b 0
:failed
echo.
echo Setup failed. Check the error above and try again.
pause
exit /b 1
