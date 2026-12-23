# TikNova

Copyright (C) 2026 gamernova.net (Crypto90)

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License, version 3, as published by the Free Software Foundation.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

The full text of the licence is in the file [LICENSE](LICENSE) and at <https://www.gnu.org/licenses/agpl-3.0.html>. The source code is at <https://github.com/Crypto90/TikNova>.

## In plain words

- You may use TikNova for anything, including streams you earn money with.
- You may study the code, change it and pass it on.
- If you pass on a changed version, or let other people use a changed version over a network, you have to offer them your source code under this same licence.
- Using TikNova for your own stream, changed or not, obliges you to nothing: your viewers do not connect to it.

## The name and the icon

The licence covers the code, the overlays and the artwork drawn for them. It does not give anyone the right to use the name "TikNova", the name "gamernova.net" or the TikNova app icon (`static/icon.png`, `static/icon.ico`) for a product of their own (section 7(e) of the licence).

A changed version that you pass on or offer to others must carry another name and another icon, and must say clearly that it is based on TikNova and has been changed (section 7(c) of the licence). Writing "based on TikNova" and linking to this project is welcome.

## Components by others

TikNova is built on the work of others. Each component stays under its own licence:

| Component | Licence |
|---|---|
| TikTokLive | AGPL-3.0 with additional permissions for overlay tools, games and bots |
| obsws-python | GPL-3.0-only |
| pynput | LGPL-3.0 |
| edge-tts | LGPL-3.0-only and MIT |
| Flask, Flask-SQLAlchemy | BSD-3-Clause |
| Flask-SocketIO, SQLAlchemy, simple-websocket, jeepney, PyWinRT (winrt-…) | MIT |
| requests | Apache-2.0 |
| psutil, pywebview | BSD-3-Clause |
| yt-dlp | Unlicense |
| Pillow | MIT-CMU |
| pywhispercpp and whisper.cpp | MIT |
| NumPy | BSD-3-Clause |
| Socket.IO client, Matter.js, three.js, cannon-es | MIT |
| wavesurfer.js | BSD-3-Clause |
| Font Awesome Free | Icons CC BY 4.0, fonts SIL OFL 1.1, code MIT |
| Tailwind CSS (used to build the styles) | MIT |

The models of the 3D games (`static/models/`) are copied by `scripts/game_models.py` from kits in the public domain (CC0 1.0): for Station Shine, which was furnished with them before it had furniture of its own, from Kenney's "Space Station Kit" and "Space Kit" (kenney.nl). CC0 asks for no credit; the kits are named here so everybody can find them.

The recorded sounds of the games the streamer plays (`static/sounds/play/`) are made by `scripts/game_sounds.py` from recordings in the public domain (CC0 1.0): instruments of Versilian Studios' VSCO 2 Community Edition and VCSL, and the Freesound recordings #726317 "wind 6" by ZIP.Creates, #611669 "RATTLING CHAIN" by genel, #319418 "Small Water Spill" by Braleven, #470164 "33_Splash" by Atrius1, #353233 "Ship Bell Single Ring" by Sojan, #850556 "Aspiradora en alfombra" by Mariayolanda511, #482753 "R16-46-Vacuum Running" by craigsmith and #168861 "Bubble bursting, popping" by ianslattery. CC0 asks for no credit; they are named here so everybody can find them.

The speech model of the microphone buttons (Whisper small, MIT licence, by OpenAI, converted for whisper.cpp) is not part of TikNova. The app downloads it from Hugging Face when the streamer asks for it.

Gift pictures and profile pictures shown by the app come from TikTok at run time and belong to their owners. TikNova is not affiliated with TikTok or ByteDance.
