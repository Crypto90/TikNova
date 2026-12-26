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
    --collect-submodules tiknova --copy-metadata TikTokLive --copy-metadata yt-dlp --copy-metadata edge-tts --copy-metadata pywebview \
    --hidden-import "pynput.keyboard.$BACKEND" --hidden-import "pynput.mouse.$BACKEND" \
    app.py
if [ "$(uname -s)" = "Darwin" ]; then sh scripts/mac_permissions.sh dist/TikNova.app
else rm -f dist/TikNova/_internal/libstdc++.so.6 dist/TikNova/_internal/libgcc_s.so.1; fi      # the graphics driver needs those of the system (scripts/linux_age.py)
echo
echo "Done. The app is in dist/"
