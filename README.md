<div align="center">
  <img src="docs/banner.svg" alt="TikNova, the free companion for your TikTok LIVE, by gamernova.net" width="100%" />

  <br />

  **Alerts, overlays, games, text-to-speech, a chatbot and song requests for your TikTok LIVE.**<br />
  Everything is free, with no paid tier, and everything runs on your own computer.

  [Download](https://github.com/Crypto90/TikNova/releases) · [What it does](#what-it-does) · [Overlays](#38-overlays) · [The Arcade](#the-arcade-fifteen-games-your-chat-plays) · [3D Games](#3d-games-you-play-yourself) · [Run from source](#run-from-source) · [For developers](docs/event-api.md) · [Licence](#licence)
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

## Rules: when this happens, do that

![The rule list](docs/screenshots/dashboard-rules.jpg)

**When:** a gift (a certain one, or from a coin value), a follow, likes, a share, a subscription, a join, a subscriber emote, a chat word or command, a viewer's first sign of life in the stream, or simply time passing.

**Only if:** the viewer is a follower, subscriber, moderator or one of the top gifters, has reached a level, or pays a price in viewer coins. With a pause between runs and a pause per viewer.

**Then:** show an alert (on one of eight alert screens), play a sound, speak a text, let the chatbot answer, give or take coins, move a goal, add timer time, spin the wheel, press keys in your game, switch an OBS scene or source, send a Discord message, call a webhook, run a Minecraft command, start a Streamer.bot action, or run several other rules, all of them or one at random.

Every rule can also be started by a hotkey, from a Stream Deck button and from a dock inside OBS.

## 38 overlays

![Goals, alerts, the Wheel of Fortune, the timer, top gifters, chat and Stream Buddies together](docs/screenshots/overlays-together.jpg)

Seven overlays as they look together on a stream. The backdrop stands in for your game or camera.

| Group | Overlays |
|---|---|
| Essentials | Alerts with sounds and speech, chat (with translations if you like), activity feed, gift feed, goals, subtitles for your answers, song request player |
| Labels | Leaderboards (top gifters, top likers, richest viewers, highest levels, Likeathon), last follower / gifter / comment / share / subscriber, counters, gift counters, top gift and longest streak, viewer count, now playing (game), social media rotator, "how to interact" tips, running banner |
| Interactive | Subathon timer, Wheel of Fortune, giveaway, coin jar, Stream Buddies, points and level-ups |
| Effects | Gift rain, gift fireworks, gift cannon, like fountain, chat reactions, weather, webcam frame |
| Games | Gift Battle, Coin Match, Win Goal, Points Drop, Penalty Battle, Chat Poll |

Each overlay has its options, a live preview, a link to copy and test buttons in the Overlays tab. Every picture in TikNova is its own artwork, drawn and animated for the app.

| | |
|---|---|
| ![The Overlays tab](docs/screenshots/dashboard-overlays.jpg) | ![The Games tab](docs/screenshots/dashboard-games.jpg) |
| **The Overlays tab.** Every overlay with its options, a live preview and the link for OBS. | **The Games tab.** The small games that run inside an overlay, each with its rules and a test button. |

## Talk with viewers in any language

![Chat messages with their translation under the original](docs/screenshots/dashboard-translation.jpg)

Viewers write in their language, you read it in yours: every message in another language gets its translation right under the original, which always stays. The arrow next to a message picks that viewer in the answer bar under the chat. You type in your language and press Enter, and TikNova says it in the viewer's language on stream and shows it as a subtitle. The chat stays in view the whole time. Typing mistakes are put right before your answer is translated and spoken, so one slipped letter does not turn into a strange sentence; names, gifts and links stay as you typed them, and one button switches it off.

## Your stream at a glance, with the music

The Live tab is made to stay open while you stream: activity and chat side by side, the numbers of this stream with the viewer who did most for each of them (gift coins, likes, messages, shares, time here), and the music. A press on a number opens the ranking. A press on the viewers shows who is here now, as far as TikTok lets anybody know: everyone who joined, wrote, liked or sent something in the last five minutes, the ones TikTok itself lists, and below them who was here recently. Test events open from a button at the top.

- **Song requests** with everything a player needs: search, play now, up next, a jump to any place in the song, volume.
- **No OBS needed for them.** While the song player is open in OBS, it plays the requests on your stream. When it is not, TikNova plays them on the computer it runs on. So you can stream from your phone and let the songs come out of your speakers.
- **Spotify beside it.** When the Spotify app runs on the same computer, TikNova shows what it plays and controls it, without a login. It pauses for a request and goes on afterwards. On Windows and macOS you can also search Spotify, see what comes next, open your playlists and let requests play in Spotify; that needs Spotify 1.3 or newer. On Linux, paste a link to a song or search in Spotify itself. Mind that Spotify's music is licensed for private listening, not for live streams.
- **A history** of every song that was played, with who asked for it and when it started.

## Speech, a chatbot and song requests

| | |
|---|---|
| ![The text-to-speech tab](docs/screenshots/dashboard-tts.jpg) | ![The chatbot tab](docs/screenshots/dashboard-chatbot.jpg) |
| **Text-to-speech.** More than 300 voices in over 70 languages, all free. You decide who may use it, what a message costs in coins, how fast and how high it speaks, and which viewer gets a voice of their own. A word filter keeps it clean, and a log says why a message stayed silent. | **Chatbot.** Your own commands with placeholders, pauses and prices. Answers appear in the chat overlay and can be spoken. |

**Song requests.** Viewers write `!sr song name` or paste a YouTube or Spotify link. There are limits per viewer, a longest song, a price in coins, `!revoke` to take a request back and `!skip` for moderators, with a player overlay, a history and charts.

## Viewer coins, goals, the timer and the Wheel of Fortune

| | |
|---|---|
| ![Viewers and their coins](docs/screenshots/dashboard-viewers.jpg) | ![Goals](docs/screenshots/dashboard-goals.jpg) |
| **Viewer coins and levels.** Viewers earn your own currency by watching, chatting, liking, following, sharing and gifting, rise through levels, and pass coins on with `!send`. Coins pay for chat commands, speech, song requests and rules. | **Goals.** Progress bars that fill by themselves: followers, likes, gift coins, shares, subscribers, viewers or earned coins. A goal can run one of your rules when it is reached. |
| ![The subathon timer](docs/screenshots/dashboard-timer.jpg) | ![The Wheel of Fortune](docs/screenshots/dashboard-wheel.jpg) |
| **Subathon timer.** It grows with gifts, follows, likes and messages, by as much as you set for each, with a boost for a happy hour and a rule to run when it reaches zero. | **Wheel of Fortune.** Your own segments, each with its chance. A segment can pay out coins or run any rule, which turns it into a wheel of actions. The server picks the winner, so every screen shows the same spin. |

![The Wheel of Fortune in its five looks](docs/screenshots/overlay-wheel-looks.jpg)

The wheel comes in five looks: Gold, Neon, Candy, Wood and Minimal.

## Giveaways: type a word to win

![A giveaway on stream: the pool as a galaxy, the draw, and the winners](docs/screenshots/overlay-giveaway.jpg)

You say what there is to win and which word to type; whoever types it is in, once. The pool is a galaxy on your stream: every entrant is a star in it, with their name next to it while the pool is small, and brighter for more tickets. When the entries close, by countdown, by hand or because the giveaway is full, TikNova draws the winners, and every screen shows the same ones: the galaxy spins up, the stars go dark wave by wave, and the last one bursts into the winner. That looks the same with twenty entrants and with thousands. A winner writes in chat within a time you set, or somebody else is drawn by itself.

![The Giveaway tab](docs/screenshots/dashboard-giveaway.jpg)

- **Who may enter:** everyone, followers or subscribers; from a level or a watch time on; without your moderators, blocked names or the winners of the last giveaways, if you wish; for free or for a price in viewer coins.
- **Chances:** one ticket each. Extra tickets for subscribers, followers, levels or likes are yours to allow, with a cap for one viewer. Tickets for gift coins exist too, but stay off until you switch them on: paying for a chance to win is a lottery in many countries, and TikTok has rules of its own.
- **Afterwards:** a prize in viewer coins is paid out by itself, a rule can run for every winner, and the history remembers who won what, with a tick for "handed over" and a file to save.
- **Running it:** from the dashboard, the dock in OBS, a rule (and with it a hotkey or a Stream Deck button), or by your moderators with `!giveaway open`, `close` and `draw`. The chatbot announces it, reminds chat and calls the winners. Presets keep the settings of a giveaway you repeat.

## Works with what you already use

![The integrations tab](docs/screenshots/dashboard-integrations.jpg)

OBS Studio (rules switch scenes and show or hide sources), Discord (a message when you go live, or from any rule), Minecraft (through the server's remote console, no mod needed), Streamer.bot, keystrokes for any game, Steam and Epic game detection for the "now playing" overlay, and webhooks. Activity, chat and a control panel also come as docks inside OBS.

## The Arcade: fifteen games your chat plays

Whole games that fill a scene of their own, for a portrait or a landscape stream. Viewers play with likes, gifts and what they type in chat. Every game is off until you switch it on, one runs at a time, the pace follows your chat, and one huge gift never decides a game. Each has its own sound and art, all made by TikNova. [All fifteen games in detail](docs/arcade.md).

| | | |
|---|---|---|
| ![Titan Raid](docs/screenshots/game-titan-raid.jpg) | ![Star Clash](docs/screenshots/game-star-clash.jpg) | ![Comet Run](docs/screenshots/game-comet-run.jpg) |
| **Titan Raid.** Everyone fights one giant together; ten Titans take turns. | **Star Clash.** Four fleets fight over a galaxy map. | **Comet Run.** A race every few minutes, on a track that is new every time. |
| ![Treasure Grid](docs/screenshots/game-treasure-grid.jpg) | ![Skyline](docs/screenshots/game-skyline.jpg) | ![Brain Sprint](docs/screenshots/game-sprint.jpg) |
| **Treasure Grid.** Chat digs up a hundred tiles for one buried treasure. | **Skyline.** Chat builds a tower floor by floor, and storms test it. | **Brain Sprint.** Quick tasks without words, so every chat in the world can play. |
| ![Nova Quiz](docs/screenshots/game-quiz.jpg) | ![Best Guess](docs/screenshots/game-guess.jpg) | ![Vault](docs/screenshots/game-vault.jpg) |
| **Nova Quiz.** Questions made from a library of thousands of things, and your own. | **Best Guess.** Nobody has to know the answer: the closest estimate wins. | **Vault.** Chat cracks a code, attempt by attempt. |
| ![Chat versus you](docs/screenshots/game-versus.jpg) | ![Last Island](docs/screenshots/game-island.jpg) | ![Nebula Drift](docs/screenshots/game-drift.jpg) |
| **Chat versus you.** Four in a row against your whole chat. | **Last Island.** The fullest island goes under; the last one standing wins. | **Nebula Drift.** Chat steers one ship by vote, fork by fork. |
| ![Gate Guard](docs/screenshots/game-guard.jpg) | ![Star Drop](docs/screenshots/game-stardrop.jpg) | ![Moon Pond](docs/screenshots/game-pond.jpg) |
| **Gate Guard.** Viewers hold five lanes against waves that grow with chat. | **Star Drop.** Free drops through bumpers, for coins and a jackpot. | **Moon Pond.** Thirty creatures to catch for an album that stays. |

One more game in the Arcade is yours to play: in **Lamplighter** you fly a ship through a dark sky and light its stars, while gifts send helpers or make trouble with dark clouds, frost and a black hole.

![Lamplighter](docs/screenshots/game-lamp.jpg)

## 3D Games you play yourself

Full 3D games where you are the player and your viewers are not: they help you or get in your way, with gifts, and you choose which gift does what. Each game is one place built in detail, runs in a window of its own that you can make as big as you like (or fullscreen), and has an auto mode for when you want to talk to chat. Few games, each of them polished: [the 3D games page](docs/3d-games.md) describes them.

![Station Shine](docs/screenshots/game-shine-deck.jpg)

**Station Shine.** You ride a polisher pod across the glass decks of a space station: eleven of them, from a lagoon and an ice cave to a crystal mine and a disco, another one every shift. Where your brushes pass, the dusty floor turns into a mirror that reflects the stars. Service drones with your viewers' names help; meteor dust, a crawling slime blob, jammed brushes and power cuts make trouble. Dust is real material: gift after gift it heaps up into mounds the pod has to dig through, and slime gathers into sticky puddles. Viewers who tap fill your tap power, and every hundred likes send a drone of their own. It is a calm game with soft, recorded sounds, until the gifts come: they drive the station up until the gravity goes out.

## Also inside

- **Gift catalogue** that remembers every gift your stream has seen, with picture and price
- **Sound library** with a soundboard, alert pictures, GIFs and clips
- **Your language**: the app and the docks for OBS come in 26 languages (Settings > Language; it follows your computer's language until you choose). English is the original, the others are machine translated, with corrections by hand for German. Overlays show their texts as you set them
- **Profiles**: keep several setups side by side and switch with one click; save a setup into a file as a backup or to share it
- **Translator** for anything else you want to say, with read-aloud in a voice of that language, and a TikTok stream key generator through Streamlabs
- **For developers**: a plain [event feed and remote control links](docs/event-api.md)

## Install

Download the build for your system from the [releases page](https://github.com/Crypto90/TikNova/releases) and start it. Enter your TikTok username, open the Overlays tab and copy the links into OBS.

| System | File |
|---|---|
| Windows 10 and 11 | `TikNova-Windows.zip`, unpack and start `TikNova.exe` |
| macOS (Apple silicon) | `TikNova-macOS.zip`, unpack and move `TikNova` into Applications |
| macOS (Intel) | `TikNova-macOS-Intel.zip`, unpack and move `TikNova` into Applications |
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

Everything you create stays on your computer, in one folder: `%LOCALAPPDATA%\TikNova` on Windows, `~/Library/Application Support/TikNova` on macOS, `~/.local/share/TikNova` on Linux. The app only talks to the services a feature needs: GitHub to look for updates, TikTok LIVE (through the EulerStream signing service), the text-to-speech voice services, the translation services (only when you use the translator, answer a viewer or switch chat translation on; if they cannot check the spelling of an answer, LanguageTool is asked), YouTube for song requests, Spotify's public page of a song when somebody requests a Spotify link, and whatever you connect yourself (OBS, Discord, Minecraft, Streamer.bot, webhooks). The local server only answers the computer it runs on.

## What comes next

More full-page games that chat plays together with the streamer through messages, likes and gifts, built to run for hours. Fifteen are here; [the Arcade page](docs/arcade.md) describes each of them.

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
| `tiknova/titan.py`, `templates/overlays/titan.html` | Titan Raid, the first full-page game: the rules on the server, the page that shows them |
| `tiknova/clash.py`, `templates/overlays/clash.html` | Star Clash, the second one |
| `tiknova/comet.py`, `templates/overlays/comet.html` | Comet Run, the third one |
| `tiknova/treasure.py`, `templates/overlays/treasure.html` | Treasure Grid, the fourth one |
| `tiknova/skyline.py`, `templates/overlays/skyline.html` | Skyline, the fifth one |
| `tiknova/rounds.py`, `templates/overlays/_round.html` | What the quiz games share: rounds of questions, the scoring, the meter that likes fill, the podium |
| `tiknova/sprint.py`, `templates/overlays/sprint.html` | Brain Sprint: 27 kinds of task without words, all made by chance |
| `tiknova/quiz.py`, `templates/overlays/quiz.html`, `static/quiz/` | Nova Quiz: questions made from a library of facts; `scripts/quiz_build.py` builds the library from Wikidata |
| `tiknova/guess.py`, `templates/overlays/guess.html` | Best Guess: questions with a number as their answer, from the same library and from pictures drawn by chance |
| `tiknova/vault.py`, `templates/overlays/vault.html` | Vault: a code that chat cracks together |
| `tiknova/versus.py`, `templates/overlays/versus.html` | Chat versus you: four in a row by vote, with a computer that can play the streamer's side |
| `tiknova/island.py`, `templates/overlays/island.html` | Last Island: a knock-out where the fullest island goes under |
| `tiknova/drift.py`, `templates/overlays/drift.html` | Nebula Drift: one ship steered by majority, fork by fork |
| `tiknova/guard.py`, `templates/overlays/guard.html` | Gate Guard: the server walks the creatures and tells the page where they are twice a second |
| `tiknova/stardrop.py`, `templates/overlays/stardrop.html` | Star Drop: where a star lands is decided when it is dropped; the page plays the fall |
| `tiknova/pond.py`, `templates/overlays/pond.html` | Moon Pond: thirty creatures (data in the module, drawn by the page) and every viewer's album |
| `tiknova/lamp.py`, `templates/overlays/lamp.html` | Lamplighter, the Arcade game the streamer plays: the server moves the ship, the sparks and the clouds ten times a second |
| `tiknova/hosted.py`, `templates/overlays/_play.html`, `static/js/play.js` | What the games the streamer plays share: which gift does what, the panels around the play field, the fullscreen button; and what the server does for a 3D game |
| `tiknova/shine.py`, `templates/overlays/shine.html`, `static/js/games/shine.js` | Station Shine, the first 3D game: the station, the pod, the dust and all that moves; its eleven decks are in `static/js/games/shine_decks.js` and `shine_decks_more.js` |
| `static/js/play3d.js`, `static/vendor/three/` | The 3D games' tool box (a floor of dirt that is real material, driving with collisions, way-finding, grains in the air) and the three.js library it stands on |
| `tiknova/play.py` | Opens a game the streamer plays in a window of its own, in the app or in the browser |
| `tiknova/arcade.py`, `templates/overlays/_game.html` | What every full-page game shares: its switches and sound settings, and the base of its page |
| `static/js/sfx.js`, `static/js/bosses.js` | The games' sound (synthesised for the older games, recorded for the games the streamer plays) and the Titans' drawings |
| `static/models/`, `scripts/game_models.py` | The models of the 3D games, copied from public-domain kits |
| `static/sounds/play/`, `scripts/game_sounds.py` | The recorded sounds: real instruments and effects from public-domain recordings, and the script that renders them |
| `tiknova/translate.py` | Translator, live chat translation, answers in the viewer's language |
| `tiknova/spelling.py` | Typing mistakes in what the streamer writes, put right before it is translated and spoken |
| `tiknova/music.py`, `templates/widget.html`, `static/js/dashboard/music.js` | Who is heard: the player in OBS, the unseen one in the dashboard or the Spotify app, and the controls for all three |
| `tiknova/spotify.py` | The Spotify app on this computer, through the media controls of Windows, AppleScript, MPRIS and Spotify's own `spotify_cli`; `tests/fake_spotify.py` stands in for it in the tests |
| `tiknova/updater.py` | Looks for a newer release and installs it |
| `tiknova/i18n.py`, `static/i18n/` | The app in other languages: one file per language, keyed by the English text |
| `scripts/i18n_build.py` | Collects every text of the app and fills the language files (corrections: `scripts/i18n_glossary.json`) |
| `tiknova/pages.py` | The overlay list; the dashboard's gallery is built from it |
| `templates/overlays/` | One page per overlay, on a shared runtime (`static/js/overlay.js`, `fx.js`, `art.js`) |
| `templates/dashboard/`, `static/js/dashboard/` | One partial and one script per dashboard tab |
| `tests/` | Behaviour tests and guards (no dead buttons, no unsent events, no emoji) |

The app is written in English, and nothing has to be marked for translation: the page is translated after rendering, and what scripts add is translated in the browser. After adding or changing a text, run `./venv/bin/python scripts/i18n_build.py`; a test fails until the language files know every text. A sentence with a value inside is one text with a gap, `TN.t("Said in {0}", [language])`, never glued together from pieces. What viewers or the streamer typed is never translated by this (`data-notranslate` marks such a place where a script writes it as plain text).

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
