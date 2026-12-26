# The Companion: TikNova on your phone or tablet

If you stream with one monitor, the game fills it, and the dashboard is hidden behind it. The Companion puts TikNova on a phone or tablet that stands beside you. No app has to be installed: the device opens a page in its browser, from your computer, through your own Wi-Fi.

![The Companion on a tablet](screenshots/companion-tablet.jpg)

## Connect a device

1. Open **Phone & Tablet** in the dashboard, read what switching on means, and press **Switch on**. Windows may ask whether TikNova may be reached in your network: tick private networks and allow it.
2. Scan the QR code with the camera of the phone or tablet and open the link. Or open the address that is shown and type the code.
3. That is all. The device stays connected, also after a restart of TikNova or of the device.

A code lets in one device and is good for five minutes. The list beside it shows every device with the time of its last use; **Remove** throws it out at once, even while it is connected.

## What is on it

| Area | What you see and do there |
|---|---|
| Live | The match that runs, with both sides, their points, the time left and when points count more. Viewers, likes, coins, followers, gifts, the time on air, whether TikTok is connected, the timer and your goals. Below them: who gave, liked, wrote or shared most in this stream, and who is here now |
| Chat | Every message with its translation. Touch one to answer in the viewer's language or in another one, to have it read aloud on your stream, to take it off the stream or to ignore the viewer. Or say something to everyone. Three switches decide what happens to an answer: typing mistakes corrected, read out, shown as a subtitle. The button beside the field shows the translation before anybody hears it. You can also search the chat, read older messages, write something as the bot, and take back a viewer you ignored |
| Activity | Gifts, follows, shares, subscribers and what the wheel landed on, one after another. Joins and likes, too, if you want them |
| Music | What plays, pause, skip, volume, the place in the song, the requests that wait, a search, the songs that were played, and Spotify if it runs on the computer: with `spotify_cli` also its search, its queue and your playlists. “What your viewers see” holds the switches for the overlays “Next Songs” and “Song Request Answers”, whether the chatbot answers requests, and the design of the player and both overlays |
| Controls | Your own rules as big buttons, stop speech, the timer, your goals, the giveaway from opening it to the winner who answers or is drawn again, the Wheel of Fortune, the small games with their results, and the buttons of the Arcade game that is running. In the quiz games you can show the answer, drop a question or ask one of your own |
| Games | Start VacuumAdventure, Station Shine or an Arcade game on the computer, see how far the round is, start it over, and choose the level that comes next or a random tour. Choose with one touch which gift preset VacuumAdventure, Station Shine and Lamplighter use, a ready one or one of your own. It counts for all three or only for this game, as "For all games" is set on the computer, where presets are also made and changed |
| Translator | Type, translate, and say it on stream in one touch, in the voice you choose for that language. Below it: your own language, the translation of the chat, and what happens to answers |
| Text-to-Speech | Switch reading the chat on and off, skip or stop speech, say something yourself, choose voice and volume, and who is read aloud |
| World Clock | What time it is for the audiences you want to reach, when to go live for them, and countries to add or remove. The clocks also stand in the area Live |

Upright, a phone shows one area at a time, with a bar at the bottom. **More** in that bar holds the areas that have no place of their own there. Sideways, and on a tablet, two or three areas stand side by side. Touch the name of an area to put another one in its place; every device remembers its own choice.

Speech is heard on your stream, from the computer. The phone or tablet itself stays silent.

What cannot be taken back (resetting the timer, clearing the chat or the queue, ending a round, drawing a winner) asks a second time.

## The screen stays on

From your first touch the page keeps the screen on, without a sound. Browsers have a proper way to do this, but only for pages that come over https, and a page from the computer next door does not. So the Companion plays a film without a picture behind everything, which most devices take as a reason to stay awake. If yours goes dark all the same, its own settings always help:

- **iPhone, iPad:** Settings, Display & Brightness, Auto-Lock, Never
- **Android:** Settings, Display, Screen timeout, the longest time

Keep the device on its charger while you stream. The three dots at the top right say whether the screen is being kept on.

## The device does not get through

- **The same network.** Phone and computer have to be in the same one. Mobile data does not work, and neither does a guest Wi-Fi.
- **VPN.** Switch it off on both, or allow it to reach the local network.
- **Separated devices.** Some routers keep all Wi-Fi devices apart (AP isolation, client isolation). That has to be off.
- **Firewall, Windows.** Windows Security, Firewall & network protection, Allow an app through firewall: TikNova needs a tick at private networks. If your network is set to public, change it to private under Settings, Network & internet.
- **Firewall, macOS.** System Settings, Network, Firewall, Options: TikNova has to be allowed to accept incoming connections.
- **Firewall, Linux.** Open the port the dashboard shows, for your own network.
- **Several networks.** If the computer is in more than one, the dashboard lets you choose the address. Choose another one and scan again.
- **http, not https.** Some browsers change the address by themselves. Type it in again with http.
- **A new address.** Routers sometimes give the computer another address. The Companion goes along by itself, but the device cannot know the new one: scan a new code. Most routers can give the computer an address that stays.

## What a device can do, and what it cannot

TikNova holds your stream key and your logins, so the Companion does not simply open the dashboard to the network. It answers at an address and a port of its own, off until you switch it on, and it knows a list of things a device may do. Whatever is not on that list is refused:

- no stream key, no passwords, no tokens, no files, no logs, no dashboard
- of the settings only the few you see on its pages, such as languages, voice, volume, the clocks, which gift preset your games use and the design of the songs. A single gift cannot be changed there. Your filtered words, your prices and who may not use speech or request songs are neither shown nor changed there. You can ignore a viewer and block a song from the phone, and take back an ignored viewer; allowing a blocked song again is up to the computer
- no sound files, no coins to hand to a viewer, and none of the messages the dashboard shows by itself. A giveaway or a quiz you run from the phone pays its winners what you have set on the computer
- no rule can be made or changed from there, only pressed. What your own rules do, they do: a rule that presses a key or switches the scene in OBS does it from the phone, too
- every device has a key of its own, kept where no website and no script can read it. TikNova stores only its fingerprint
- other websites cannot reach it through your browser, and nobody outside your network can

One thing to know: what travels between the device and the computer is not encrypted, because a computer at home has no certificate a browser would trust. In your own Wi-Fi that is all right. Do not use it in a network you share with strangers, and remove a device you give away or lose.
