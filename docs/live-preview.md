# The preview on the Live page, and the switch to LIVE Studio or OBS

Chat, gifts and matches are in TikNova, your picture is in LIVE Studio or OBS, and with one monitor you see only one of them. The card **Preview** brings the picture to the Live page, and one key takes you to the other program and back.

> **New, and not yet tried with the real LIVE Studio.** What is not known yet stands [at the end of this page](#what-has-not-been-tried-yet). If something does not work for you, the lines in App Logs that begin with `Preview:` tell what happened, and they help to put it right.

## Open it

Press **Preview** at the top of the Live page. The card stays open until you close it with the cross or with the same button, also after a restart. After an update it is closed until you press the button for the first time.

- **What it shows** is chosen at the top left of the card: Viewers, LIVE Studio or OBS. LIVE Studio and OBS stand there once TikNova has seen them on your computer. On macOS, on Linux and in a browser tab, Viewers is there as well, but only opens your LIVE in the browser.
- **Tall, wide or both** is chosen beside it. Both at once is there only for OBS: TikTok's page and LIVE Studio show one picture at a time.
- **The arrow out of the box** puts the preview into a window of its own, for a second screen for example.
- **The line under the picture** says what you see and how fresh it is. Green: the picture runs. Amber: something may be wrong with it. Grey: there is no picture.

## What you can choose

| | What you see | What it needs |
|---|---|---|
| **Viewers** | TikTok's own page of your LIVE, as anybody sees it in a browser. It comes some seconds later than your stream, and it has no sound, so your stream does not hear itself | TikNova's own window on Windows, and a LIVE TikNova is connected to |
| **LIVE Studio** | The window **Mobile preview** of LIVE Studio | TikNova's own window on Windows, and that preview opened in LIVE Studio |
| **OBS** | A scene, a source or what is on stream, as up to ten still pictures a second | Any system, also a browser tab. OBS with its WebSocket server switched on, see Integrations |

On macOS, on Linux and in a browser tab, **Viewers** has a button that opens your LIVE in the normal browser instead. Switch the sound off there.

### Viewers

TikNova opens the page and reads nothing from it. You can sign in there if you like; that is forgotten when TikNova is closed. The page is loaded only while you are live and the card is open. It stays when TikNova's own connection to TikTok breaks for a moment. It is let go when your LIVE is over, and when the card has been out of sight for two minutes, because it takes a part of your line. Whether TikTok counts it as a viewer is up to TikTok.

This is not the page TikNova can read your chat from on Windows and macOS when you switch that on under Settings ([how your LIVE is read](../README.md#how-your-live-is-read)). That one nobody sees, and while both are open TikTok may count two viewers.

### LIVE Studio

1. Press **Mobile preview** in LIVE Studio.
2. Leave that window open and do not minimise it. Let a piece of it be seen beside TikNova: some programs stop drawing when they are covered completely.
3. TikNova looks for it by itself and asks **Is this your picture?**

All windows of LIVE Studio have the same name, so TikNova can only guess which one it is, and it may take the chat for it. **Yes**: TikNova stays with this window until you close it, whatever else opens. **No**: it shows another one, or tells how to open the phone preview if there is none left. After **Yes** the two crossed arrows under the picture show another window. LIVE Studio shows one format at a time, and during a match probably no phone preview at all; choose Viewers then.

TikNova shows whole windows only and never a part cut out of LIVE Studio's main window.

### OBS

For the form your OBS streams in, TikNova takes what is on stream. For the other one it asks once which scene that is. A scene of a second canvas can be chosen too, if your version of OBS tells other programs about it. The small clapperboard under the picture chooses another scene.

The pictures are asked for one after another, and less often as soon as OBS has little time. If there are few, the line says how many a second. Your stream keeps its own pace. The window of its own is OBS's own projector: it is fluid, and you close it in OBS's window.

## To LIVE Studio, to OBS, and back

As soon as TikNova has seen LIVE Studio or OBS on your computer, a blue button at the top of the Live page brings it to the front, whichever is running. **F9** does the same, on every page of TikNova, also while a dialog is open: nothing you have typed is lost. While that program is in front, a small sign at the top of the screen has a button **Back**, and F9 brings you back as well. As soon as another program is in front, a game for example, F9 belongs to that program again.

- TikNova presses nothing in LIVE Studio. Accepting a match request is your click there.
- TikNova never minimises LIVE Studio or OBS. If one of them is minimised, the switch opens it again.
- Windows does not always let a program bring another one to the front. If it says no, TikNova says so, and you click the other program in the taskbar.
- If one of your own hotkeys is F9, that one keeps the key, and the button does the switch.
- The switch needs TikNova's own window on Windows.

## There is no picture

When LIVE Studio's picture stands still or is black, **What helps?** stands under it.

| What the card says | What helps |
|---|---|
| The picture stands still | Windows shows no new pictures of a window that is minimised, and some programs stop drawing when they are covered completely. Open the preview window of LIVE Studio again, or let a part of it show |
| The picture is black | In the settings of LIVE Studio, under System, switch **Hide LIVE Studio from display capture** off. Mind that LIVE Studio can then be seen in a capture of the whole screen |
| The preview window of LIVE Studio is minimised | Open it again in the taskbar |
| The picture comes back when the whole card is in view | Scroll until the card is completely visible, or make TikNova's window larger |
| TikTok's page could not be loaded | **Try again**, or open your LIVE in the browser |
| TikNova is not connected to your LIVE yet | The state at the top of the Live page says what is going on. As soon as TikNova is connected, the picture comes |
| OBS refused the password | Enter the password of OBS's WebSocket server under Integrations |
| OBS is not reachable | Start OBS, open Tools, WebSocket Server Settings, and switch the server on. The password belongs under Integrations |
| The scene you chose is no longer in OBS | It was renamed or removed: choose it again |
| The preview has stopped | **Try again**. If it happens again, App Logs says why. A virus scanner may have stopped the program `TikNovaPreview.exe` |

While a dialog, a menu or a notice lies over the card, the picture is hidden for that moment and comes back by itself.

## What is private about it

The preview exists only on the computer TikNova runs on. It cannot be reached from the Companion on a phone or through the links of the overlays. No picture is kept, and TikNova stores neither a password nor a login of TikTok.

## What has not been tried yet

The part for Windows was written without LIVE Studio at hand; the test for it uses a stand-in. Not yet seen with the real LIVE Studio:

- whether its phone preview is found at all, and in which layouts;
- whether its picture goes on when TikNova covers it completely;
- how the phone preview behaves during a match and with guests;
- how TikTok's page looks in so narrow a card;
- whether Windows lets TikNova bring LIVE Studio to the front when it runs as administrator;
- two screens on which everything is enlarged differently.

The pictures of OBS were tried only with a stand-in for OBS as well, so how many a second there are on your computer is not known yet.

The log names the windows of LIVE Studio with their size and kind, what TikNova takes each of them for, and what Windows answered. No name of a viewer stands there.
