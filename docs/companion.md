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
| Live | Viewers, likes, coins, followers, gifts, the time on air, whether TikTok is connected, the timer and your goals |
| Chat | Every message with its translation. Touch one to answer in the viewer's language, to take it off the stream or to ignore the viewer |
| Activity | Gifts, follows, shares and subscribers, one after another |
| Music | What plays, pause, skip, volume, the requests that wait, a search, and Spotify if it runs on the computer |
| Controls | Your own rules as big buttons, stop speech, the timer, the giveaway, the Wheel of Fortune, the small games, and the buttons of the Arcade game that is running |
| Games | Start VacuumAdventure, Station Shine or an Arcade game on the computer, see how far the round is, and choose the level that comes next |

Upright, a phone shows one area at a time, with a bar at the bottom. Sideways, and on a tablet, two or three areas stand side by side. Touch the name of an area to put another one in its place; every device remembers its own choice.

What cannot be taken back (resetting the timer, clearing the chat, leaving a round) asks a second time.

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

- no stream key, no passwords, no tokens, no settings, no files, no logs, no dashboard
- no rule can be made or changed from there, only pressed. What your own rules do, they do: a rule that presses a key or switches the scene in OBS does it from the phone, too
- every device has a key of its own, kept where no website and no script can read it. TikNova stores only its fingerprint
- other websites cannot reach it through your browser, and nobody outside your network can

One thing to know: what travels between the device and the computer is not encrypted, because a computer at home has no certificate a browser would trust. In your own Wi-Fi that is all right. Do not use it in a network you share with strangers, and remove a device you give away or lose.
