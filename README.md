<div align="center">
  <img src="docs/banner.svg" alt="TikNova, the free companion for your TikTok LIVE, by gamernova.net" width="100%" />

  <br />

  **Alerts, overlays, games, text-to-speech, a chatbot and song requests for your TikTok LIVE.**<br />
  TikNova is free, and everything runs on your own computer. Only one of its games, VacuumAdventure, has extra levels you can buy.

  [Download](https://github.com/Crypto90/TikNova/releases) · [What it does](#what-it-does) · [Overlays](#38-overlays) · [The Arcade](#the-arcade-fifteen-games-your-chat-plays) · [3D Games](#3d-games-you-play-yourself) · [Run from source](#run-from-source) · [For developers](docs/event-api.md) · [Licence](#licence)
</div>

<br />

![The TikNova dashboard](docs/screenshots/dashboard-live.jpg)

## What it does

TikNova connects to your TikTok LIVE with nothing but your username (no TikTok password) and turns what happens there into things on your stream. All overlays are browser sources for OBS Studio, or link sources for TikTok LIVE Studio (choose it in the Overlays tab: LIVE Studio takes no links to localhost, so they get a name that leads to your own computer). You can try everything without being live: the app sends made-up gifts, follows and chat messages through the same pipeline as real ones.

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

**Only if:** the viewer is a follower, a Super Fan (subscriber), a Fan Club member from a level on, a moderator or one of the top gifters, has reached a level, or pays a price in viewer coins. With a pause between runs and a pause per viewer. If a rule somebody paid for could not do anything, the coins go back.

**Then:** show an alert (on one of eight alert screens), play a sound, speak a text, let the chatbot answer, give or take coins, move a goal, add timer time, spin the wheel, press keys in your game, switch an OBS scene or source, send a Discord message, call a webhook, run a Minecraft command, start a Streamer.bot action, count a win, start or end a poll or a game, run the timer, skip a song, or run several other rules, all of them or one at random. A gift rule can run once for every gift of a combo, so twenty roses press the key twenty times, up to a limit you set.

Every rule can also be started by a hotkey, from a Stream Deck button and from a dock inside OBS. On a Mac, allow TikNova in the System Settings under Privacy & Security: Input Monitoring to hear hotkeys, Accessibility to press keys.

## 38 overlays

![Goals, alerts, the Wheel of Fortune, the timer, top gifters, chat and Stream Buddies together](docs/screenshots/overlays-together.jpg)

Seven overlays as they look together on a stream. The backdrop stands in for your game or camera.

| Group | Overlays |
|---|---|
| Essentials | Alerts with sounds and speech, chat (with TikTok's badges beside the names, and translations if you like), activity feed, gift feed, goals, subtitles for your answers, song request player, next songs, answers to song requests |
| Labels | Leaderboards (top gifters, top likers, richest viewers, highest levels, Likeathon), last follower / gifter / comment / share / subscriber, counters, gift counters, top gift and longest streak, viewer count, now playing (game), social media rotator, "how to interact" tips, running banner |
| Interactive | Subathon timer, Wheel of Fortune, giveaway, coin jar, Stream Buddies, points and level-ups |
| Effects | Gift rain, gift fireworks, gift cannon, like fountain, chat reactions, weather, webcam frame |
| Games | Gift Battle, Coin Match, Win Goal, Points Drop, Penalty Battle, Chat Poll |

Each overlay has its options, a live preview, a link to copy and test buttons in the Overlays tab. Every picture in TikNova is its own artwork, drawn and animated for the app.

- **The options are remembered.** Paste the link of a source you already have in OBS into the link field of its card, and the card takes over its options.
- **Alerts in several scenes.** Sounds and speech play in one of them only, the one that is on stream. A window of your browser never takes them away from OBS.
- **Start TikNova before OBS.** If an overlay stays empty because OBS was first, press "Load empty overlays again" in the Overlays tab. Once OBS is set up under Integrations, TikNova does this by itself at every start.
- **After an update** the sources and docks in OBS load the new version by themselves within a few seconds. A 3D game waits until its round is over.

| | |
|---|---|
| ![The Overlays tab](docs/screenshots/dashboard-overlays.jpg) | ![The Games tab](docs/screenshots/dashboard-games.jpg) |
| **The Overlays tab.** Every overlay with its options, a live preview and the link for OBS. | **The Games tab.** The small games that run inside an overlay, each with its rules and a test button. |

## Talk with viewers in any language

![Chat messages with their translation under the original](docs/screenshots/dashboard-translation.jpg)

Viewers write in their language, you read it in yours: every message in another language gets its translation right under the original, which always stays. The arrow next to a message picks that viewer in the answer bar under the chat. You type in your language and press Enter, and TikNova says it in the viewer's language on stream and shows it as a subtitle. The chat stays in view the whole time. Typing mistakes are put right before your answer is translated and spoken, so one slipped letter does not turn into a strange sentence; names, gifts and links stay as you typed them, and one button switches it off.

**Speak instead of typing.** Hold the microphone button beside the field, say your answer, and let go: the words stand in the field, and Enter sends them. The same button is in the answer window, in the Translator (where Enter translates) and on the Text-to-Speech page (where Enter says it on stream). It listens for the language you have set as yours. The first time, TikNova asks before it downloads a speech model (Whisper small, 190 MB, from Hugging Face); after that your voice is turned into text on your computer, and the recording is sent nowhere. The model can be deleted again in the Settings. If the window of TikNova cannot use your microphone, open its address in your browser.

## The right hour for the people you want to reach

The World Clock tab answers two questions: what time is it over there, and when should I go live? Pick the countries you want to reach, up to twelve, and give the most important one a star. For each you see the time, what most people there are doing right now, and when their evening is in your own time. Below stand the best hours of today and of the next seven days for all of them together, as a coloured week and as a table. When two audiences have their evenings at opposite ends of the day, it says so.

This begins as a rule of thumb: many people watch between seven and ten in the evening, and earlier and longer on free days, which are not the same days in every country. TikNova also notes how many people watch in every hour you are live, and after a few streams your own numbers count as well. TikTok does not say from which country somebody watches; the languages of your chat are the best hint there is, and the tab shows them. The clocks can stand at the top of the Live page too.

## Your stream at a glance, with the music

The Live tab is made to stay open while you stream: activity and chat side by side, the numbers of this stream with the viewer who did most for each of them (gift coins, likes, messages, shares, time here), and the music. The likes of each viewer are one row that counts up, people who join are gathered, and the activity can be filtered to gifts, followers, shares or subscribers. While a match runs, a bar shows both sides with their points, their best helpers and the time that is left. The chat can be searched right there, older streams included. A press on a number opens the ranking, a press on the gifts lists every single one, by viewer and by kind too. A press on the viewers shows who is here now, as far as TikTok lets anybody know: everyone who joined, wrote, liked or sent something in the last five minutes, the ones TikTok itself lists, and below them who was here recently. Test events open from a button at the top, and so do your past streams: when each one was, its numbers and who gave the most, with a text to copy for a thank-you post.

- **Your picture beside your chat.** Press **Preview** at the top for a card with your stream. With OBS it shows a scene, tall, wide or both, as a few pictures a second, on every system. In TikNova's own window on Windows it can also show TikTok's page of your LIVE as your viewers see it, or the phone preview of TikTok LIVE Studio, and **To LIVE Studio** or **To OBS** (F9) takes you to that program and back. This part for Windows is new and has not been tried with the real LIVE Studio yet. [What each of them shows, what is not known yet, and what to do when there is no picture](docs/live-preview.md).
- **What has to go, goes.** Next to every chat message, here, in the Chat Log and in the chat dock, one button takes it off the stream, together with its speech and its alert. Another ignores the viewer altogether: nothing of theirs is shown, read or counted any more, and they leave the rankings and an open giveaway. A message a moderator deletes on TikTok leaves the stream as well.
- **Song requests** with everything a player needs: search, play now, up next, a jump to any place in the song, volume.
- **No OBS needed for them.** While the song player is open in OBS, it plays the requests on your stream. When it is not, TikNova plays them on the computer it runs on. So you can stream from your phone and let the songs come out of your speakers.
- **Spotify beside it.** When the Spotify app runs on the same computer, TikNova shows what it plays and controls it, without a login. It pauses for a request and goes on afterwards. If you like, a request waits until the song that is playing is over. The song player shows the title on your stream at every change of songs, your own ones in Spotify included, unless you switch that off. On Windows and macOS you can also search Spotify, see what comes next and play any of it now, open your playlists and let requests play in Spotify; that needs Spotify 1.3 or newer. On Linux, paste a link to a song or search in Spotify itself. Mind that Spotify's music is licensed for private listening, not for live streams.
- **A history** of every song that was played, with who asked for it and when it started.

## A second screen: your phone or tablet

One monitor, and the game fills it? Put a phone or a tablet beside you. Open **Phone & Tablet** in the dashboard, switch it on and scan the QR code. No app has to be installed, and nothing goes over the internet: the page comes from your computer, through your own Wi-Fi.

![The Companion on a tablet](docs/screenshots/companion-tablet.jpg)

- **Made for fingers.** Live figures, the match that runs with points and time, chat with translation and answers, activity, the gifts and new followers of the stream as lists, music, your own rules as big buttons, timer, giveaway, wheel, the games with their next level and their gift presets, the translator, text-to-speech and the world clock. Upright a phone shows one area at a time, sideways and on a tablet two or three stand side by side, and you say which.
- **Only what it needs.** A device is let in with a code that works once, and you can throw it out at any time. Stream key, passwords and files cannot be reached from it, and of the settings only the few its pages show. It is off until you switch it on.

[How to connect a device, and what to do if it does not get through](docs/companion.md).

## Speech, a chatbot and song requests

| | |
|---|---|
| ![The text-to-speech tab](docs/screenshots/dashboard-tts.jpg) | ![The chatbot tab](docs/screenshots/dashboard-chatbot.jpg) |
| **Text-to-speech.** More than 300 voices in over 70 languages, all free. You decide who may use it, what a message costs in coins, how fast and how high it speaks, and which viewer gets a voice of their own. A word filter keeps it clean, also of words spelled in disguise, and a log says why a message stayed silent. "Skip this one" and "Stop all speech" are one press away, in the Controls dock too, and a viewer whose message could not be spoken gets the coins back. | **Chatbot.** Your own commands with placeholders (a viewer's coins, level and rank, the song that plays …), pauses and prices. Answers appear in the chat overlay and can be spoken. |

**Song requests.** Viewers write `!sr song name` or paste a YouTube or Spotify link. There are limits per viewer, a longest song, a price in coins, `!revoke` to take a request back and `!skip` for moderators, with a player overlay, a history and charts. You can block a song, words in titles and single viewers. The chatbot says why a request was refused, and the coins come back for a song nobody heard. Two overlays show your viewers more, if you want them to: "Next Songs" lists what plays now, what comes next and who asked for it, how many songs are waiting and how to request one, and it follows every change, also of the songs you play in Spotify. "Song Request Answers" tells a viewer that the song is in the queue, at which place and in about how many minutes it plays, or why it was not added. Both wear the design of the player, or one of their own: a record player, a cassette, a neon sign, a jukebox, a chalkboard, a comic and eleven more, all drawn for TikNova, next to simple cards in many colours. You see them move in the Song Requests tab before you choose, and a click changes them on the stream without a new link. The chatbot can confirm a song too, and says it out loud if it may speak.

## Viewer coins, goals, the timer and the Wheel of Fortune

| | |
|---|---|
| ![Viewers and their coins](docs/screenshots/dashboard-viewers.jpg) | ![Goals](docs/screenshots/dashboard-goals.jpg) |
| **Viewer coins and levels.** Viewers earn your own currency by watching, chatting, liking, following, sharing and gifting, rise through levels, and pass coins on with `!send 50 @name`, where the name is the TikTok username or the one shown on stream. Viewers from test events are marked and can be removed with one click, and so can any single viewer. Coins pay for chat commands, speech, song requests and rules. | **Goals.** Progress bars that fill by themselves: followers, likes, gift coins, shares, subscribers, viewers or earned coins. A goal can run one of your rules when it is reached, and go on from stream to stream or start from zero in every one. |
| ![The subathon timer](docs/screenshots/dashboard-timer.jpg) | ![The Wheel of Fortune](docs/screenshots/dashboard-wheel.jpg) |
| **Subathon timer.** It grows with gifts, follows, likes and messages, by as much as you set for each, with a boost for a happy hour and a rule to run when it reaches zero. | **Wheel of Fortune.** Your own segments, each with its chance. A segment can pay out coins or run any rule, which turns it into a wheel of actions. The server picks the winner, so every screen shows the same spin. Spins that wait are kept over a restart and can be cleared; viewers who paid with coins get them back. |

![The Wheel of Fortune in its five looks](docs/screenshots/overlay-wheel-looks.jpg)

The wheel comes in five looks: Gold, Neon, Candy, Wood and Minimal.

## Giveaways: type a word to win

![A giveaway on stream: the pool as a galaxy, the draw, and the winners](docs/screenshots/overlay-giveaway.jpg)

You say what there is to win and which word to type; whoever types it is in, once. The pool is a galaxy on your stream: every entrant is a star in it, with their name next to it while the pool is small, and brighter for more tickets. When the entries close, by countdown, by hand or because the giveaway is full, TikNova draws the winners, and every screen shows the same ones: the galaxy spins up, the stars go dark wave by wave, and the last one bursts into the winner. That looks the same with twenty entrants and with thousands. A winner writes in chat within a time you set, or somebody else is drawn by itself.

![The Giveaway tab](docs/screenshots/dashboard-giveaway.jpg)

- **Who may enter:** everyone, followers or subscribers; from a level or a watch time on; without your moderators, blocked names or the winners of the last giveaways, if you wish; for free or for a price in viewer coins.
- **Chances:** one ticket each. Extra tickets for subscribers, followers, levels or likes are yours to allow, with a cap for one viewer. Tickets for gift coins exist too, but stay off until you switch them on: paying for a chance to win is a lottery in many countries, and TikTok has rules of its own.
- **Afterwards:** a prize in viewer coins is paid out by itself, a rule can run for every winner, and the history remembers who won what, with a tick for "handed over" and a file to save.
- **Running it:** from the dashboard, the dock in OBS, a rule (and with it a hotkey or a Stream Deck button), or by your moderators with `!giveaway open`, `close` and `draw`. The chatbot announces it, reminds chat and calls the winners. Presets keep the settings of a giveaway you repeat. The clocks wait while TikTok is not connected, so nobody loses a prize because of a lost connection.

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

Full 3D games where you are the player and your viewers are not: they help you or get in your way, with gifts, and you choose which gift does what: with one press on a preset, or gift by gift by its picture. Each game is a handful of places built in detail, runs in a window of its own that you can make as big as you like (or fullscreen) and that opens again where you left it, as big as it was, and has an auto mode for when you want to talk to chat. Every place keeps your fastest round and has three stars to earn, and at the end of a round your chat votes where it goes next. If you stream to TikTok and Twitch at once, the game shows [a tall and a wide picture of itself](docs/3d-games.md#two-streams-at-once) at the same time, each in a window of its own. Few games, each of them polished: [the 3D games page](docs/3d-games.md) describes them.

**Your chat while you play.** In TikNova's own window on Windows a thin bar can lie over a 3D game and show you your live time, viewers, coins, large gifts, the match and the last lines of the chat. F8 slides TikNova in beside the game, with the chat to answer, while the automatic mode drives on; F8 again, and you play on. Your viewers see neither of the two. It is off until you switch it on, it is new, and it has not been tried with the real LIVE Studio yet. [How it works, and where it must stay off](docs/3d-games.md#the-stream-bar-and-the-control-panel).

![Station Shine](docs/screenshots/game-shine-deck.jpg)

**Station Shine.** You ride a polisher pod across the glass decks of a space station: eleven of them, from a lagoon and an ice cave to a crystal mine and a disco, another one every shift. Where your brushes pass, the dusty floor turns into a mirror that reflects the stars. Service drones with your viewers' names help; meteor dust, a crawling slime blob, jammed brushes and power cuts make trouble. Dust is real material: gift after gift it heaps up into mounds the pod has to dig through, and slime gathers into sticky puddles. Viewers who tap fill your tap power, and every hundred likes send a drone of their own. It is a calm game with soft, recorded sounds, until the gifts come: they drive the station up until the gravity goes out.

![VacuumAdventure](docs/screenshots/game-home-garden.jpg)

**VacuumAdventure.** You drive a classic round robot through more than forty real places: a living room on the evening after film night, a garden full of flowers that it mows lane by lane, a supermarket, a pirate ship under gold coins, the moon, a dungeon under slime. Cushions, cans and apples have weight and roll away when you push them; the day goes by while you work, and every place has its own dirt, its own music and its own helpers and troubles. Calm to play and to watch, until enough gifts turn the robot into a small tornado. Living room and garden are free, [the other levels can be bought](docs/3d-games.md#levels). It is also there as [a game of its own](https://github.com/Crypto90/VacuumAdventure), without TikNova, for Windows, macOS, Linux and Android.

## Also inside

- **Gift catalogue** with picture and price of TikTok's gifts and of every gift your stream has seen. Wherever TikNova wants to know a gift (a rule, the timer, the Gift Battle, a game), you choose it there by its picture
- **Sound library** with a soundboard, alert pictures, GIFs and clips
- **Your language**: the app and the docks for OBS come in 26 languages (Settings > Language; it follows your computer's language until you choose). English is the original; the others were translated by machine and read through text by text, but not yet by native speakers, so please tell us if something reads wrong. Overlays, games and the chatbot can speak another language than the app: choose it under "Language on the stream". What you typed yourself stays as it is
- **Profiles**: keep several setups side by side and switch with one click, and go back just as easily; save a setup into a file to keep it or to share it. The file holds no logins, no webhook addresses, no sounds or pictures, and no coins or levels of viewers, and a file from somebody else shows what it would do outside TikNova before you load it. For a full backup, close TikNova and copy the data folder (Settings shows where it is). Never send that folder to anybody: it holds your logins
- **Translator** for anything else you want to say, with read-aloud in a voice of that language, and a TikTok stream key generator through Streamlabs
- **For developers**: a plain [event feed and remote control links](docs/event-api.md)

## Install

Download the build for your system from the [releases page](https://github.com/Crypto90/TikNova/releases) and start it. Enter your TikTok username, open the Overlays tab and copy the links into OBS.

| System | File |
|---|---|
| Windows 10 and 11 | `TikNova-Windows.zip` |
| macOS (Apple silicon) | `TikNova-macOS.zip` |
| macOS (Intel) | `TikNova-macOS-Intel.zip` |
| Linux | `TikNova-Linux.tar.gz` |

### Starting TikNova for the first time

The downloads are not signed yet, so Windows and macOS ask once whether you trust the app.

- **Windows 10 and 11:** unpack `TikNova-Windows.zip` and start `TikNova.exe`. If a blue window says "Windows protected your PC", choose **More info**, then **Run anyway**.
- **macOS:** unpack the download (`TikNova-macOS.zip` for Apple silicon, `TikNova-macOS-Intel.zip` for Intel) and move **TikNova** into your Applications folder. Start it once; macOS refuses. Open System Settings > **Privacy & Security**, scroll down and choose **Open Anyway**. On macOS 14 and older you can also right-click the app and choose **Open**.
- **Linux:** unpack `TikNova-Linux.tar.gz` and start `TikNova` inside the folder. It is made for Ubuntu 22.04, Linux Mint 21, Debian 12, Fedora 36 and everything newer. TikNova opens in a window of its own; closing it ends TikNova. Where no window can be opened, the dashboard opens in your browser; then close the app with Settings > Quit TikNova.

A virus scanner may be suspicious of an unsigned app that can press keys for you. To see that your download is the published one, compare its checksum with the `.sha256` file next to it: `certutil -hashfile TikNova-Windows.zip SHA256` on Windows, `shasum -a 256` and the file name on macOS and Linux.

**Updates.** TikNova looks for a newer version when it starts and every six hours. When there is one, it shows what is new and installs it with one click: it downloads the release, compares it with the published checksum, tries out whether the new version runs on your computer, replaces itself and restarts. Your settings stay as they are, and overlays in OBS reconnect by themselves. You can switch the check off under Settings.

## Run from source

You need Python 3.10 or newer.

```bash
git clone https://github.com/Crypto90/TikNova.git
cd TikNova
./run.sh          # macOS and Linux
run.bat           # Windows
```

The first start creates a Python environment and installs the packages; after a `git pull` that needs others, the next start installs those. For game controllers run `python scripts/fetch_sdl.py` once with that environment: it fetches [SDL](https://libsdl.org), which the downloads have inside (on Linux it builds it: `sudo apt install cmake libudev-dev`). `python app.py --no-window` runs only the local server; you then open the dashboard in your browser.

On Linux the window comes with Qt WebEngine, which is among the requirements. On some systems Qt wants one more package, on Debian, Ubuntu and Mint it is `sudo apt install libxcb-cursor0`. A very slim desktop may lack `libwayland-server0` as well; GNOME and KDE bring it. Where Qt cannot open a window, TikNova uses the window of an installed Chrome, Chromium, Edge or Brave, without tabs and address bar.

| Option | Meaning |
|---|---|
| `--no-window` | Do not open the app window; look at the dashboard in a browser instead |
| `--check-window` | Only find out whether TikNova can open its own window here (Linux) |
| `--port 5000` | Port to serve on. Without it TikNova uses 5000, or the next free port, and remembers it |
| `--data-dir path` | Keep the database and files in this folder instead of the user's app data folder |
| `--self-test` | Only check whether every part of TikNova can run on this computer, and say so |

## Where your data lives

Everything you create stays on your computer, in one folder: `%LOCALAPPDATA%\TikNova` on Windows, `~/Library/Application Support/TikNova` on macOS, `~/.local/share/TikNova` on Linux. The app only talks to the services a feature needs: GitHub to look for updates, gamernova.net for the levels of VacuumAdventure (when you look at them in the dashboard or have bought some), vacuumadventure.com for the names, descriptions and pictures of its newer levels (when you look at the levels or have bought some) and for the film and the large pictures of a level (when the mouse rests on it or you open it), TikTok LIVE (the EulerStream service signs the connection and gets to know the number of the LIVE for that), the text-to-speech voice services, the translation services (only when you use the translator, answer a viewer or switch chat translation on; if they cannot check the spelling of an answer, LanguageTool is asked), YouTube for song requests, Spotify's public page of a song when somebody requests a Spotify link and Spotify's picture server for covers, Steam's picture server for the "now playing" overlay when a Steam game runs, Streamlabs when you use the Stream Key tab, and whatever you connect yourself (OBS, Discord, Minecraft, Streamer.bot, webhooks). The local server only answers the computer it runs on, unless you switch on the [Companion](docs/companion.md): then devices you have let in reach a small part of it from your own network.

Chat messages and events are kept until you clear them or say under Settings how long they may stay.

## Questions and problems

Something does not work, or you miss something? Choose **Report a problem** under Settings or App Logs: it opens a form on GitHub with your version and system filled in ([all reports](https://github.com/Crypto90/TikNova/issues)). The App Logs tab is the first place to look; a few lines from it help a lot, but read them before you send them, because names of viewers can be in them.

## What comes next

More full-page games that chat plays together with the streamer through messages, likes and gifts, built to run for hours. Fifteen are here; [the Arcade page](docs/arcade.md) describes each of them.

## Develop

```bash
./venv/bin/pip install -r requirements-dev.txt
./venv/bin/python -m pytest tests          # the test suite
npm install && npm run build:css           # after changing classes in templates
```

**Every page in a browser.** `tests/browser_check.js` opens every tab and every overlay, sends every kind of event and every gift effect, and fails on any error a page reports. GitHub runs it with every push; here it needs `npm install --no-save playwright && npx playwright install chromium` once, then `TIKNOVA_BROWSER_TESTS=required ./venv/bin/python -m pytest tests/test_browser.py`.

**Packages.** `requirements.in` and `requirements-dev.in` say by hand which Python packages TikNova needs. `requirements.txt` and `requirements-dev.txt` are made from them: the exact version of every package with its checksum, for Windows, macOS and Linux. Releases are built from these and nothing else. Once a week Dependabot opens one pull request that raises them (`.github/dependabot.yml`); merge it when its tests are green, because TikTok and YouTube change and an old TikTokLive or yt-dlp stops working. By hand: `python scripts/pin_packages.py --upgrade`, which needs [uv](https://docs.astral.sh/uv/).

How the code is laid out:

| Path | Content |
|---|---|
| `app.py` | Launcher: starts the server and the window |
| `tiknova/core.py` | Flask app, database models, settings, local-only access |
| `tiknova/engine.py` | The event pipeline every TikTok event passes through, and the simulator |
| `tiknova/tiktok.py` | Connection to TikTok LIVE with reconnect; `tests/fake_tiktok.py` stands in for TikTok in the tests |
| `tiknova/room.py` | What TikNova remembers about the stream it is in (counted messages, open gift combos, the numbers), so a dropped connection, a restart or an update does not lose or double anything |
| `tiknova/streams.py` | The streams so far, with their numbers and who did the most |
| `tiknova/worldclock.py` | The audiences a streamer wants to reach, and how many people watched in which hour (`static/js/worldclock.js` does the arithmetic) |
| `tiknova/matches.py` | The match on the Live page: both sides, their points and helpers, and the clock |
| `tiknova/moderation.py` | What has to go from the stream: chat lines, speech, ignored viewers |
| `tiknova/backup.py` | Profiles and setup files |
| `tiknova/actions.py` | Rules: matching, conditions, cooldowns, actions |
| `tiknova/*.py` | One module per feature (timer, wheel, goals, games, economy, tts, chatbot, songs, hotkeys, remote …) |
| `tiknova/titan.py`, `templates/overlays/titan.html` | Titan Raid, the first full-page game: the rules on the server, the page that shows them |
| `tiknova/clash.py`, `templates/overlays/clash.html` | Star Clash, the second one |
| `tiknova/comet.py`, `templates/overlays/comet.html` | Comet Run, the third one |
| `tiknova/treasure.py`, `templates/overlays/treasure.html` | Treasure Grid, the fourth one |
| `tiknova/skyline.py`, `templates/overlays/skyline.html` | Skyline, the fifth one |
| `tiknova/rounds.py`, `templates/overlays/_round.html` | What the quiz games share: rounds of questions, the scoring, the meter that likes fill, the podium |
| `tiknova/sprint.py`, `templates/overlays/sprint.html` | Brain Sprint: 27 kinds of task without words, all made by chance |
| `tiknova/quiz.py`, `templates/overlays/quiz.html`, `static/quiz/` | Nova Quiz: questions made from a library of facts; `scripts/quiz_build.py` builds the library from Wikidata, `scripts/quiz_corrections.py` holds what is corrected by hand (`scripts/quiz_build.py --correct` applies it without the internet) |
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
| `static/js/gift_sets.js`, `static/js/dashboard/giftsets.js`, `templates/dashboard/_gifts.html` | The presets for the gifts in these games, and the card "Gifts" that shows them |
| `tiknova/giftsets.py`, `static/js/companion/giftsets.js` | A preset chosen on the phone: the same rules on the server, because a phone names a preset and never sends gifts |
| `tiknova/shine.py`, `templates/overlays/shine.html`, `static/js/games/shine.js` | Station Shine, the first 3D game: the station, the pod, the dust and all that moves; its eleven decks are in `static/js/games/shine_decks.js` and `shine_decks_more.js` |
| `tiknova/home.py`, `templates/overlays/home.html`, `static/js/games/home.js` | VacuumAdventure, the second 3D game: the round, the gifts, the camera. A place is a file of its own (`home_living.js`, `home_garden.js`), built from what the other `home_*.js` files hold: floors and rugs, grass, dirt, the sky, the robot |
| `tiknova/levels.py`, `tiknova/levels_info.py`, `scripts/home_levels.py` | The levels of VacuumAdventure that are sold: codes, membership, downloads, and the script that packs them. The levels themselves are not in this repository |
| `tiknova/gamepad.py`, `tiknova/pads.py`, `static/js/pad.js` | Game controllers: a small process of its own that speaks with them through SDL, its line to the pages, and what a page makes of it. `home_feel.js`, `home_touch.js` and `shine_feel.js` say how each game and every one of its levels feels; `tests/made_up_pad.py` plugs in controllers that do not exist |
| `templates/overlays/_world.html` | The page every 3D game shares: the seat, the loading screen, the panels, the change from one round to the next |
| `static/js/play3d.js`, `static/vendor/three/` | The 3D games' tool box (a floor of dirt that is real material, driving with collisions, way-finding, grains in the air) and the three.js library it stands on |
| `tiknova/play.py` | Opens a game the streamer plays in a window of its own, in the app or in the browser |
| `tiknova/pictures.py`, `static/js/pictures.js`, `tiknova/picturewindow.py` | A tall picture for TikTok and a wide one for Twitch from one running 3D game: what the streamer has set, how one drawing becomes several pictures, and their windows on Mac and Linux. VacuumAdventure as a game of its own uses them as well |
| `vacuumadventure.py`, `tiknova/alone.py`, `tiknova/audience.py`, `tiknova/program.py`, `static/js/alone/`, `static/js/played.js` | VacuumAdventure as [a game of its own](https://github.com/Crypto90/VacuumAdventure), without TikNova: its launcher, its small server, the viewers of TikTok and Twitch, its start screen, and the rules of the 3D games in the page itself |
| `scripts/build_desktop.py`, `scripts/game_repository.py`, `desktop/`, `.github/workflows/vacuumadventure.yml` | The downloads of that game and the repository they are published in: an installer and a ZIP for Windows, a disk image and a ZIP for macOS, AppImage, .deb, .rpm and .tar.gz for Linux. Each one updates itself (`tiknova/updater.py`), which `scripts/rehearse_update.py` tries out |
| `mobile/android/`, `scripts/phone.py`, `scripts/build_apk.py`, `static/js/alone/phone.js` | The same game on Android phones, tablets and TVs: a small shell in Java, the script that puts the pages together, the one that builds the APK, and what the page does there instead of the server |
| `tiknova/gamewindow.py`, `windows/GameWindow.cs`, `scripts/build_game_windows.py` | On Windows that window is a program with the name of the game, so a streaming program that captures it never takes the dashboard for it |
| `tiknova/preview.py`, `static/js/dashboard/preview.js` | The card "Preview" on the Live page and the switch to LIVE Studio or OBS: the state the page shows, where the picture may lie, the pictures of OBS |
| `tiknova/previewwindow.py`, `windows/PreviewWindow.cs` | The Windows part of it, a program of its own: the window with the picture that lies over the card, TikTok's page without sound, F9 and the way back |
| `tiknova/cockpit.py`, `templates/streambar.html`, `static/js/dashboard/cockpit.js` | What only the streamer sees while she plays: the bar over a 3D game, and the control panel that F8 lays beside it, which is the Live page in another shape |
| `tiknova/panelwindow.py`, `static/js/drive.js` | The Windows part of the panel (TikNova's window over the game and back to where it was, left out of every recording), and what a game does while its automatic mode is lent |
| `tiknova/arcade.py`, `templates/overlays/_game.html` | What every full-page game shares: its switches and sound settings, and the base of its page |
| `static/js/sfx.js`, `static/js/bosses.js` | The games' sound (synthesised for the older games, recorded for the games the streamer plays) and the Titans' drawings |
| `static/models/`, `scripts/game_models.py`, `scripts/game_places.py` | The models, surfaces and light of the 3D games, made small from public-domain originals |
| `static/sounds/play/`, `scripts/game_sounds.py` | The recorded sounds: real instruments and effects from public-domain recordings, and the script that renders them |
| `tiknova/translate.py` | Translator, live chat translation, answers in the viewer's language |
| `tiknova/dictation.py` | The microphone buttons: the one download of the speech model, and the helper process that writes down what was said (`dictation_worker.py`) |
| `tiknova/spelling.py` | Typing mistakes in what the streamer writes, put right before it is translated and spoken |
| `tiknova/music.py`, `templates/widget.html`, `static/js/dashboard/music.js` | Who is heard: the player in OBS, the unseen one in the dashboard or the Spotify app, and the controls for all three |
| `tiknova/spotify.py` | The Spotify app on this computer, through the media controls of Windows, AppleScript, MPRIS and Spotify's own `spotify_cli`; `tests/fake_spotify.py` stands in for it in the tests |
| `tiknova/updater.py`, `tiknova/install.py` | Looks for a newer release, tries it out and installs it; what a streamer keeps in the program's folder moves along |
| `tiknova/signature.py`, `scripts/sign_release.py` | Signed updates, [ready to be switched on](docs/signing.md) |
| `tiknova/logbook.py` | How long chat and events are kept, and giving the disk its space back |
| `tiknova/i18n.py`, `static/i18n/` | The app in other languages: one file per language, keyed by the English text |
| `scripts/i18n_build.py` | Collects every text of the app and fills the language files (corrections: `scripts/i18n_glossary.json`) |
| `tiknova/companion.py`, `templates/companion.html`, `static/js/companion/` | The Companion for phone and tablet: a second listener in the local network with a list of what a device may do, the code that lets one in, and its page; `tiknova/qr.py` draws the code |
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

To release a version: set `VERSION` in `tiknova/core.py`, write the notes into `docs/releases/v<version>.md` (they appear on the release page and in the app's update dialog), and push a tag like `v2.0.1`. GitHub then opens every page in a browser and builds the app for Windows, macOS and Linux. Each build has to load every part of the app, start, and update itself once (`scripts/rehearse_update.py`); only if all of them pass are the downloads and their checksums published, with the steps for a first start (`docs/first-start.md`) under the notes (`.github/workflows/build.yml`). "Run workflow" on the Actions page tries all of that without publishing anything. Installed copies find the new release by themselves.

## Licence

TikNova is free of charge, and its source code is open to read. What is sold are extra levels of the game VacuumAdventure; they are not in this repository and have [terms of their own](LICENSE). The [licence](LICENSE) is the [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) with an additional permission for creators:

- Use it for your streams and videos, also when you earn money with them.
- Study it, change it and pass it on, and name the original when you do.
- Don't sell it: not the app, not its code, not its games, and no parts of them.

Versions up to 2.2.6 were published under the GNU AGPL 3.0 and stay available under it. The name TikNova and the app icon belong to this project: a changed version needs its own name and icon. The details, and the licences of the components TikNova is built on, are in [NOTICE.md](NOTICE.md).

---

<div align="center">Made by <a href="https://gamernova.net">gamernova.net</a> for TikTok creators.</div>
