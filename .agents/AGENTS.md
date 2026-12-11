# TikNova - project rules

TikNova (by gamernova.net) is a TikTok LIVE companion app: a local Flask + Socket.IO server with a dashboard and OBS browser overlays, packaged with PyInstaller for Windows, macOS and Linux. See `README.md` for the layout.

## Rules that must hold

1. **Nothing half-built.** A control in the dashboard has a handler, an overlay only listens for events the server sends, a setting that is stored is also used. `tests/test_wiring.py` checks this; keep it passing.
2. **Own artwork only.** No emoji anywhere in pages, scripts, styles or default texts. Pictures are drawn in `static/js/art.js` and animated with `static/js/fx.js`. Text typed by viewers is their content and is shown as typed, except in the Chat Reactions overlay, which maps it to our drawings.
3. **The server decides.** Anything random or timed (wheel result, timer, game scores) is computed by the server and sent to every page, so the dashboard and OBS always show the same thing.
4. **User data lives in `paths.DATA_DIR`.** Never write next to the program or into the PyInstaller temp folder.
5. **Viewer text is never markup.** In the dashboard build HTML with `TN.html` (it escapes every value); in overlays use `textContent` or `TN.el`.
6. **Local only.** The server refuses requests that do not come from this computer's own pages. Do not weaken `_local_requests_only` in `tiknova/core.py`.
7. **All platforms.** No Windows-only code outside `app.py`'s guarded blocks.
8. **One colour theme.** The app is blue: the accent is `brand` and the greys are navy-tinted, both set in `tailwind.config.js`. Green only marks "on", "running", "connected" or "it worked"; red marks errors and deleting.

## Working on it

- Run `./venv/bin/python -m pytest tests` before and after a change.
- After changing classes in templates or dashboard scripts, run `npm run build:css`.
- The event simulator (`POST /api/simulate`, or the Live tab) sends made-up events through the real pipeline; use it instead of a live stream.
- A new feature is one module in `tiknova/`, registered in `tiknova/server.py`.
- Releasing: set `VERSION` in `tiknova/core.py`, add `docs/releases/v<version>.md`, push the tag `v<version>`. The workflow refuses a tag whose version differs from `VERSION`, and publishes nothing unless every build can start and update itself. The names of the downloads (`TikNova-Windows.zip`, `TikNova-macOS.zip`, `TikNova-Linux.tar.gz`, each with `.sha256`) are what installed copies look for (`tiknova/updater.py`); do not rename them.
