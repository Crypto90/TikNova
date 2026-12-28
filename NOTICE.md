# TikNova

Copyright (C) 2026 gamernova.net (Crypto90)

TikNova is free of charge. It is licensed under the [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) with an additional permission for creators. What counts is written in the file [LICENSE](LICENSE). The source code is at <https://github.com/Crypto90/TikNova>.

TikNova is given to you as it is, without any warranty.

## In plain words

- You may use TikNova for your streams and videos, including the ones you earn money with.
- You may study the code, change it and pass it on, changed or not, as long as nobody pays for it.
- You may not sell or rent out TikNova, its code, its overlays, its games or parts of them, and you may not put them into something that is sold.
- Whoever gets a copy from you, changed or not, also has to get the licence and the lines in it that begin with "Required Notice:". They name the original.
- Versions up to and including 2.2.6 were published under the GNU AGPL 3.0 and stay available under it.
- You would like to do something that is not allowed here? Ask: <https://gamernova.net>.

## The name and the icon

Nobody gets the right to use the name "TikNova", the name "gamernova.net" or the TikNova app icon (`static/icon.png`, `static/icon.ico`) for a product of their own. A changed version that you pass on must carry another name and another icon, and must say clearly that it is based on TikNova and has been changed.

## Components by others

TikNova is built on the work of others. Each component stays under its own licence, and TikNova's licence takes away nothing that it allows. The long texts are in the folder [licences](licences):

| Component | Licence |
|---|---|
| TikTokLive, TikTokLiveProto | AGPL-3.0 with an additional permission (section 18) for overlay tools, games and bots, which TikNova and VacuumAdventure use |
| What TikTokLive is built on: httpx, httpcore, websockets, protobuf, idna; pydantic, betterproto2, pyee, anyio, h11, attrs, six, websockets-proxy, ffmpy, EulerApiSdk (Copyright (c) 2025 EulerStream); python-socks, mashumaro, async-timeout; certifi; python-dateutil | BSD-3-Clause; MIT; Apache-2.0; MPL-2.0; Apache-2.0 and BSD-3-Clause |
| pynput | LGPL-3.0 |
| edge-tts | LGPL-3.0-only and MIT |
| Flask, Flask-SQLAlchemy | BSD-3-Clause |
| Flask-SocketIO, SQLAlchemy, simple-websocket, wsproto, jeepney, PyWinRT (winrt-…) | MIT |
| requests | Apache-2.0 |
| psutil, pywebview, Microsoft Edge WebView2 SDK (in the Windows download only) | BSD-3-Clause |
| yt-dlp | Unlicense |
| Pillow | MIT-CMU |
| Qt, Qt WebEngine and PySide6 (in the Linux download only) | LGPL-3.0; Qt WebEngine contains Chromium (BSD-3-Clause and [others](https://doc.qt.io/qt-6/qtwebengine-licensing.html)). They lie as separate files in the folder `_internal/PySide6` and may be replaced there. The parts of Qt that are only offered under the GPL are not among them (`scripts/linux_parts.py`) |
| QtPy (in the Linux download only) | MIT |
| pywhispercpp and whisper.cpp | MIT |
| NumPy | BSD-3-Clause |
| Socket.IO client, Matter.js, three.js, cannon-es | MIT |
| [SDL](https://libsdl.org) 3 (speaks with game controllers) | zlib |
| [AppImage runtime](https://github.com/AppImage/type2-runtime) (only at the beginning of `VacuumAdventure-Linux.AppImage`, which it opens) | MIT; it contains libfuse (LGPL-2.1), squashfuse (BSD-2-Clause), zstd (BSD-3-Clause), zlib and musl |
| [Inno Setup](https://jrsoftware.org/isinfo.php) (only in `VacuumAdventure-Windows-Setup.exe` and what removes the game again) | [Inno Setup License](https://jrsoftware.org/files/is/license.txt) |
| wavesurfer.js | BSD-3-Clause |
| Font Awesome Free | Icons CC BY 4.0, fonts SIL OFL 1.1, code MIT |
| Montserrat, cut down to the letters of the name VacuumAdventure (`static/fonts/`) | SIL OFL 1.1 |
| Tailwind CSS (used to build the styles) | MIT |

The models of the 3D games (`static/models/`) are copied by `scripts/game_models.py` from kits in the public domain (CC0 1.0): for Station Shine, which was furnished with them before it had furniture of its own, from Kenney's "Space Station Kit" and "Space Kit" (kenney.nl). CC0 asks for no credit; the kits are named here so everybody can find them.

The furniture, the plants, the surfaces and the light of VacuumAdventure (`static/models/home/`) are made by `scripts/game_places.py` from scans and models by Poly Haven (polyhaven.com), public domain (CC0 1.0). The names of the files are Poly Haven's own names, so each original can be found there. What is not in that folder (the robot, the sofa, the rug, the television, the grass, the dirt and more) is TikNova's own work.

The recorded sounds of the games the streamer plays (`static/sounds/play/`) are made by `scripts/game_sounds.py` from recordings in the public domain (CC0 1.0): instruments of Versilian Studios' VSCO 2 Community Edition and VCSL, and Freesound recordings, among them #245397 "Billiard Ball percussive hits" by Cymeon, #443066 "Pool_Table_Ball_Hit_Sink", #443067 "Pool_Table_Ball_Hit" and #443057 "Inside_Pool_Table" by AmberdeMeillon, #365525 "Potting snooker balls" by Caitlin_100, #204187 "pool_break" by reg7783, #726317 "wind 6" by ZIP.Creates, #611669 "RATTLING CHAIN" by genel, #319418 "Small Water Spill" by Braleven, #470164 "33_Splash" by Atrius1, #353233 "Ship Bell Single Ring" by Sojan, #850556 "Aspiradora en alfombra" by Mariayolanda511, #482753 "R16-46-Vacuum Running" by craigsmith, #168861 "Bubble bursting, popping" by ianslattery, #344593 "Slurpping_Straw" by kmyers1316, #323809 "CoinToJar.mp3" by jact878787, #380414 "Ding metallic drinking cup (bell)" by Mattwer3, #398734 "owl" by Anthousai, #405136 "Autumn leaves falling on forest floor" by Mjeno, #406646 "Blowing Out Candle_softer" by tlcolbe, #454064 "leaves dry straw brush put down slam" by kyles, #460241 "Tea cup set down 2" by TheHiraHira, #489037 "Coffee bean pour into pan 3" by ajwphotographic, #506526 "JumpIntoPuddle" by wildtofurkey, #513801 "mixing candies in dish and putting dish to table" by lartti, #563021 "Water Puddle Splash" by cookies+policy, #569286 "Stainless steel clatter" by EntoClash, #578792 "squish 1" by nomiqbomi, #594381 "Crumbling dry leaves" by Elandre01, #669621 "Rain on window" by Nickisawsome74, #679755 "Sitting on a sofa" by Froey_, #746365 "Southern Summer Evening Ambience with Crickets 4" by RyanKingArt, #764604 "Popcorn" by elricadavis, #822614 "BIRDSong_Garden Warbler" by JW_Audio and #856170 "Ominous Grandfather Clock Pendulum Ticking" by brktkrgll, and from OpenGameArt "Ambient Bird Sounds" by isaiah658, "Fireplace Sound loop" by PagDev and "40 CC0 water / splash / slime SFX" by rubberduck. CC0 asks for no credit; they are named here so everybody can find them.

The speech model of the microphone buttons (Whisper small, MIT licence, by OpenAI, converted for whisper.cpp) is not part of TikNova. The app downloads it from Hugging Face when the streamer asks for it.

Gift pictures and profile pictures shown by the app come from TikTok at run time and belong to their owners. TikNova is not affiliated with TikTok or ByteDance.
