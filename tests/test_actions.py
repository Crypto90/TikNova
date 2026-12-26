"""Actions & Events: matching, filters, cooldowns and what an action does."""
import pytest

from tiknova import actions


def rule(trigger_type, trigger=None, action_type="overlay", action=None, **extra):
    data = {"name": "r", "trigger_type": trigger_type, "trigger": trigger or {}, "action_type": action_type,
            "action": action or {"text": "{user} did it"}}
    data.update(extra)
    return data


def ran(api):
    return [r["id"] for r in api.get("/api/actions")["rules"] if r["last"]]


def test_a_rule_for_one_gift_ignores_other_gifts(api, run_now):
    rose = api.post("/api/actions", rule("gift", {"gift_name": "Rose"}))["rule"]["id"]
    api.sim(type="gift", gift="Lion", diamonds=500, username="anna")
    assert ran(api) == []
    api.sim(type="gift", gift="rose", diamonds=1, username="anna")  # the name is not case sensitive
    assert ran(api) == [rose]


def test_a_rule_with_the_old_name_of_a_gift_hears_the_new_one(api, run_now):
    heart = api.post("/api/actions", rule("gift", {"gift_name": "Hand Hearts"}))["rule"]["id"]
    api.sim(type="gift", gift="Hand Heart", diamonds=100, username="anna")
    assert ran(api) == [heart]


def test_minimum_coins_uses_the_whole_gift_value(api, run_now):
    api.post("/api/actions", rule("gift", {"min_coins": 100}))
    api.sim(type="gift", gift="Rose", diamonds=1, count=99, username="anna")
    assert ran(api) == []
    api.sim(type="gift", gift="Rose", diamonds=1, count=100, username="anna")
    assert len(ran(api)) == 1


@pytest.mark.parametrize("match,message,fires", [
    ("command", "!hype now", True), ("command", "say !hype", False), ("contains", "say !hype", True),
    ("exact", "!hype", True), ("exact", "!hype now", False),
])
def test_chat_matching(api, run_now, match, message, fires):
    api.post("/api/actions", rule("chat", {"keyword": "!hype", "match": match}))
    api.sim(type="chat", message=message, username="anna")
    assert bool(ran(api)) is fires


def test_audience_filter(api, run_now):
    api.post("/api/actions", rule("chat", {"keyword": "hi", "match": "contains", "who": "subscribers"}))
    api.sim(type="chat", message="hi", username="anna", follower=True)
    assert ran(api) == []
    api.sim(type="chat", message="hi", username="bob", subscriber=True)
    assert len(ran(api)) == 1


def test_cooldowns(api, run_now, monkeypatch):
    clock = {"now": 1000.0}
    monkeypatch.setattr(actions.time, "time", lambda: clock["now"])
    api.post("/api/actions", rule("follow", cooldown_seconds=10, user_cooldown_seconds=60))
    fired = []
    monkeypatch.setattr(actions, "_start", lambda r, e, price=0: fired.append(e["username"]))
    api.sim(type="follow", username="anna")
    api.sim(type="follow", username="bob")           # inside the 10 s pause for everyone
    clock["now"] += 11
    api.sim(type="follow", username="anna")          # anna is still inside her own 60 s pause
    api.sim(type="follow", username="bob")
    assert fired == ["anna", "bob"]


def test_like_rule_fires_each_time_a_viewer_passes_the_step(api, run_now):
    api.post("/api/actions", rule("like", {"min_likes": 100}))
    fired = []
    api.sim(type="like", count=60, username="anna"); fired.append(len(ran(api)))
    api.sim(type="like", count=60, username="anna"); fired.append(len(ran(api)))   # 120: passed 100
    assert fired == [0, 1]


def test_alert_fills_placeholders_and_reaches_the_overlay(api, sockets, run_now):
    overlay = sockets("alerts")
    api.post("/api/actions", rule("gift", action={"text": "{user} sent {count}x {gift} ({coins})", "duration": 3}))
    api.sim(type="gift", gift="Rose", diamonds=2, count=5, username="anna", nickname="Anna")
    alert = dict(overlay.events())["show_alert"]
    assert alert["text"] == "Anna sent 5x Rose (10)" and alert["duration_ms"] == 3000 and alert["coins"] == 10


def test_a_rule_cannot_be_saved_half_filled(api):
    assert api.post("/api/actions", rule("chat", {"keyword": ""}))["success"] is False
    assert api.post("/api/actions", rule("gift", action_type="sound", action={"sound_file": "missing.mp3"}))["success"] is False
    assert api.post("/api/actions", rule("gift", action_type="keystroke", action={"keys": "ctrl+"}))["success"] is False
    assert api.post("/api/actions", rule("gift", action_type="webhook", action={"url": "ftp://x"}))["success"] is False
    assert api.get("/api/actions")["rules"] == []


def test_rules_saved_by_older_versions_still_work(api, run_now, client):
    """Version 1 stored one "value" per trigger and action."""
    from tiknova.core import ActionRule, app, db
    with app.app_context():
        db.session.add(ActionRule(name="old", enabled=True, trigger_type="gift", trigger_config_json='{"value": "Rose"}',
                                  action_type="overlay", action_config_json='{"value": "Thanks!"}', cooldown_seconds=0))
        db.session.commit()
    old = api.get("/api/actions")["rules"][0]
    assert old["trigger"]["gift_name"] == "Rose" and old["action"]["text"] == "Thanks!"
    api.sim(type="gift", gift="Lion", diamonds=5, username="anna")
    assert ran(api) == []
    api.sim(type="gift", gift="Rose", diamonds=1, username="anna")
    assert len(ran(api)) == 1


def test_timer_and_wheel_actions(api, run_now, monkeypatch):
    from tiknova import wheel
    spins = []
    monkeypatch.setattr(wheel, "spin", lambda who=None, username=None, paid=0: spins.append(who))
    api.post("/api/actions", rule("follow", action_type="timer_add", action={"seconds": 90}))
    api.post("/api/actions", rule("share", action_type="wheel_spin", action={}))
    before = api.get("/api/timer")["timer"]["remaining"]
    api.sim(type="follow", username="anna")
    api.sim(type="share", username="bob", nickname="Bob")
    assert api.get("/api/timer")["timer"]["remaining"] == pytest.approx(before + 90, abs=1)
    assert spins == ["Bob"]


def test_interval_rules_wait_for_their_time_and_for_a_live_stream(api, run_now, monkeypatch):
    from tiknova.core import app
    clock = {"now": 5000.0}
    monkeypatch.setattr(actions.time, "time", lambda: clock["now"])
    api.post("/api/actions", rule("interval", {"minutes": 5, "only_live": True}))
    with app.app_context():
        actions.set_live(True)
        assert actions.tick_intervals() == []          # the first run comes one interval after start
        clock["now"] += 301
        assert len(actions.tick_intervals()) == 1
        actions.set_live(False)
        clock["now"] += 301
        assert actions.tick_intervals() == []          # not live: wait


def test_alert_carries_what_the_small_cards_need(api, sockets, run_now):
    """The overlay merges repeated gifts by viewer and gift and needs the count for its counter."""
    overlay = sockets("alerts")
    api.post("/api/actions", rule("gift", action={"text": "{user} sent {count}x {gift}!"}))
    api.sim(type="gift", gift="Rose", diamonds=1, count=7, username="anna", nickname="Anna")
    alert = dict(overlay.events())["show_alert"]
    assert (alert["username"], alert["gift"], alert["count"], alert["coins"], alert["style"]) == ("anna", "Rose", 7, 7, "auto")


def test_gift_spam_test_button_sends_a_burst(api, sockets):
    import time
    overlay = sockets("alerts")
    assert api.post("/api/overlays/alerts/test", {"burst": 3})["success"] is True
    deadline = time.time() + 3
    alerts = []
    while time.time() < deadline and len(alerts) < 3:
        alerts += [data for name, data in overlay.events() if name == "show_alert"]
        time.sleep(0.1)
    assert len(alerts) == 3 and all(a["event_type"] == "gift" and a["count"] >= 1 for a in alerts)
