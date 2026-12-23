#!/usr/bin/env sh
# Start TikNova from source on macOS or Linux.
set -e
cd "$(dirname "$0")"
# The packages are installed at the first start, again after an update of TikNova that needs others, and again if it did not work.
if ! cmp -s requirements.txt venv/installed-requirements.txt; then
    echo "Installing the Python packages..."
    [ -x venv/bin/python ] || python3 -m venv venv
    ./venv/bin/python -m pip install -r requirements.txt
    cp requirements.txt venv/installed-requirements.txt
fi
exec ./venv/bin/python app.py "$@"
