"""Typing mistakes are put right before an answer is translated and spoken, and nothing else is changed."""
import types

import pytest

from tiknova import spelling, translate, tts
from tiknova.core import app


def answers(monkeypatch, google=None, languagetool=None):
    """The two services with answers in the form they have. None: the service is down."""
    asked = []

    def reply(content):
        if content is None:
            raise OSError("down")
        return types.SimpleNamespace(raise_for_status=lambda: None, json=lambda: content)

    def get(url, params=None, **_k):
        asked.append(("google", params["q"], params["sl"]))
        return reply(google(params["q"]) if callable(google) else google)

    def post(url, data=None, **_k):
        asked.append(("languagetool", data["text"], data["language"]))
        return reply(languagetool)
    monkeypatch.setattr(spelling, "requests", types.SimpleNamespace(get=get, post=post))
    return asked


def hint(marked):
    return [[["…", "…", None, None, 1]], None, "en", None, None, None, None, [marked, "", [1], None, None, False] if marked else None]


def correct(text, language="en"):
    with app.app_context():
        return spelling.correct(text, language)


def test_mistyped_words_are_put_right(api, monkeypatch):
    asked = answers(monkeypatch, google=hint("Thank you so <b><i>much</i></b> for <b><i>being</i></b> here, I&#39;ll be <b><i>a lot</i></b> better <b><i>tomorrow</i></b>!"))
    assert correct("Thank you so mcuh  for beeing here, I'll be alot better tommorow!") == "Thank you so much  for being here, I'll be a lot better tomorrow!"      # both spaces stay
    assert asked == [("google", "Thank you so mcuh  for beeing here, I'll be alot better tommorow!", "en")]
    answers(monkeypatch, google=hint(None))
    assert correct("Everything is fine") == "Everything is fine"


@pytest.mark.parametrize(("typed", "service_says", "kept"), [
    ("hey zokki tahnks", "hey <b><i>socks</i></b> <b><i>thanks</i></b>", "hey zokki thanks"),                    # the name of a viewer
    ("thx for the Roza gift", "<b><i>the</i></b> for the <b><i>Rosa</i></b> gift", "thx for the Roza gift"),     # slang, and a gift
    ("GG at zokkii.tv and @helo !sr songg", "<b><i>GO</i></b> at <b><i>socks.tv</i></b> and <b><i>@hello</i></b> <b><i>!sir</i></b> <b><i>song</i></b>", "GG at zokkii.tv and @helo !sr song"),
    ("Zokki's song and zokkis cat", "<b><i>Sock's</i></b> song and <b><i>socks</i></b> cat", "Zokki's song and zokkis cat"),
    ("see you at 8pm", "see you at <b><i>8 pm</i></b>", "see you at 8pm"),
    ("hello", "<b><i>Good evening dear friends</i></b>", "hello"),                                               # another sentence is no correction
    ("i love you <3", "<b><i>I</i></b> love you &lt;3", "I love you <3"),
])
def test_what_is_not_a_typing_mistake_stays(api, monkeypatch, typed, service_says, kept):
    from tiknova import gifts
    api.sim(type="chat", username="zokki", nickname="Zokki", message="hi")
    with app.app_context():
        gifts.remember("Roza", "", 1)
    answers(monkeypatch, google=hint(service_says))
    assert correct(typed) == kept


def test_the_second_service_changes_only_what_is_surely_mistyped(api, monkeypatch):
    text = "😀 ich habe gestren Fortnite gespielt und xyzq"
    at = text.index("gestren") + 1                                       # it counts an emoji as two
    asked = answers(monkeypatch, languagetool={"matches": [
        {"offset": at, "length": 7, "replacements": [{"value": "gestern"}]}, {"offset": at + 8, "length": 8, "replacements": [{"value": "Fortsetzte"}]},
        {"offset": at + 30, "length": 4, "replacements": [{"value": "Auto"}]}]})
    assert correct(text, "de") == "😀 ich habe gestern Fortnite gespielt und xyzq"
    assert asked[-1] == ("languagetool", text, "de-DE")
    answers(monkeypatch)
    assert correct("helo") == "helo"                                    # nobody answers: it goes out as it was typed


def test_answers_are_corrected_before_they_are_translated_and_spoken(api, monkeypatch, sockets):
    spoken = []
    monkeypatch.setattr(translate, "_google", lambda text, target, source: (f"[{target}] {text}", "en"))
    monkeypatch.setattr(translate, "voice_for", lambda language: "voice")
    monkeypatch.setattr(tts, "speak", lambda text, voice: spoken.append(text))
    monkeypatch.setattr(spelling, "correct", lambda text, language: text.replace("tahnks", "thanks"))
    overlay = sockets("overlay")
    said = api.post("/api/translate/reply", {"text": "tahnks a lot", "language": "es"})["reply"]
    assert (said["translated"], said["original"], said["corrected"]) == ("[es] thanks a lot", "thanks a lot", "thanks a lot") and spoken == ["[es] thanks a lot"]
    assert [data["original"] for name, data in overlay.events() if name == "subtitle"] == ["thanks a lot"]
    assert api.post("/api/translate/reply", {"text": "tahnks", "language": "en"})["reply"]["translated"] == "thanks"      # in the streamer's own language as well
    assert api.post("/api/translate/reply", {"text": "all good", "language": "es"})["reply"]["corrected"] == ""
    assert api.post("/api/translate", {"text": "tahnks", "target": "fr", "mine": True})["corrected"] == "thanks"
    assert api.post("/api/translate", {"text": "tahnks", "target": "en", "source": "fr"})["corrected"] == ""              # not the streamer's language
    assert api.get("/api/translate/config")["config"]["autocorrect"] is True
    api.post("/api/translate/config", {"autocorrect": False})
    assert api.post("/api/translate/reply", {"text": "tahnks", "language": "es"})["reply"]["translated"] == "[es] tahnks"
