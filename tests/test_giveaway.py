"""Giveaway: a word in chat enters, and the app draws the winners."""
import random

import pytest

from tiknova import actions, economy, giveaway
from tiknova.core import app, db, get_settings


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def clock(api, monkeypatch):
    """A giveaway for a headset; the chatbot stays quiet so that only the giveaway is looked at."""
    clock = Clock()
    monkeypatch.setattr(giveaway, "clock", clock)
    monkeypatch.setattr(giveaway, "_rng", random.Random(7))
    api.post("/api/giveaway/config", {"prize": "A headset", "word": "!win", "minutes": 5, "claim_seconds": 30, "announce": False, "remind_minutes": 0})
    return clock


def state(api):
    return api.get("/api/giveaway")["state"]


def says(api, user, message="!win", **roles):
    return api.sim(type="chat", username=user, nickname=user.title(), message=message, **roles)


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 2)):
            clock.now += 0.5
            giveaway.tick()


def status(api):
    return {winner["username"]: winner["status"] for winner in state(api)["winners"]}


def give(user, coins):
    with app.app_context():
        economy.earn(user, coins, "test", counts_for_level=False)
        db.session.commit()


def coins_of(user):
    with app.app_context():
        return economy.balance(user)


def test_a_viewer_enters_once_by_typing_the_word(api):
    says(api, "early")                                          # nothing is open yet
    assert state(api)["phase"] == "idle" and state(api)["count"] == 0
    assert api.post("/api/giveaway/open")["state"]["phase"] == "open"
    says(api, "luna")
    says(api, "luna")
    says(api, "mia", "!WIN please")                             # capitals and what follows the word do not matter
    says(api, "max", "I want to win")                           # the word has to come first
    now = state(api)
    assert (now["count"], now["prize"], now["word"]) == (2, "A headset", "!win")
    assert [person["username"] for person in now["latest"]] == ["mia", "luna"]
    assert api.post("/api/giveaway/open")["success"] is False   # one giveaway at a time


def test_a_giveaway_can_be_for_followers_subscribers_or_long_time_viewers(api):
    api.post("/api/giveaway/config", {"who": "followers"})
    api.post("/api/giveaway/open")
    says(api, "stranger")
    says(api, "fan", follower=True)
    says(api, "sub", subscriber=True)
    assert (state(api)["count"], state(api)["refused"]) == (2, {"followers": 1})
    api.post("/api/giveaway/cancel")
    api.post("/api/giveaway/config", {"who": "subscribers", "min_level": 0})
    api.post("/api/giveaway/open")
    says(api, "fan", follower=True)
    says(api, "sub", subscriber=True)
    assert (state(api)["count"], state(api)["refused"]) == (1, {"subscribers": 1})
    api.post("/api/giveaway/cancel")
    api.post("/api/giveaway/config", {"who": "everyone", "min_minutes": 30})
    with app.app_context():
        economy.viewer("regular").watch_time = 45
        db.session.commit()
    api.post("/api/giveaway/open")
    says(api, "regular")
    says(api, "newcomer")
    assert (state(api)["count"], state(api)["refused"]) == (1, {"minutes": 1})


def test_blocked_names_moderators_and_the_streamer_stay_out(api):
    with app.app_context():
        get_settings().tiktok_username = "thestreamer"
        db.session.commit()
    api.post("/api/giveaway/config", {"blocked": "@Spammer, bot_one"})
    api.post("/api/giveaway/open")
    for user, roles in (("spammer", {}), ("bot_one", {}), ("thestreamer", {}), ("helper", {"moderator": True}), ("luna", {})):
        says(api, user, **roles)
    assert (state(api)["count"], state(api)["refused"]) == (1, {"blocked": 3, "moderator": 1})
    api.post("/api/giveaway/cancel")
    api.post("/api/giveaway/config", {"skip_moderators": False})
    api.post("/api/giveaway/open")
    says(api, "helper", moderator=True)
    assert state(api)["count"] == 1


def test_an_entry_can_cost_coins_which_come_back_when_the_giveaway_is_cancelled(api):
    give("luna", 100)
    api.post("/api/giveaway/config", {"price": 30})
    api.post("/api/giveaway/open")
    says(api, "luna")
    says(api, "poor")
    assert (state(api)["count"], state(api)["refused"], coins_of("luna")) == (1, {"coins": 1}, 70)
    api.post("/api/giveaway/cancel")
    assert (state(api)["phase"], coins_of("luna")) == ("idle", 100)


def test_extra_tickets_come_from_what_the_streamer_allows_and_have_a_cap(api):
    settings = {**giveaway.DEFAULTS, "extra_subscriber": 3, "extra_follower": 1, "extra_level": 1, "likes_ticket": 50, "tickets_most": 8}
    plain = {"follower": False, "subscriber": False, "level": 1}
    assert giveaway.tickets(settings, plain) == 1
    assert giveaway.tickets(settings, {"follower": True, "subscriber": True, "level": 3}) == 1 + 3 + 1 + 2
    assert giveaway.tickets(settings, plain, [120, 9999]) == 3                 # two for the likes; gifts buy nothing unless switched on
    assert giveaway.tickets({**settings, "gift_ticket": 100}, plain, [0, 250]) == 3
    assert giveaway.tickets(settings, {"follower": True, "subscriber": True, "level": 9}, [500, 0]) == 8
    api.post("/api/giveaway/config", {"likes_ticket": 50})
    api.post("/api/giveaway/open")
    api.sim(type="like", username="luna", nickname="Luna", count=120)         # likes before entering count too
    says(api, "luna")
    says(api, "mia")
    entrants = {entrant["username"]: entrant for entrant in api.get("/api/giveaway/entrants")["entrants"]}
    assert (entrants["luna"]["tickets"], entrants["mia"]["tickets"], entrants["luna"]["chance"]) == (3, 1, 75.0)
    pool = api.get("/api/giveaway/pool")                                       # what the page draws its galaxy from
    assert (sorted(pool["stars"]), pool["all"]) == ([["luna", 3, "Luna"], ["mia", 1, "Mia"]], 2)


def test_more_tickets_win_more_often(api):
    api.post("/api/giveaway/config", {"extra_subscriber": 9})
    api.post("/api/giveaway/open")
    says(api, "sub", subscriber=True)
    says(api, "plain")
    with app.app_context():
        wins = sum(giveaway._pick(giveaway._load(), giveaway.config())["username"] == "sub" for _ in range(400))
    assert 330 < wins < 395                                                    # ten tickets against one


def test_the_countdown_closes_the_entries_and_can_be_paused_and_made_longer(api, clock):
    api.post("/api/giveaway/config", {"minutes": 2})
    api.post("/api/giveaway/open")
    says(api, "luna")
    run(clock, 60)
    assert round(state(api)["left"]) == 60
    assert api.post("/api/giveaway/pause")["state"]["paused"] is True
    run(clock, 300)
    assert (state(api)["phase"], round(state(api)["left"])) == ("open", 60)
    api.post("/api/giveaway/pause")
    api.post("/api/giveaway/more", {"seconds": 30})
    run(clock, 89)
    assert state(api)["phase"] == "open"
    run(clock, 2)
    assert state(api)["phase"] == "closed"
    says(api, "late")
    assert state(api)["count"] == 1
    assert api.post("/api/giveaway/more", {"seconds": 60})["state"]["phase"] == "open"      # closed entries open again
    says(api, "late")
    assert state(api)["count"] == 2


def test_a_full_giveaway_closes_and_can_draw_by_itself(api, clock):
    api.post("/api/giveaway/config", {"most": 2, "draw_itself": True, "claim_seconds": 0})
    api.post("/api/giveaway/open")
    for user in ("luna", "mia", "max"):
        says(api, user)
    assert (state(api)["count"], state(api)["phase"], len(state(api)["winners"])) == (2, "draw", 1)
    run(clock, giveaway.REEL_SECONDS + 1)
    assert state(api)["phase"] == "done"


def test_winners_answer_in_chat_or_somebody_else_is_drawn(api, clock):
    give("luna", 0)
    api.post("/api/giveaway/config", {"winners": 2, "prize_coins": 500})
    api.post("/api/giveaway/open")
    for user in ("luna", "mia", "max", "yuki", "jonas"):
        says(api, user)
    assert api.post("/api/giveaway/draw")["state"]["phase"] == "draw"
    first, second = [winner["username"] for winner in state(api)["winners"]]
    assert first != second and api.post("/api/giveaway/draw")["success"] is False
    run(clock, giveaway.REEL_SECONDS)
    assert status(api) == {first: "waiting", second: "drawn"}                  # they are shown one after the other
    run(clock, giveaway.REEL_SECONDS)
    assert (state(api)["phase"], status(api)) == ("claim", {first: "waiting", second: "waiting"})
    says(api, first, "I am here!")
    assert status(api)[first] == "confirmed" and coins_of(first) == 0          # the prize is paid when everything is settled
    run(clock, 31)
    third = next(name for name in status(api) if name not in (first, second))
    assert (status(api)[second], status(api)[third], state(api)["phase"]) == ("missed", "drawn", "draw")
    run(clock, giveaway.REEL_SECONDS)
    says(api, third, "here")
    now = state(api)
    assert (now["phase"], status(api)) == ("done", {first: "confirmed", second: "missed", third: "confirmed"})
    assert (coins_of(first), coins_of(second), coins_of(third)) == (500, 0, 500)
    entry = api.get("/api/giveaway/history")["history"][0]
    assert (entry["prize"], entry["entrants"], entry["handed"]) == ("A headset", 5, False)
    assert [winner["status"] for winner in entry["winners"]] == ["confirmed", "missed", "confirmed"]


def test_without_an_answer_needed_the_winner_has_won_and_a_rule_runs(api, clock, monkeypatch):
    ran = []
    monkeypatch.setattr(actions, "run_rule", lambda rule_id, event: ran.append((rule_id, event["username"], event["message"])))
    api.post("/api/giveaway/config", {"claim_seconds": 0, "rule_id": 4})
    api.post("/api/giveaway/open")
    says(api, "luna")
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS + 1)
    assert (state(api)["phase"], status(api), ran) == ("done", {"luna": "confirmed"}, [(4, "luna", "A headset")])
    assert api.post("/api/giveaway/clear")["state"]["phase"] == "idle"


def test_the_streamer_can_draw_again_confirm_by_hand_and_take_an_entrant_out(api, clock):
    api.post("/api/giveaway/open")
    for user in ("luna", "mia", "max"):
        says(api, user)
    api.post("/api/giveaway/remove", {"username": "max"})
    assert state(api)["count"] == 2
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS)
    first = state(api)["winners"][0]["username"]
    other = "mia" if first == "luna" else "luna"
    assert api.post("/api/giveaway/redraw", {"username": first})["success"] is True
    assert status(api) == {first: "replaced", other: "drawn"}
    run(clock, giveaway.REEL_SECONDS)
    assert api.post("/api/giveaway/confirm", {"username": other})["state"]["phase"] == "done"
    assert api.post("/api/giveaway/redraw", {"username": other})["success"] is False       # nobody else has entered


def test_winners_of_the_last_giveaways_can_be_left_out(api, clock):
    api.post("/api/giveaway/config", {"claim_seconds": 0, "skip_winners": 1})
    api.post("/api/giveaway/open")
    says(api, "luna")
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS + 1)
    api.post("/api/giveaway/open")
    says(api, "luna")
    says(api, "mia")
    assert (state(api)["number"], state(api)["count"], state(api)["refused"]) == (2, 1, {"winner": 1})


def test_a_moderator_can_run_the_giveaway_from_chat(api):
    says(api, "viewer", "!giveaway open")
    assert state(api)["phase"] == "idle"
    says(api, "helper", "!giveaway open", moderator=True)
    assert state(api)["phase"] == "open"
    says(api, "luna")
    says(api, "helper", "!giveaway close", moderator=True)
    assert state(api)["phase"] == "closed"
    says(api, "helper", "!giveaway draw", moderator=True)
    assert state(api)["phase"] == "draw"


def test_a_rule_can_open_close_and_draw(api, run_now):
    for trigger, do in (("follow", "open"), ("share", "close"), ("subscribe", "draw")):
        api.post("/api/actions", {"name": do, "trigger_type": trigger, "trigger": {}, "action_type": "giveaway", "action": {"do": do}})
    api.sim(type="follow", username="anna")
    assert state(api)["phase"] == "open"
    says(api, "luna")
    api.sim(type="share", username="bob")
    assert state(api)["phase"] == "closed"
    api.sim(type="subscribe", username="carl")
    assert state(api)["phase"] == "draw"


def test_the_chatbot_says_what_happens(api, clock, monkeypatch):
    lines = []
    monkeypatch.setattr(giveaway.chatbot, "say", lambda text, speak=False: lines.append(text))
    api.post("/api/giveaway/config", {"announce": True, "minutes": 3, "remind_minutes": 1, "claim_seconds": 20})
    api.post("/api/giveaway/open")
    says(api, "luna")
    run(clock, 181)
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS)
    says(api, "luna", "here")
    assert lines == ["A giveaway has started: A headset. Type !win to enter.", "Type !win to win: A headset. 1 are in so far.",
                     "Last call: type !win now to enter.", "The entries are closed. 1 viewers are in.",
                     "Luna was drawn. Write something in chat within 20 seconds to win.", "Luna wins: A headset"]


def test_settings_can_be_saved_as_presets_and_the_history_goes_into_a_file(api, client, clock):
    api.post("/api/giveaway/config", {"prize": "Friday: a skin", "winners": 3, "claim_seconds": 0})
    assert api.post("/api/giveaway/presets", {"name": "Friday"})["presets"] == ["Friday"]
    api.post("/api/giveaway/config", {"prize": "Something else", "winners": 1})
    loaded = api.post("/api/giveaway/presets", {"name": "Friday", "load": True})["config"]
    assert (loaded["prize"], loaded["winners"]) == ("Friday: a skin", 3)
    assert api.post("/api/giveaway/presets", {"name": "Friday", "remove": True})["presets"] == []
    api.post("/api/giveaway/open")
    says(api, "luna")
    api.post("/api/giveaway/draw")
    run(clock, giveaway.REEL_SECONDS + 1)
    assert api.post("/api/giveaway/history/1", {"handed": True})["history"][0]["handed"] is True
    sheet = client.get("/api/giveaway/history.csv").get_data().decode("utf-8-sig").splitlines()
    assert sheet[0].startswith("giveaway,date,prize") and sheet[1].endswith("Luna,luna,confirmed,yes")


def test_a_giveaway_survives_a_restart(api):
    api.post("/api/giveaway/open")
    says(api, "luna")
    with app.app_context():
        giveaway._save()
    giveaway.forget()
    assert (state(api)["phase"], state(api)["count"]) == ("open", 1)
