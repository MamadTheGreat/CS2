@echo off
setlocal
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Run setup.bat first to install the decoder.
  pause
  exit /b 1
)
if "%~1"=="" (
  echo Drag one or more .dem files or folders onto this file.
  pause
  exit /b 2
)
.venv\Scripts\python.exe extractor.py %* --out exports
if errorlevel 1 (
  echo.
  echo Extraction ended with an error. See the message and exports\extraction-report.json.
  pause
  exit /b 1
)
echo.
echo Done. Press any key to close.
pause >nul
