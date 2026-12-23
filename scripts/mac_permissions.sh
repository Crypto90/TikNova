#!/usr/bin/env sh
# macOS asks before one app may talk to another, and it only asks if the app says why. Without this line in the bundle the
# question never appears and TikNova could not show or control what plays in Spotify. Changing the bundle breaks its
# signature, so it is signed again (for this computer only, as PyInstaller does it).
set -e
PLIST="$1/Contents/Info.plist"
plutil -replace NSAppleEventsUsageDescription -string "TikNova shows and controls the music you play in Spotify." "$PLIST"
codesign --force --deep --sign - "$1"
plutil -extract NSAppleEventsUsageDescription raw "$PLIST"
codesign --verify --deep "$1"
