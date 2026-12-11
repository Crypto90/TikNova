#!/usr/bin/env sh
# Start TikNova from source on macOS or Linux.
set -e
cd "$(dirname "$0")"
if [ ! -d venv ]; then
    echo "Creating the Python environment..."
    python3 -m venv venv
    ./venv/bin/pip install -r requirements.txt
fi
exec ./venv/bin/python app.py "$@"
