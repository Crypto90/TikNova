@echo off
rem Build TikNova.exe for Windows into the dist folder.
if not exist venv python -m venv venv
call venv\Scripts\activate.bat
pip install -r requirements-dev.txt
python -m pytest tests -q || exit /b 1
python -m PyInstaller --noconfirm --clean --onefile --windowed --name "TikNova" --icon "static/icon.ico" ^
    --add-data "templates;templates" --add-data "static;static" --add-data "LICENSE;." --add-data "NOTICE.md;." --add-data "licences;licences" ^
    --collect-submodules tiknova --copy-metadata TikTokLive --copy-metadata yt-dlp --copy-metadata edge-tts --copy-metadata pywebview ^
    --hidden-import pynput.keyboard._win32 --hidden-import pynput.mouse._win32 ^
    app.py
echo.
echo Done. The app is dist\TikNova.exe
