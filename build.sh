#!/usr/bin/env sh
# Build TikNova for macOS or Linux into the dist folder.
set -e
cd "$(dirname "$0")"
[ -d venv ] || python3 -m venv venv
./venv/bin/pip install -r requirements-dev.txt
./venv/bin/python scripts/fetch_sdl.py          # the library for game controllers; on Linux it is built from its source: apt install cmake libudev-dev
./venv/bin/python -m pytest tests -q
case "$(uname -s)" in
    Darwin) BACKEND="_darwin" ;;
    *)      BACKEND="_xorg" ;;
esac
./venv/bin/python -m PyInstaller --noconfirm --clean --windowed --name "TikNova" --icon "static/icon.png" \
    --add-data "templates:templates" --add-data "static:static" --add-data "LICENSE:." --add-data "NOTICE.md:." --add-data "licences:licences" --add-binary "libs/*SDL3*:libs" \
    $(./venv/bin/python scripts/linux_parts.py --leave-out) \
    --collect-submodules tiknova --copy-metadata TikTokLive --copy-metadata yt-dlp --copy-metadata edge-tts --copy-metadata pywebview \
    --hidden-import "pynput.keyboard.$BACKEND" --hidden-import "pynput.mouse.$BACKEND" \
    app.py
if [ "$(uname -s)" = "Darwin" ]; then sh scripts/mac_permissions.sh dist/TikNova.app
else ./venv/bin/python scripts/linux_parts.py dist/TikNova; fi      # needs objdump (package binutils): takes out what the window does not need, and stops at what is under the GPL
echo
echo "Done. The app is in dist/"
