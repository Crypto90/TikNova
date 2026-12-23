"""Vault: chat cracks a code together, attempt by attempt."""
import random

import pytest

from tiknova import economy, vault
from tiknova.core import app


class Clock:
    """Time that only moves when a test moves it."""
    now = 1_800_000_000.0

    def __call__(self):
        return self.now


@pytest.fixture(autouse=True)
def game(api, monkeypatch):
    """The streamer has switched the game on; viewers do not have to wait between two codes."""
    clock = Clock()
    monkeypatch.setattr(vault, "clock", clock)
    monkeypatch.setattr(vault, "_rng", random.Random(5))
    api.post("/api/vault/config", {"enabled": True, "cooldown": 0, "reward": 100, "helper_share": 10})
    return clock


def state(api):
    return api.get("/api/vault")["state"]


def code():
    with app.app_context():
        return list(vault._load()["code"])


def typed(digits):
    return "".join(str(digit) for digit in digits)


def chat(api, clock, user, message):
    """A viewer types something; the vault has had time to show its last answer."""
    clock.now += vault.STEP_SECONDS
    return api.sim(type="chat", username=user, nickname=user.title(), message=typed(message) if isinstance(message, list) else message)


def another(right, top):
    """A code that is not the right one."""
    return [digit % top + 1 for digit in right]


def run(clock, seconds):
    with app.app_context():
        for _ in range(round(seconds * 4)):
            clock.now += 0.25
            vault.tick()


def test_the_vault_says_how_close_a_code_is():
    assert vault.judge([3, 1, 4, 2], [3, 1, 4, 2]) == (4, 0)
    assert vault.judge([3, 1, 4, 2], [2, 4, 1, 3]) == (0, 4)
    assert vault.judge([3, 1, 4, 2], [3, 4, 5, 5]) == (1, 1)
    assert vault.judge([3, 3, 1, 2], [3, 1, 3, 3]) == (1, 2)     # a digit counts as often as the code has it
    assert vault.judge([1, 1, 2, 2], [3, 4, 5, 6]) == (0, 0)


def test_a_code_is_read_from_chat():
    assert vault.read("3142", 4, 6) == [3, 1, 4, 2] and vault.read(" 3 1 4 2 ", 4, 6) == [3, 1, 4, 2]
    assert vault.read("314", 4, 6) is None and vault.read("3147", 4, 6) is None and vault.read("3140", 4, 6) is None and vault.read("31a2", 4, 6) is None and vault.read("hello", 4, 6) is None


def test_every_level_locks_a_code_of_its_shape():
    for level, (digits, top, repeats, attempts) in enumerate(vault.LEVELS, 1):
        for _ in range(60):
            locked = vault._lock_up(level)
            assert len(locked["code"]) == digits and all(1 <= digit <= top for digit in locked["code"]) and locked["left"] == attempts
            assert repeats or len(set(locked["code"])) == digits
    assert [vault._shape(level)["digits"] for level in (1, 9)] == [3, 6]


def test_switched_off_it_takes_no_code(api, game):
    api.post("/api/vault/config", {"enabled": False})
    chat(api, game, "mia", code())
    assert state(api)["tried"] == 0 and state(api)["phase"] == "open"


def test_chat_works_the_code_out_and_the_cracker_and_the_helpers_are_paid(api, game):
    now = state(api)
    assert (now["phase"], now["vault"], now["level"], now["digits"], now["top"], now["repeats"], now["left"], now["code"]) == ("open", 1, 1, 3, 5, False, 8, None)
    right = code()
    wrong = another(right, 5)
    chat(api, game, "mia", wrong)
    chat(api, game, "max", "hello chat")                    # no code: the vault does not care
    chat(api, game, "max", wrong)                           # tried already: no attempt is wasted on it
    now = state(api)
    assert now["left"] == 7 and now["tried"] == 1 and now["helpers"] == 1
    assert (now["tries"][0]["nickname"], now["tries"][0]["guess"], now["tries"][0]["exact"], now["tries"][0]["near"]) == ("Mia", wrong, *vault.judge(right, wrong))
    chat(api, game, "max", [right[1], right[0], right[2]])  # two digits swapped
    assert (state(api)["tries"][1]["exact"], state(api)["tries"][1]["near"]) == (1, 2)
    chat(api, game, "tom", right)
    now = state(api)
    assert now["phase"] == "cracked" and now["code"] == right and now["cracked"] == 1 and now["champions"][0]["nickname"] == "Tom"
    assert now["last"]["cracker"]["nickname"] == "Tom" and now["last"]["cracker"]["coins"] == 100 and now["last"]["tried"] == 3 and now["last"]["paid"] == 2 and now["last"]["share"] == 10
    with app.app_context():
        assert (economy.balance("tom"), economy.balance("mia"), economy.balance("max")) == (100, 10, 10)
    chat(api, game, "eva", right)                           # the vault is open: nothing more to crack
    assert state(api)["tried"] == 3
    run(game, vault.PAUSE_SECONDS)
    now = state(api)
    assert (now["phase"], now["vault"], now["level"], now["digits"], now["tried"], now["code"]) == ("open", 2, 2, 4, 0, None)       # the next one is harder
    assert now["reward"] == 125                             # and worth a quarter more


def test_a_vault_that_runs_out_of_attempts_stays_shut_and_the_next_one_is_easier(api, game):
    api.post("/api/vault/config", {"level": 3})
    api.post("/api/vault/reset")
    right, tried = code(), []
    assert state(api)["level"] == 3 and state(api)["left"] == 10
    for number in range(200):
        guess = [number // 36 % 6 + 1, number // 6 % 6 + 1, number % 6 + 1, 1]
        if guess != right and state(api)["phase"] == "open":
            chat(api, game, "viewer%d" % number, guess)
            tried.append(guess)
    now = state(api)
    assert now["phase"] == "shut" and now["left"] == 0 and len(tried) == 10 and now["code"] == right and now["last"]["cracker"] is None and now["cracked"] == 0
    with app.app_context():
        assert economy.balance("viewer0") == 0              # nobody is paid for a vault that stayed shut
    run(game, vault.PAUSE_SECONDS)
    assert (state(api)["phase"], state(api)["level"], state(api)["vault"]) == ("open", 2, 2)


def test_the_vault_takes_one_code_at_a_time_and_a_viewer_waits_between_two(api, game):
    right = code()
    first, second, third = another(right, 5), another(another(right, 5), 5), another(another(another(right, 5), 5), 5)
    chat(api, game, "mia", first)
    api.sim(type="chat", username="max", nickname="Max", message=typed(second))       # at once: the vault is still showing its answer, so this code waits
    assert state(api)["tried"] == 1 and [one["nickname"] for one in state(api)["waiting"]] == ["Max"]
    run(game, vault.STEP_SECONDS)
    assert state(api)["tried"] == 2 and state(api)["waiting"] == []
    api.post("/api/vault/config", {"cooldown": 30})
    chat(api, game, "max", third)                           # max had his turn a moment ago
    assert state(api)["tried"] == 2
    game.now += 30
    chat(api, game, "max", third)
    assert state(api)["tried"] == 3


def test_likes_add_attempts_up_to_a_limit(api, game):
    assert state(api)["left"] == 8 and state(api)["meter"] == 0
    api.sim(type="like", username="max", nickname="Max", count=vault.FIRST_COST // 5)
    assert state(api)["meter"] == 0.2
    for _ in range(vault.EXTRA_MOST):
        api.sim(type="like", username="max", nickname="Max", count=vault.FIRST_COST)
    now = state(api)
    assert now["left"] == 8 + vault.EXTRA_MOST and now["attempts"] == 8 + vault.EXTRA_MOST and now["can_add"] is False
    api.sim(type="like", username="max", nickname="Max", count=vault.FIRST_COST * 3)
    assert state(api)["left"] == 8 + vault.EXTRA_MOST and state(api)["meter"] == 1       # full, and it stays that way


def test_a_gift_shows_a_digit_but_never_more_than_half_of_them(api, game):
    api.post("/api/vault/config", {"level": 4})
    api.post("/api/vault/reset")                            # four digits: two can be shown
    right = code()
    for _ in range(2):
        api.sim(type="gift", username="mia", nickname="Mia", gift="Rose", diamonds=1, count=1)
    now = state(api)
    assert len(now["shown"]) == 2 and all(right[int(place)] == digit for place, digit in now["shown"].items()) and now["left"] == 10 and now["helpers"] == 1
    api.sim(type="gift", username="mia", nickname="Mia", gift="Galaxy", diamonds=1000, count=1)      # however big: the third gift is an attempt
    assert len(state(api)["shown"]) == 2 and state(api)["left"] == 11


def test_the_streamer_locks_a_vault_and_helps_or_gives_up(api, game):
    assert api.post("/api/vault/hide", {"code": "12"})["success"] is False and api.post("/api/vault/hide", {"code": "1203"})["success"] is False
    now = api.post("/api/vault/hide", {"code": "9 9 1 2"})["state"]
    assert (now["vault"], now["digits"], now["top"], now["repeats"], now["left"], now["set_by"], now["level"]) == (2, 4, 9, True, 10, "streamer", 1)
    assert code() == [9, 9, 1, 2]
    assert api.post("/api/vault/extra")["state"]["left"] == 11
    now = api.post("/api/vault/show")["state"]
    assert now["phase"] == "shut" and now["code"] == [9, 9, 1, 2] and api.post("/api/vault/show")["success"] is False
    run(game, vault.PAUSE_SECONDS)
    assert state(api)["level"] == 1 and state(api)["set_by"] == ""       # the streamer's vault does not move the level
    now = api.post("/api/vault/new")["state"]
    assert now["vault"] == 4 and now["phase"] == "open" and now["tried"] == 0
    assert api.post("/api/vault/dance")["success"] is False


def test_settings_stay_inside_their_limits_and_a_restart_loses_nothing(api, game):
    stored = api.post("/api/vault/config", {"reward": -5, "helper_share": 500, "cooldown": 9999, "level": 40, "volume": 400})["config"]
    assert (stored["reward"], stored["helper_share"], stored["cooldown"], stored["level"], stored["volume"]) == (0, 100, 600, 9, 100)
    api.post("/api/vault/config", {"cooldown": 0})
    right = code()
    chat(api, game, "mia", another(right, 5))
    with app.app_context():
        vault._save()
    vault.forget()                                          # the app starts again
    assert code() == right and state(api)["tried"] == 1 and state(api)["left"] == 7


def test_the_page_is_there_and_listed(client):
    page = client.get("/overlay/vault")
    assert page.status_code == 200 and "vault_updated" in page.get_data(as_text=True)
    assert any(overlay["id"] == "vault" for overlay in client.get("/api/overlays").get_json()["overlays"])
