# TikNova for developers

TikNova runs a small web server on your own computer. Your tools can listen to what happens on the stream, and they can make TikNova do things. Everything on this page is free, needs no account and is only reachable from the computer TikNova runs on.

The address below uses port 5000. If that port was taken, TikNova chose the next free one: the real address is shown under **Settings > Address for overlays**.

## Listen: the event feed

`GET http://127.0.0.1:5000/events` is a stream of [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events). Every event is one line of JSON:

```json
{"event": "gift", "time": 1796959434.79, "data": {"type": "gift", "username": "luna", "nickname": "Luna",
 "gift": "Rose", "count": 5, "diamonds": 1, "diamonds_total": 5, "gift_image": "https://…", "avatar_url": "/avatars/luna.jpg?v=1796900000",
 "roles": {"follower": false, "subscriber": false, "moderator": false, "fan_level": 0}, "simulated": false, "spoken": false,
 "at": 1796959434.79}}
```

| `event` | When | Fields in `data` besides the ones every event has |
|---|---|---|
| `chat` | A chat message | `message`, `is_command`, `id`, `created_at`, and `badges`: what TikTok shows beside the name, in its order. Each has a `kind` (`level`, `team`, `rank`, `moderator`, `subscriber` or `other`) and a `side` of the name (`left` or `right`), and where there is one a `text`, a `place` (1 for the top gifter), an `icon` or a `picture` (addresses at TikTok) and a `color` |
| `gift` | A gift, once its streak has ended | `gift`, `count`, `diamonds` (price of one), `diamonds_total`, `gift_image`, and `to_guest` (`username`, `nickname`) if it was for a guest of the live |
| `follow`, `share`, `subscribe`, `join` | A viewer follows, shares, subscribes or joins | |
| `like` | Likes from one viewer | `count`, `user_likes_after` (all likes of this viewer in the stream so far) |
| `emote` | A subscriber emote | `emote_image` |
| `viewers` | The viewer count changed | only `count` |

Every event about a viewer has `type`, `username`, `nickname`, `avatar_url`, `roles`, `simulated` (`true` for test events sent from the dashboard), `spoken` (`true` if TikNova reads the message aloud) and `at` (when TikNova handled it, in seconds since 1970). `fan_level` in `roles` is the viewer's level in the streamer's Fan Club, 0 for somebody who is not in it. Up to 20 programs can listen at the same time. A program that stops reading is dropped and can connect again.

JavaScript, in a web page of your own (an overlay you wrote yourself, for example):

```js
const feed = new EventSource("http://127.0.0.1:5000/events?key=YOUR_KEY");
feed.onmessage = (message) => {
  const { event, data } = JSON.parse(message.data);
  if (event === "gift") console.log(`${data.nickname} sent ${data.count}x ${data.gift}`);
};
```

A browser only lets your page read the feed with your key in the address, so that no website you happen to visit can listen in. You find the whole address under **Integrations > For developers: the event feed**. It is the same key as in the remote control links below: keep it to yourself, and after "Make a new key" change it in your page as well. A wrong key is answered with status 403.

Programs that are not a web page (Node with an EventSource package, Python, any other language) need no key:

```python
import json, urllib.request

with urllib.request.urlopen("http://127.0.0.1:5000/events") as feed:
    for line in feed:
        if line.startswith(b"data: "):
            event = json.loads(line[6:])
            print(event["event"], event["data"].get("nickname"))
```

## React inside TikNova: webhooks

A rule with the action **Call a webhook** sends what happened to an address of your choice. `POST` sends JSON, `GET` sends the same values as query parameters:

```json
{"type": "gift", "username": "luna", "nickname": "Luna", "gift": "Rose", "count": 5, "diamonds_total": 5, "message": null}
```

## Steer TikNova: remote control links

Opening one of these links does the thing. They are meant for a Stream Deck (action *System > Website*, with "Access in background"), macro pads and scripts. Every link carries a secret key, which you find, and can renew, under **Integrations > Stream Deck and other buttons**.

| Link | Does |
|---|---|
| `/remote/<key>/rule/<id>` | Runs a rule, whatever would normally trigger it |
| `/remote/<key>/sound/<file>?volume=80` | Plays a sound from your library |
| `/remote/<key>/timer/start`, `pause`, `toggle`, `reset` | Controls the subathon timer |
| `/remote/<key>/timer/add?seconds=60` | Adds time (negative numbers take time away) |
| `/remote/<key>/wheel/spin` | Spins the Wheel of Fortune |
| `/remote/<key>/game/<game>/start`, `stop`, `reset` | Controls a game: `battle`, `coinmatch`, `pointsdrop`, `penalty`, `poll`. While a round runs, `start` answers with an error instead of wiping it; use `reset` first |
| `/remote/<key>/game/wingoal/add?amount=1` | Moves the win counter |

A link that plays a sound carries the name of the file: after renaming the sound, change the link too. Links to rules keep working after switching to another profile and back.

## Send test events

`POST http://127.0.0.1:5000/api/simulate` with a JSON body sends a made-up event through the same pipeline as a real one, so rules, overlays, goals and games react to it:

```bash
curl -X POST http://127.0.0.1:5000/api/simulate -H "Content-Type: application/json" \
     -d '{"type": "gift", "gift": "Rose", "diamonds": 1, "count": 5, "username": "tester", "nickname": "Tester"}'
```

`type` is one of `chat`, `gift`, `follow`, `like`, `share`, `join`, `subscribe`, `emote` or `viewer_count`. `{"type": "match"}` is different: it runs a made-up match of a minute on the Live tab, and sent again it ends that match. While a real match runs it is refused.

## What is not open to other computers

TikNova answers only requests that name `127.0.0.1` or `localhost` as the host, and it refuses changes that come from another website. A program on another computer in your network cannot reach it. That is on purpose: your rules can press keys and run commands on your computer.
