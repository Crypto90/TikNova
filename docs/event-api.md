# TikNova for developers

TikNova runs a small web server on your own computer. Your tools can listen to what happens on the stream, and they can make TikNova do things. Everything on this page is free, needs no account and is only reachable from the computer TikNova runs on.

The address below uses port 5000. If that port was taken, TikNova chose the next free one: the real address is shown under **Settings > Address for overlays**.

## Listen: the event feed

`GET http://127.0.0.1:5000/events` is a stream of [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events). Every event is one line of JSON:

```json
{"event": "gift", "time": 1796959434.79, "data": {"type": "gift", "username": "luna", "nickname": "Luna",
 "gift": "Rose", "count": 5, "diamonds": 1, "diamonds_total": 5, "gift_image": "https://…", "avatar_url": "/avatars/luna.jpg",
 "roles": {"follower": false, "subscriber": false, "moderator": false}, "simulated": false}}
```

| `event` | When | Fields in `data` besides `username`, `nickname`, `avatar_url` and `roles` |
|---|---|---|
| `chat` | A chat message | `message`, `is_command` |
| `gift` | A gift, once its streak has ended | `gift`, `count`, `diamonds` (price of one), `diamonds_total`, `gift_image` |
| `follow`, `share`, `subscribe`, `join` | A viewer follows, shares, subscribes or joins | |
| `like` | Likes from one viewer | `count` |
| `emote` | A subscriber emote | `emote_image` |
| `viewers` | The viewer count changed | only `count` |

`simulated` is `true` for test events sent from the dashboard. Up to 20 programs can listen at the same time. A program that stops reading is dropped and can connect again.

JavaScript (browser or Node 18+ with an EventSource package):

```js
const feed = new EventSource("http://127.0.0.1:5000/events");
feed.onmessage = (message) => {
  const { event, data } = JSON.parse(message.data);
  if (event === "gift") console.log(`${data.nickname} sent ${data.count}x ${data.gift}`);
};
```

Python:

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
| `/remote/<key>/game/<game>/start`, `stop`, `reset` | Controls a game: `battle`, `coinmatch`, `pointsdrop`, `penalty`, `poll` |
| `/remote/<key>/game/wingoal/add?amount=1` | Moves the win counter |

## Send test events

`POST http://127.0.0.1:5000/api/simulate` with a JSON body sends a made-up event through the same pipeline as a real one, so rules, overlays, goals and games react to it:

```bash
curl -X POST http://127.0.0.1:5000/api/simulate -H "Content-Type: application/json" \
     -d '{"type": "gift", "gift": "Rose", "diamonds": 1, "count": 5, "username": "tester", "nickname": "Tester"}'
```

`type` is one of `chat`, `gift`, `follow`, `like`, `share`, `join`, `subscribe`, `emote` or `viewer_count`.

## What is not open to other computers

TikNova answers only requests that name `127.0.0.1` or `localhost` as the host, and it refuses changes that come from another website. A program on another computer in your network cannot reach it. That is on purpose: your rules can press keys and run commands on your computer.
