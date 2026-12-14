@echo off
setlocal
cd /d "%~dp0"
python -c "from PIL import Image" >nul 2>nul
if errorlevel 1 (
  echo This storefront needs Python 3.10 or newer with Pillow.
  echo Install Pillow for your Python interpreter with python -m pip install Pillow
  pause
  exit /b 1
)
python server.py --open
if errorlevel 1 pause
