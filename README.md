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

## Titan Raid: a whole game for your stream

![Titan Raid: chat fights a giant together](docs/screenshots/game-titan-raid.jpg)

The first of TikNova's full-page games. Everyone in chat fights one giant together: a like is a hit, a gift is a big attack, and three words typed in chat are spells. The Titan hits back and knocks viewers out until they type again, unless somebody raises the shield in time. When it falls, the helpers share a reward in your coins and a stronger Titan appears, as strong as your chat needs it to be, whether three viewers play or three thousand. It fills a portrait or a landscape scene, runs by itself for hours, and you lead the raid with a rally that doubles every hit. Set it up in the **Arcade** tab.

![The ten Titans](docs/screenshots/game-titans.jpg)

Ten Titans take turns, from a crystal colossus to a storm bird, a three-headed hydra and a tyrant of bone, each with its own body, colours, air and voice; after the tenth they come back stronger and in other colours. The game has sound, made by TikNova itself and mixed so it carries on a phone: taps that fall on one scale, a blow that lands deeper the bigger the gift, a horn for your rally, a roar when a Titan turns enraged, and a quiet background that tightens as the fight goes on. Sound is on unless you switch it off, with its own volume. Rules in Actions & Events can act in the raid too: a gift can call the rally, a moderator's command can raise the shield.

## Star Clash: four fleets, one galaxy

![Star Clash: four fleets fight over a galaxy map](docs/screenshots/game-star-clash.jpg)

The second full-page game. A viewer joins a fleet by typing its colour. From then on their likes give the fleet power, a gift launches ships, and typing another fleet's colour is a vote to attack it. Power takes fields, free ones first, an enemy's field for twice the price. When the time is up, the fleet with the most fields wins the round, its best pilots share a reward, and the map starts fresh while a table counts the rounds each fleet has won. What a field costs follows your chat, so the map moves at the same pace with three viewers or three thousand; a small fleet gets more out of every like, and no single gift takes the whole map. You can send an asteroid storm across it at any time.

## Comet Run: a race every few minutes

![Comet Run: comets with the viewers' names race along a track](docs/screenshots/game-comet-run.jpg)

The third full-page game. A viewer types `join` and a comet with their name and picture lines up. When the line-up time is over, the lights count down and the race starts on a track that is new every time: from bottom to top in a portrait scene, from left to right in a landscape one. Likes are a comet's boost, a small gift is a shield, and a big gift lays a trap in front of the leader, who tumbles for a moment unless a shield takes it. The first three earn coins, the winner goes on the list of champions, and the next race lines up by itself with everybody who did something in the last one. A comet has one top speed however many likes arrive, a trapped comet is safe for a while and the ones at the back are pulled along, so a race stays a race with three viewers or three thousand. Where few viewers play, computer comets fill the grid without winning coins, and you can race along with a comet of your own and boost it from the dashboard or the dock.

## Treasure Grid: a hundred fields, one treasure

![Treasure Grid: chat digs up a field of a hundred tiles](docs/screenshots/game-treasure-grid.jpg)

The fourth full-page game. One treasure is buried under a field of a hundred tiles, and chat digs for it: a viewer types a field like `C7`, and an empty field tells how close the treasure is: cold, warm or hot. Some fields hold a few coins, some a trap that costs the digger coins and half a minute. Digging takes energy that everybody shares; it comes back slowly by itself and likes refill it, at a pace that follows your chat. A small gift lights up a whole row without digging it, a big one drops a bomb that digs nine fields at once, both where the sender typed last. Whoever digs up the treasure gets it, everybody sees how the field was, and a new treasure is buried: by the game, so you can guess along, or by you on a field of your choice.

## Skyline: a tower that chat builds together

![Skyline: chat builds a tower floor by floor](docs/screenshots/game-skyline.jpg)

The fifth full-page game, and the calm one. Every like is a brick, and enough bricks are a floor; how many it takes follows your chat, so a floor takes about the time you set. A gift is a floor of the sender's own, at once and with their name next to it: a Lounge, a Garden, a Sky pool or, for the biggest gifts, a golden Penthouse. Every few floors chat votes what the next special floor becomes by typing 1, 2 or 3. Now and then a storm is announced, and whoever types `hold` braces the tower: the more of the viewers who are building hold it, the fewer floors the storm takes, and a gifted floor with everything under it stays whatever the weather. Whoever laid the bricks of a floor shares a few coins. The tower and its height record stay from stream to stream, the view rises with it, and you can name it, send a storm yourself or call one off.

## Brain Sprint: a quiz without words

![Brain Sprint: quick tasks made of numbers and shapes](docs/screenshots/game-sprint.jpg)

The first of the quiz games, and one that every chat in the world can play, because nothing in it is written in a language. The game makes its tasks itself, 27 kinds of them in four families: numbers (sums, gaps, rows of numbers, dice, a clock, fractions, Roman numerals), shapes (the odd one out, counting, corners, a figure that was turned or mirrored), memory (a pattern, a number, lights that flash in an order) and logic (shapes that stand for numbers, a balance, the number that does not belong). Viewers type a number or a letter. Every task is drawn by chance, so there is no end to them, and the game remembers its last 400 so none comes back soon. The tasks get harder when chat gets them right and easier when it does not. Likes fill a meter that gives everybody five more seconds, a gift is a second try for its sender, and after each round the best three stand on a podium and earn coins.

## Nova Quiz: thousands of questions, none of them twice

![Nova Quiz: a question with four answers](docs/screenshots/game-quiz.jpg)

A question, four answers, and chat types A, B, C or D. What makes it last for months of streams is where the questions come from: not a list, but a library of facts about the world (countries, capitals, cities, mountains, rivers, chemical elements, planets, films, series, video games, books, paintings, bands, football clubs, the Olympic Games and the World Cups), with their names in the 26 languages of the app: about 3,600 things in English and between 2,600 and 3,600 in the other languages, because a thing is left out where it has no name in that language. A question is made when it is asked, with wrong answers drawn fresh from the same corner of the library, so the same fact never looks the same twice; comparisons ("Which of these films is the oldest?") are without end. The game remembers the last 1,500 questions it asked. On top come a set of general knowledge written by hand (in English and German so far), your own questions, typed into a box in the dashboard, and a question you ask on the spot. Likes fill the 50:50 joker, which takes two wrong answers away for everybody; a gift doubles its sender's points for one question. The facts come from [Wikidata](https://www.wikidata.org), which is in the public domain.

## Best Guess: nobody has to know the answer

![Best Guess: the answer and where chat's guesses fell](docs/screenshots/game-guess.jpg)

Every answer is a number, and whoever comes closest scores most. How high is this mountain? In which year did this game come out? How many million people live in this country? How many dots are these? The questions are made from the same library of facts as Nova Quiz, from pictures the game draws by chance and that are over too fast to count, and from sums too big to work out in the time. A guess that hits the number gets 150 points, one that is near 100, and fewer the further it is off; the closest guess of all gets a bonus even when everybody was far away. When the time is up, the stream sees the answer, a line with every guess on it, and the middle of what chat thought. You can ask your own question and give the answer afterwards ("How many push-ups can I do?"): chat guesses, you do it, you type the number. Likes buy a hint, a gift is a second guess.

## Vault: chat cracks a code together

![Vault: the door, the code and what the vault answered](docs/screenshots/game-vault.jpg)

A vault is locked with a code. A viewer types a code in chat, and the vault answers how many digits are right and in their place, and how many are right but somewhere else. Every answer stays on the screen, so chat works the code out together, attempt by attempt, and the attempts are counted. Whoever types the right code swings the door open and gets the reward; everybody who helped gets a share. A cracked vault makes the next one harder (more digits, more to choose from, digits that come twice), a vault that stayed shut makes it easier, so the game finds the level of your chat by itself, from three digits up to six. Likes add attempts, a gift shows one digit, but never more than half of them: no gift opens a vault by itself. You can lock a vault with a code of your own.

## Chat versus you: four in a row against everybody

![Chat versus you: chat votes for a column](docs/screenshots/game-versus.jpg)

Four in a row, your whole chat against you. While it is chat's turn, every viewer types the number of a column, and when the time is up the column with the most votes gets the disc. The clock only starts with the first vote, so the game never plays against an empty chat. Then it is your turn: one click in the dashboard or in the OBS dock. If you take too long the computer makes your move, and if you would rather watch, it plays the whole game for you, at three strengths. The score is kept from stream to stream, who begins changes with every game, and when chat wins, everybody who voted gets coins. A gift makes its sender's vote count three times; likes give chat more time to agree.

## Last Island: be where the others are not

![Last Island: the fullest island goes under](docs/screenshots/game-island.jpg)

A knock-out with one winner. Viewers join with a word, and then wave after wave comes: before each one, everybody who is still in picks an island by typing its letter, and nobody sees what the others picked. When the time is up, the fullest island goes under with everybody on it. The islands get fewer as the castaways do, and the last one standing wins; the last three earn coins. A lifebelt saves its owner once: a viewer's own likes earn one a game, a gift is one at once, and a big gift brings a viewer who is out back in, but never into the final. Where few viewers play, drifters fill the islands; they pick by chance and win no coins. You can send the wave early or pull the last one who went under back out.

## Nebula Drift: how much does chat dare?

![Nebula Drift: a fork with a safe short way and a dangerous long one](docs/screenshots/game-drift.jpg)

Chat steers one ship through a canyon of asteroids. Every few seconds it comes to a fork, and each of the two ways says what it is, how dangerous it is and how far it takes the ship: open space, an asteroid field, a dense belt, a nebula nobody can look into, a wormhole, a repair dock. The safe way is short and the long way is dangerous, and viewers vote with 1 or 2. A crash costs one of the hull's three plates; when the last one is gone, everybody who steered earns coins for the distance and the next flight starts. The distance record stays from stream to stream, and the canyon gets rougher the further the ship is. Likes charge a shield, a gift repairs a plate, a big gift is a jump past the next danger. With no votes the ship drifts where chance takes it, so the scene is alive in an empty chat too, and you can take the wheel for a fork.

## Gate Guard: five lanes and a gate to hold

![Gate Guard: defenders on the wall, creatures on the lanes](docs/screenshots/game-guard.jpg)

Viewers man a wall with five lanes while waves of creatures march on the gate. A viewer types 1 to 5 and their defender stands on that lane; it shoots by itself every few seconds, and every like of its viewer is a shot more. Imps are quick, goblins steady, ogres heavy, and every fifth wave brings a chief. Whatever reaches the gate damages it. A beaten wave pays the defenders who hit something; when the gate falls the game is over, and the number of waves held is the record to beat. The waves grow with your chat: each is about as strong as what the wall shot in the wave before, and a little stronger every time, so three viewers and three thousand both get a fight they lose in the end. A gift is a bomb on its sender's lane, a big gift a hero who holds that lane for half a minute.

## Star Drop: free drops, real prizes

![Star Drop: stars fall through bumpers into craters](docs/screenshots/game-stardrop.jpg)

A viewer types a number from 1 to 9 and their star drops from that chute. It bounces left or right off every row of bumpers and lands in one of nine craters worth coins. Where a star lands is mostly decided by where it was dropped, so the game is to look where the good craters are and to pick the chute above them, before the craters change places. One crater holds a jackpot that grows with every star; its lid is shut most of the time, so hitting it is rare, and a star that finds it shut rolls into the crater next door. Drops are free: nobody stakes coins, so nobody can lose any, and a waiting time between two stars keeps your coins in balance. Likes double every prize for half a minute, a gift is a golden star that counts double, and you can start a bonus round.

## Moon Pond: thirty creatures and an album that stays

![Moon Pond: floats on the water and fresh catches](docs/screenshots/game-pond.jpg)

The calm game for a long evening. A viewer types `cast` and their line is in the water; a while later something bites: mostly a common creature, now and then a rare one, and once in a long while the Moon Whale. Every catch is worth a few coins and goes into the viewer's album of thirty creatures, which stays from stream to stream; a viewer who types `album` sees theirs on the stream, and whoever has all thirty is a master of the pond. The weather changes every few minutes, and each weather brings other creatures to the surface, so an album cannot be filled in one evening. Likes call a feeding frenzy, a gift is golden bait for a rare catch. All thirty creatures are drawn by TikNova itself.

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

Everything you create stays on your computer, in one folder: `%LOCALAPPDATA%\TikNova` on Windows, `~/Library/Application Support/TikNova` on macOS, `~/.local/share/TikNova` on Linux. The app only talks to the services a feature needs: GitHub to look for updates, TikTok LIVE (through the EulerStream signing service), the text-to-speech voice services, the translation services (only when you use the translator or switch chat translation on), YouTube for song requests, and whatever you connect yourself (OBS, Discord, Minecraft, Streamer.bot, webhooks). The local server only answers the computer it runs on.

## What comes next

More full-page games that chat plays together with the streamer through messages, likes and gifts, built to run for hours. Fifteen are here: Titan Raid, Star Clash, Comet Run, Treasure Grid, Skyline, Brain Sprint, Nova Quiz, Best Guess, Vault, Chat versus you, Last Island, Nebula Drift, Gate Guard, Star Drop and Moon Pond. One of them runs at a time, and each is a scene of its own in OBS.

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
| `tiknova/arcade.py`, `templates/overlays/_game.html` | What every full-page game shares: its switches and sound settings, and the base of its page |
| `static/js/sfx.js`, `static/js/bosses.js` | The games' sound (every sound is synthesised, no audio files) and the Titans' drawings |
| `tiknova/translate.py` | Translator, live chat translation, answers in the viewer's language |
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
