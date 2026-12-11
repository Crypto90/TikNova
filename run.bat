@echo off
rem Start TikNova from source on Windows.
if not exist venv (
    echo Creating the Python environment...
    python -m venv venv
    call venv\Scripts\activate.bat
    pip install -r requirements.txt
) else (
    call venv\Scripts\activate.bat
)
python app.py %*
