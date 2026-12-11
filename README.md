<div align="center">
  <img src="docs/banner.svg" alt="TikNova, the free companion for your TikTok LIVE, by gamernova.net" width="100%" />

  <br />

  **Alerts, overlays, games, text-to-speech, a chatbot and song requests for your TikTok LIVE.**<br />
  Everything is free, with no paid tier, and everything runs on your own computer.

  [Download](https://github.com/Crypto90/TikNova/releases) · [What it does](#what-it-does) · [Overlays](#35-overlays) · [Run from source](#run-from-source) · [For developers](docs/event-api.md) · [Licence](#licence)
</div>

<br />

![The TikNova dashboard](docs/screenshots/dashboard-live.jpg)

## What it does

TikNova connects to your TikTok LIVE with nothing but your username (no TikTok password) and turns what happens there into things on your stream. All overlays are browser sources for OBS Studio, or link sources for TikTok LIVE Studio. You can try everything without being live: the app sends made-up gifts, follows and chat messages through the same pipeline as real ones.

| | |
|---|---|
| ![Small alert cards made for gift spam](docs/screenshots/overlay-alerts.jpg) | ![A big gift gets a big show](docs/screenshots/overlay-big-gift.jpg) |
| **Alerts made for gift spam.** Everyday alerts are small cards in a corner. When a viewer sends the same gift again, the counter on their card jumps instead of a new alert starting, so nothing queues up. | **A big show for big gifts.** From a coin value you choose, a gift gets the whole screen, with an animation that fits it: petals for roses, a starfield for Galaxy, golden rays for the lion. 25 families, plus one built from the gift's own picture. |
| ![Penalty Battle](docs/screenshots/overlay-penalty.jpg) | ![Chat Poll](docs/screenshots/overlay-poll.jpg) |
| **Games your chat plays.** Every gift is a penalty kick, a bid in a live auction or a point for a team. Coins rain down for the fastest typers, and likes fight for the top of a ranking that melts. | **Polls, goals and timers.** Chat votes by typing a number. Goals fill by themselves and can run a rule when they are reached. The subathon timer grows with gifts, follows, likes and messages. |

![Stream Buddies: every active viewer gets a little creature](docs/screenshots/overlay-buddies.jpg)

**Stream Buddies.** Every active viewer gets a little creature that walks along the bottom of your stream. It talks when they chat, jumps and grows when they gift, and the top gifter wears the crown.

## Talk with viewers in any language

![Chat messages with their translation under the original](docs/screenshots/dashboard-translation.jpg)

Viewers write in their language, you read it in yours: every message in another language gets its translation right under the original, which always stays. The arrow next to a message picks that viewer in the answer bar under the chat. You type in your language and press Enter, and TikNova says it in the viewer's language on stream and shows it as a subtitle. The chat stays in view the whole time.

## Rules: when this happens, do that

![The rule list](docs/screenshots/dashboard-rules.jpg)

**When:** a gift (a certain one, or from a coin value), a follow, likes, a share, a subscription, a join, a subscriber emote, a chat word or command, a viewer's first sign of life in the stream, or simply time passing.

**Only if:** the viewer is a follower, subscriber, moderator or one of the top gifters, has reached a level, or pays a price in viewer coins. With a pause between runs and a pause per viewer.

**Then:** show an alert (on one of eight alert screens), play a sound, speak a text, let the chatbot answer, give or take coins, move a goal, add timer time, spin the wheel, press keys in your game, switch an OBS scene or source, send a Discord message, call a webhook, run a Minecraft command, start a Streamer.bot action, or run several other rules, all of them or one at random.

Every rule can also be started by a hotkey, from a Stream Deck button and from a dock inside OBS.

## 35 overlays

| Group | Overlays |
|---|---|
| Essentials | Alerts with sounds and speech, chat (with translations if you like), activity feed, gift feed, goals, subtitles for your answers, song request player |
| Labels | Leaderboards (top gifters, top likers, richest viewers, highest levels, Likeathon), last follower / gifter / comment / share / subscriber, counters, gift counters, top gift and longest streak, viewer count, now playing (game), social media rotator, "how to interact" tips, running banner |
| Interactive | Subathon timer, Wheel of Fortune, coin jar, Stream Buddies, points and level-ups |
| Effects | Gift rain, gift fireworks, gift cannon, like fountain, chat reactions, weather, webcam frame |
| Games | Gift Battle, Coin Match, Win Goal, Points Drop, Penalty Battle, Chat Poll |

Each overlay has its options, a live preview, a link to copy and test buttons in the Overlays tab. Every picture in TikNova is its own artwork, drawn and animated for the app.

![The games tab](docs/screenshots/dashboard-games.jpg)

## Also inside

- **Talk with viewers in any language**: a chat message in another language gets its translation right under the original, in the app and in the chat dock for OBS. Answer with one click: you type in your language, TikNova says it in the viewer's language on stream and shows it as a subtitle. Text-to-speech can read the chat in your language too
- **Text-to-speech** with more than 300 voices in over 70 languages: who may use it, a price in coins, speed and pitch, a different voice per message or per viewer, word filter, and a log that says why a message stayed silent
- **Viewer coins and levels**: viewers earn your own currency by watching, chatting, liking, following, sharing and gifting, rise through levels, and pass coins on with `!send`
- **Chatbot** with your own commands, placeholders, cooldowns and prices
- **Song requests** from chat (`!sr song name`, or a YouTube or Spotify link) with limits, a price, `!revoke`, `!skip` for moderators, history and charts
- **Wheel of Fortune** whose segments can pay out coins or run any rule
- **Gift catalogue** that remembers every gift your stream has seen, with picture and price
- **Sound library** with a soundboard, alert pictures, GIFs and clips
- **Integrations**: OBS Studio, Discord, Minecraft (through the server's remote console, no mod needed), Streamer.bot, keystrokes for any game, Steam and Epic game detection, webhooks
- **Docks for OBS**: activity, chat and a control panel inside OBS
- **Profiles**: keep several setups side by side and switch with one click; save a setup into a file as a backup or to share it
- **Translator** for anything else you want to say, with read-aloud in a voice of that language, and a TikTok stream key generator through Streamlabs
- **For developers**: a plain [event feed and remote control links](docs/event-api.md)

## Install

Download the build for your system from the [releases page](https://github.com/Crypto90/TikNova/releases) and start it. Enter your TikTok username, open the Overlays tab and copy the links into OBS.

| System | File |
|---|---|
| Windows 10 and 11 | `TikNova-Windows.zip`, unpack and start `TikNova.exe` |
| macOS (Apple silicon) | `TikNova-macOS.zip`, unpack and move `TikNova` into Applications |
| Linux | `TikNova-Linux.tar.gz`, unpack and start `TikNova` inside the folder |

The downloads are not signed, so Windows and macOS ask once whether you trust the app; the [release notes](https://github.com/Crypto90/TikNova/releases) say where to click.

**Updates.** TikNova looks for a newer version when it starts and every six hours. When there is one, it shows what is new and installs it with one click: it downloads the release, compares it with the published checksum, replaces itself and restarts. Your settings stay as they are, and overlays in OBS reconnect by themselves. You can switch the check off under Settings.

## Run from source

You need Python 3.10 or newer.

```bash
git clone https://github.com/Crypto90/TikNova.git
cd TikNova
./run.sh          # macOS and Linux
run.bat           # Windows
```

The first start creates a Python environment and installs the requirements. `python app.py --no-window` runs only the local server and shows the dashboard in your browser.

| Option | Meaning |
|---|---|
| `--no-window` | Do not open the app window; use the browser instead |
| `--port 5000` | Port to serve on. Without it TikNova uses 5000, or the next free port, and remembers it |
| `--data-dir path` | Keep the database and files in this folder instead of the user's app data folder |

## Where your data lives

Everything you create stays on your computer, in one folder: `%LOCALAPPDATA%\TikNova` on Windows, `~/Library/Application Support/TikNova` on macOS, `~/.local/share/TikNova` on Linux. The app only talks to the services a feature needs: GitHub to look for updates, TikTok LIVE (through the EulerStream signing service), the text-to-speech voice services, the translation services (only when you use the translator or switch chat translation on), YouTube for song requests, and whatever you connect yourself (OBS, Discord, Minecraft, Streamer.bot, webhooks). The local server only answers the computer it runs on.

## What comes next

After the first release the focus moves to full-page games that chat plays together with the streamer through messages, likes and gifts, built to run for hours. Five of them come first, one at a time, and the library grows from there.

## Develop

```bash
./venv/bin/pip install -r requirements-dev.txt
./venv/bin/python -m pytest tests          # the test suite
npm install && npm run build:css           # after changing classes in templates
```

How the code is laid out:

| Path | Content |
|---|---|
| `app.py` | Launcher: starts the server and the window |
| `tiknova/core.py` | Flask app, database models, settings, local-only access |
| `tiknova/engine.py` | The event pipeline every TikTok event passes through, and the simulator |
| `tiknova/tiktok.py` | Connection to TikTok LIVE with reconnect |
| `tiknova/actions.py` | Rules: matching, conditions, cooldowns, actions |
| `tiknova/*.py` | One module per feature (timer, wheel, goals, games, economy, tts, chatbot, songs, hotkeys, remote …) |
| `tiknova/translate.py` | Translator, live chat translation, answers in the viewer's language |
| `tiknova/updater.py` | Looks for a newer release and installs it |
| `tiknova/pages.py` | The overlay list; the dashboard's gallery is built from it |
| `templates/overlays/` | One page per overlay, on a shared runtime (`static/js/overlay.js`, `fx.js`, `art.js`) |
| `templates/dashboard/`, `static/js/dashboard/` | One partial and one script per dashboard tab |
| `tests/` | Behaviour tests and guards (no dead buttons, no unsent events, no emoji) |

To add an overlay, add it to `OVERLAYS` in `tiknova/pages.py` and create `templates/overlays/<id>.html`. To add artwork, draw it in `static/js/art.js`. The app's colours are set in `tailwind.config.js` (`brand` is the accent).

## Build the app

```bash
./build.sh        # macOS and Linux
build.bat         # Windows
```

To release a version: set `VERSION` in `tiknova/core.py`, write the notes into `docs/releases/v<version>.md` (they appear on the release page and in the app's update dialog), and push a tag like `v2.0.1`. GitHub then builds the app for Windows, macOS and Linux. Each build is started, checked and made to update itself once (`scripts/rehearse_update.py`); only if all three pass are the downloads and their checksums published (`.github/workflows/build.yml`). Installed copies find the new release by themselves.

## Licence

TikNova is free software under the [GNU Affero General Public License, version 3](LICENSE). You may use it for anything, study it, change it and pass it on. If you pass on a changed version, or let others use one over a network, you have to offer your source code under the same licence. Using it for your own stream obliges you to nothing.

The name TikNova and the app icon are not part of that: a changed version needs its own name and icon. The details, and the licences of the components TikNova is built on, are in [NOTICE.md](NOTICE.md).

---

<div align="center">Made by <a href="https://gamernova.net">gamernova.net</a> for TikTok creators.</div>
