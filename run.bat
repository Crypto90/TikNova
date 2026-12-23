@echo off
rem Start TikNova from source on Windows.
cd /d "%~dp0"
rem The packages are installed at the first start, again after an update of TikNova that needs others, and again if it did not work.
fc /b requirements.txt venv\installed-requirements.txt >nul 2>nul
if errorlevel 1 (
    echo Installing the Python packages...
    if not exist venv\Scripts\python.exe python -m venv venv
    venv\Scripts\python.exe -m pip install -r requirements.txt
    if errorlevel 1 (
        echo The Python packages could not be installed. Check the internet connection and start run.bat again.
        pause
        exit /b 1
    )
    copy /y requirements.txt venv\installed-requirements.txt >nul
)
venv\Scripts\python.exe app.py %*
