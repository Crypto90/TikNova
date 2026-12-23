"""Titan Raid: the rules of the first full-page game."""
import time

import pytest

from tiknova import economy, titan
from tiknova.core import app


@pytest.fixture(autouse=True)
def running(api):
    """The streamer has switched the raid on."""
    api.post("/api/titan/config", {"enabled": True})


def state(api):
    return api.get("/api/titan")["state"]


def like(api, user, count=10):
    api.post("/api/simulate", {"type": "like", "username": user, "nickname": user.title(), "count": count})


def chat(api, user, message):
    api.post("/api/simulate", {"type": "chat", "username": user, "nickname": user.title(), "message": message})


def gift(api, user, coins, count=1, name="Rose"):
    api.post("/api/simulate", {"type": "gift", "username": user, "nickname": user.title(), "gift": name, "diamonds": coins, "count": count})


def later(seconds):
    """Let the raid's clock run on."""
    with app.app_context():
        titan.tick(time.time() + seconds)


def strike(api):
    """The Titan announces its attack and lands it."""
    api.post("/api/titan/strike")
    later(titan.CHARGE_SECONDS + 1)


def test_likes_gifts_and_fire_hit_the_titan(api):
    assert state(api)["health"] == titan.FIRST_HEALTH
    like(api, "luna", 40)
    chat(api, "max", "fire")
    gift(api, "mia", 1, count=5)
    now = state(api)
    assert now["health"] == titan.FIRST_HEALTH - 40 - 25 - 50
    assert [(helper["nickname"], helper["damage"]) for helper in now["helpers"]] == [("Mia", 50), ("Luna", 40), ("Max", 25)]
    assert now["raiders"] == 3 and now["phase"] == 1


def test_a_follow_and_a_share_are_hits_too(api):
    api.post("/api/simulate", {"type": "follow", "username": "newbie"})
    api.post("/api/simulate", {"type": "share", "username": "newbie"})
    assert state(api)["health"] == titan.FIRST_HEALTH - 100 - 50


def test_a_viewer_has_to_wait_between_two_spells(api):
    chat(api, "max", "fire")
    chat(api, "max", "!fire")                       # too soon, and an exclamation mark changes nothing
    assert state(api)["health"] == titan.FIRST_HEALTH - 25
    titan._spells["max"] = 0                        # the pause is over
    chat(api, "max", "!FIRE")
    assert state(api)["health"] == titan.FIRST_HEALTH - 50


def test_a_spell_is_not_handed_on_to_the_voice_or_the_chatbot():
    with app.app_context():
        assert titan.on_chat({"username": "max", "nickname": "Max", "message": "shield"}) is True
        assert titan.on_chat({"username": "max", "nickname": "Max", "message": "shield"}) is True     # also while it has no effect yet
        assert titan.on_chat({"username": "max", "nickname": "Max", "message": "nice shield!"}) is False


def test_the_titan_knocks_viewers_out_until_they_type(api):
    for viewer in ("luna", "max", "mia", "yuki"):
        like(api, viewer, 10)
    strike(api)
    down = state(api)["out"]
    assert len(down) == 2                           # about a third of the raid, at least one
    victim, before = down[0]["username"], state(api)["health"]
    like(api, victim, 50)
    assert state(api)["health"] == before           # taps of a knocked-out viewer do not count
    chat(api, victim, "hello")
    like(api, victim, 50)
    assert state(api)["health"] == before - 50 and state(api)["out_count"] == 1


def test_a_gift_counts_even_when_its_sender_is_knocked_out(api):
    like(api, "luna", 10)
    strike(api)
    assert state(api)["out"][0]["username"] == "luna"
    gift(api, "luna", 5)
    assert state(api)["out_count"] == 0 and state(api)["health"] == titan.FIRST_HEALTH - 10 - 50


def test_heal_gets_everyone_back_up(api):
    for viewer in ("luna", "max", "mia", "yuki"):
        like(api, viewer, 10)
    strike(api)
    assert state(api)["out_count"] == 2
    chat(api, "sunny", "heal")
    assert state(api)["out_count"] == 0
    assert any(helper["nickname"] == "Sunny" and helper["damage"] == 2 * titan.HEAL_BONUS for helper in state(api)["helpers"])


def test_nobody_stays_out_for_ever(api):
    like(api, "luna", 10)
    strike(api)
    assert state(api)["out_count"] == 1
    later(titan.OUT_SECONDS + 20)
    assert state(api)["out_count"] == 0


def test_the_shield_blocks_the_strike(api):
    for viewer in ("luna", "max", "mia"):
        like(api, viewer, 10)
    api.post("/api/titan/strike")
    assert state(api)["charge_left"] > 0
    chat(api, "yuki", "shield")
    assert state(api)["shield_by"] == "Yuki"
    later(titan.CHARGE_SECONDS + 1)
    now = state(api)
    assert now["out_count"] == 0 and now["shield_left"] == 0 and now["charge_left"] == 0
    assert any(helper["nickname"] == "Yuki" and helper["damage"] == titan.BLOCK_BONUS for helper in now["helpers"])


def test_a_big_gift_interrupts_the_strike(api):
    like(api, "luna", 10)
    api.post("/api/titan/strike")
    gift(api, "max", titan.STAGGER_COINS)
    assert state(api)["charge_left"] == 0
    later(titan.CHARGE_SECONDS + 1)
    assert state(api)["out_count"] == 0


def test_the_rally_doubles_every_hit(api):
    assert api.post("/api/titan/rally")["state"]["rally_left"] > 0
    like(api, "luna", 10)
    assert state(api)["health"] == titan.FIRST_HEALTH - 20
    assert api.post("/api/titan/rally")["success"] is False     # one rally at a time


def test_the_titan_only_strikes_while_somebody_fights(api):
    later(600)
    assert state(api)["charge_left"] == 0           # nobody is there: it waits
    like(api, "luna", 10)
    with app.app_context():
        titan.tick(time.time() + 1)                 # the next attack is planned …
        titan.tick(time.time() + 80)                # … and announced
    assert state(api)["charge_left"] > 0


def test_a_fallen_titan_pays_its_helpers_and_a_stronger_one_comes(api):
    like(api, "luna", 300)
    chat(api, "max", "fire")
    for _ in range(3):                              # one gift alone never fells a Titan
        gift(api, "whale", 1000, name="Galaxy")
    fallen = state(api)
    assert fallen["health"] == 0 and fallen["fallen_left"] > 0 and fallen["fallen"] == 1
    winners = fallen["last"]["winners"]
    assert [winner["nickname"] for winner in winners] == ["Whale", "Luna", "Max"] and fallen["last"]["helpers"] == 3
    assert abs(sum(winner["coins"] for winner in winners) - 500) <= 3 and winners[0]["coins"] > winners[1]["coins"] > winners[2]["coins"] >= 1
    with app.app_context():
        assert economy.balance("max") >= winners[2]["coins"]
    like(api, "luna", 50)
    assert state(api)["health"] == 0                # nothing to hit while the fall is celebrated
    later(titan.FALLEN_SECONDS + 1)
    following = state(api)
    assert following["level"] == 2 and following["health"] == following["max_health"] >= titan.FIRST_HEALTH
    assert following["helpers"] == [] and following["fallen_left"] == 0


def test_the_next_titan_is_sized_by_steady_fighting_not_by_one_huge_gift(api):
    like(api, "luna", 100)
    for _ in range(4):
        gift(api, "whale", 29999, name="Lion")      # ends the first Titan within moments
    later(titan.FALLEN_SECONDS + 1)
    assert titan.FIRST_HEALTH <= state(api)["max_health"] < 30000


def test_the_raid_survives_a_restart(api):
    like(api, "luna", 123)
    later(10)                                       # the raid is written down every few seconds
    titan.forget()                                  # the app starts again
    now = state(api)
    assert now["health"] == titan.FIRST_HEALTH - 123 and now["helpers"][0]["nickname"] == "Luna"


def test_the_raid_is_off_until_the_streamer_starts_it():
    assert titan.DEFAULTS["enabled"] is False


def test_a_paused_raid_counts_nothing(api):
    assert api.post("/api/titan/config", {"enabled": False})["state"]["enabled"] is False
    like(api, "luna", 100)
    assert state(api)["health"] == titan.FIRST_HEALTH
    with app.app_context():
        assert titan.on_chat({"username": "max", "nickname": "Max", "message": "fire"}) is False     # chat is plain chat again


def test_the_streamer_sets_the_rules(api):
    result = api.post("/api/titan/config", {"fire_word": "!Feuer ", "fire_damage": 40, "minutes": 5000, "reward": -3})
    assert result["config"]["fire_word"] == "feuer" and result["config"]["fire_damage"] == 40
    assert result["config"]["minutes"] == 600 and result["config"]["reward"] == 0
    assert result["state"]["words"]["fire"] == "feuer"
    chat(api, "max", "Feuer")
    assert state(api)["health"] == titan.FIRST_HEALTH - 40
    refused = api.post("/api/titan/config", {"heal_word": "feuer"})
    assert refused["success"] is False and api.get("/api/titan")["config"]["heal_word"] == "heal"


def test_the_streamer_can_skip_a_titan_and_start_over(api, client):
    like(api, "luna", 10)
    skipped = api.post("/api/titan/next")["state"]
    assert skipped["level"] == 2 and skipped["max_health"] > titan.FIRST_HEALTH and skipped["helpers"] == []
    again = api.post("/api/titan/reset")["state"]
    assert again["level"] == 1 and again["health"] == titan.FIRST_HEALTH and again["fallen"] == 0
    assert client.post("/api/titan/dance").status_code == 404


def test_a_game_has_sound_unless_the_streamer_switches_it_off(api):
    assert state(api)["sound"] == {"on": True, "volume": 70, "music": True, "music_volume": 70}      # the rule for every full-page game
    quieter = api.post("/api/titan/config", {"volume": 250, "ambience": False, "music_volume": -4})["state"]["sound"]
    assert quieter == {"on": True, "volume": 100, "music": False, "music_volume": 0}
    assert api.post("/api/titan/config", {"sound": False, "volume": 35})["state"]["sound"] == {"on": False, "volume": 35, "music": False, "music_volume": 0}


def soon(check):
    """Rules act a moment after their event (they run on their own thread)."""
    deadline = time.time() + 3
    while time.time() < deadline and not check():
        time.sleep(0.02)
    return check()


def rule(api, do, trigger_type="gift", trigger=None):
    return api.post("/api/actions", {"name": "Raid " + do, "trigger_type": trigger_type, "trigger": trigger or {}, "action_type": "titan", "action": {"do": do}})


def test_a_rule_can_call_the_rally(api):
    assert rule(api, "rally")["success"] is True
    gift(api, "luna", 1)
    assert soon(lambda: state(api)["rally_left"] > 0)


def test_a_rule_can_heal_shield_and_let_the_titan_strike(api):
    for viewer in ("luna", "max", "mia"):
        like(api, viewer, 10)
    strike(api)
    assert state(api)["out_count"] == 1
    rule(api, "heal", "chat", {"keyword": "!medic", "match": "command"})
    rule(api, "shield", "chat", {"keyword": "!wall", "match": "command"})
    rule(api, "strike", "chat", {"keyword": "!doom", "match": "command"})
    chat(api, "mod", "!medic")
    assert soon(lambda: state(api)["out_count"] == 0)
    chat(api, "mod", "!doom")
    assert soon(lambda: state(api)["charge_left"] > 0)
    chat(api, "mod", "!wall")
    assert soon(lambda: state(api)["shield_by"] == "Mod")


def test_a_rule_says_why_it_could_not_act_in_the_raid(api):
    api.post("/api/titan/config", {"enabled": False})
    created = rule(api, "rally")
    result = api.post(f"/api/actions/{created['rule']['id']}/test")
    assert result["success"] is False and "switched off" in result["error"]


def test_an_unknown_wish_for_the_raid_becomes_the_rally(api):
    assert rule(api, "explode")["rule"]["action"] == {"do": "rally"}


def test_every_titan_has_what_the_page_needs():
    """The roster in static/js/bosses.js: ten Titans, each with its own name and its own air, and the page knows every kind of air."""
    import os
    import re

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "static", "js", "bosses.js"), encoding="utf-8") as handle:
        source = handle.read()
    with open(os.path.join(root, "templates", "overlays", "titan.html"), encoding="utf-8") as handle:
        page = handle.read()
    roster = source[source.index("window.BOSSES = ["):]
    entries = re.findall(r'\{ id: "(\w+)", name: "([^"]+)", box: "[-\d. ]+", core: \[[\d., ]+\], sky: \["#\w+", "#\w+"\], aura: "[\d, ]+", glow: "[\d, ]+",\s+'
                         r'eyes: \["#\w+", "#\w+", "#\w+"\], motes: "(\w+)", voice: ([\d.]+), note: ([\d.]+), svg: (\w+) \}', roster)
    assert len(entries) == roster.count("{ id:") == 10
    for column in (0, 1, 2, 5):                      # no two share an id, a name, what drifts around them or a drawing
        assert len({entry[column] for entry in entries}) == 10
    for identity, name, motes, voice, note, drawing in entries:
        assert f'data-motes="{motes}"' in page, name
        assert 0.5 <= float(voice) <= 1.3 and 30 <= float(note) <= 70, name
        body = source[source.index(f"const {drawing} = `"):]
        body = body[:body.index("`;")]
        assert "core-glow" in body and "<defs>" in body, name


def test_one_game_runs_at_a_time(api):
    """The games share the chat: switching one on switches the others off."""
    assert api.get("/api/titan")["state"]["enabled"] is True
    answer = api.post("/api/clash/config", {"enabled": True})
    assert answer["state"]["enabled"] is True and answer["stopped"] == ["Titan Raid"]
    assert api.get("/api/titan")["state"]["enabled"] is False
    assert api.post("/api/clash/config", {"volume": 40})["stopped"] == []             # only switching on does it
    assert api.post("/api/titan/config", {"enabled": True})["stopped"] == ["Star Clash"]
    assert api.get("/api/clash")["state"]["enabled"] is False and api.get("/api/clash")["config"]["volume"] == 40
