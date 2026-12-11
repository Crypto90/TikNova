"""Translation: the chat in the streamer's language (the original stays), answers in the viewer's language."""
import pytest

from tiknova import translate, tts
from tiknova.core import app

SPANISH = {"Hola amigos, me encanta tu stream": "Hello friends, I love your stream", "¿De dónde eres?": "Where are you from?"}
ENGLISH_TO_SPANISH = {"Thank you, I am from Germany": "Gracias, soy de Alemania"}


@pytest.fixture()
def service(monkeypatch):
    """A translation service that knows a few sentences and counts how often it is asked."""
    asked = []

    def google(text, target, source):
        asked.append((text, target))
        if text in SPANISH and target == "en":
            return SPANISH[text], "es"
        if text in ENGLISH_TO_SPANISH and target == "es":
            return ENGLISH_TO_SPANISH[text], "en"
        return text, target                    # already in the language asked for
    monkeypatch.setattr(translate, "_google", google)
    return asked


def translated_events(page):
    return [data for name, data in page.events() if name == "chat_translated"]


def work():
    with app.app_context():
        return translate.process_pending()


def test_the_translator_says_which_language_it_found_and_has_a_second_service(api, service, monkeypatch):
    answer = api.post("/api/translate", {"text": "¿De dónde eres?", "target": "en"})
    assert (answer["translated"], answer["language"], answer["language_name"]) == ("Where are you from?", "es", "Spanish")
    assert api.post("/api/translate", {"text": "  ", "target": "en"})["success"] is False

    def down(text, target, source):
        raise OSError("no answer")
    monkeypatch.setattr(translate, "_google", down)
    monkeypatch.setattr(translate, "_google_second", down)
    monkeypatch.setattr(translate, "_mymemory", lambda text, target, source: ("Good morning", "de"))
    third = api.post("/api/translate", {"text": "Guten Morgen", "target": "en"})
    assert (third["translated"], third["language_name"]) == ("Good morning", "German")
    monkeypatch.setattr(translate, "_mymemory", down)
    assert "No translation service answered" in api.post("/api/translate", {"text": "Bonjour", "target": "en"})["error"]


def test_chat_is_translated_and_the_original_stays(api, service, sockets):
    dashboard = sockets("dashboard")
    api.post("/api/translate/config", {"chat": True, "my_language": "en"})
    api.sim(type="chat", message="Hola amigos, me encanta tu stream", username="lucia", nickname="Lucía")
    api.sim(type="chat", message="This is already English", username="bob")
    api.sim(type="chat", message="!coins", username="lucia")                  # commands are left alone
    api.sim(type="chat", message="ok", username="bob")                        # too short to be worth it
    assert work() == 2
    events = translated_events(dashboard)
    assert len(events) == 1
    assert (events[0]["message"], events[0]["translated"], events[0]["language"], events[0]["language_name"]) == (
        "Hola amigos, me encanta tu stream", "Hello friends, I love your stream", "es", "Spanish")
    rows = {m["message"]: m for m in api.get("/api/chat")["messages"]}
    spanish = rows["Hola amigos, me encanta tu stream"]                        # the original is what is stored as the message
    assert (spanish["translated"], spanish["language"], spanish["id"]) == ("Hello friends, I love your stream", "es", events[0]["id"])
    assert (rows["This is already English"]["translated"], rows["This is already English"]["language"]) == ("", "en")
    assert rows["!coins"]["translated"] == "" and len(service) == 2
    found = api.get("/api/chat?search=love your stream")["messages"]           # found by its translation too
    assert [m["message"] for m in found] == ["Hola amigos, me encanta tu stream"]


def test_nothing_is_translated_while_it_is_switched_off_and_the_same_text_is_asked_once(api, service):
    api.sim(type="chat", message="Hola amigos, me encanta tu stream", username="lucia")
    assert work() == 0 and service == []
    api.post("/api/translate/config", {"chat": True})
    for _ in range(3):
        api.sim(type="chat", message="Hola amigos, me encanta tu stream", username="lucia")
    assert work() == 3 and len(service) == 1


def test_a_fast_chat_is_translated_up_to_the_limit(api, service, sockets):
    dashboard = sockets("dashboard")
    api.post("/api/translate/config", {"chat": True, "per_minute": 2})
    for number in range(5):
        api.sim(type="chat", message=f"Hola amigos número {number}", username="lucia")
    work()
    assert len(service) == 2 and translated_events(dashboard) == []            # the made-up service leaves these as they are


def test_an_answer_goes_out_in_the_viewers_language(api, service, sockets, monkeypatch):
    overlay = sockets("subtitles")
    spoken = []
    monkeypatch.setattr(tts, "speak", lambda text, voice=None, volume=None: spoken.append((text, voice)))
    monkeypatch.setattr(tts, "all_voices", lambda: [
        {"id": "edge:en-US-AriaNeural", "label": "Aria", "group": "Microsoft", "locale": "en-US", "gender": "Female"},
        {"id": "es_002", "label": "Spanish - Male", "group": "Spanish", "locale": "es-ES", "gender": "Male"},
        {"id": "edge:es-ES-ElviraNeural", "label": "Elvira", "group": "Microsoft", "locale": "es-ES", "gender": "Female"}])
    api.post("/api/translate/config", {"chat": True})
    assert "does not know this viewer's language" in api.post("/api/translate/reply", {"text": "Hello", "username": "lucia"})["error"]
    api.sim(type="chat", message="¿De dónde eres?", username="lucia", nickname="Lucía")
    work()
    answer = api.post("/api/translate/reply", {"text": "Thank you, I am from Germany", "username": "lucia"})["reply"]
    assert (answer["translated"], answer["language"], answer["to"], answer["spoken"], answer["posted"]) == (
        "Gracias, soy de Alemania", "es", "Lucía", True, False)
    assert spoken == [("Gracias, soy de Alemania", "edge:es-ES-ElviraNeural")]
    subtitles = [data for name, data in overlay.events() if name == "subtitle"]
    assert [(s["text"], s["original"], s["to"], s["language_name"]) for s in subtitles] == [
        ("Gracias, soy de Alemania", "Thank you, I am from Germany", "Lucía", "Spanish")]
    api.post("/api/translate/config", {"voices": {"es": "es_002"}, "reply_show": False})
    api.post("/api/translate/reply", {"text": "Thank you, I am from Germany", "language": "es"})       # a language chosen by hand, own voice
    assert spoken[-1] == ("Gracias, soy de Alemania", "es_002") and len([1 for n, _ in overlay.events() if n == "subtitle"]) == 0
    assert api.post("/api/translate/reply", {"text": "  ", "language": "es"})["success"] is False


def test_speech_can_read_chat_in_the_streamers_language(api, service, run_now, monkeypatch):
    said = []
    monkeypatch.setattr(tts, "speak", lambda text, voice=None, volume=None: said.append(text))
    api.post("/api/tts/config", {"enabled": True, "prefix": "", "read_name": True, "user_cooldown": 0, "read_translation": True})
    api.sim(type="chat", message="Hola amigos, me encanta tu stream", username="lucia", nickname="Lucía")
    api.sim(type="chat", message="This is already English", username="bob", nickname="Bob")
    assert said == ["Lucía says Hello friends, I love your stream", "Bob says This is already English"]
    assert api.get("/api/tts/log")["log"][0]["status"] == "read in your language"


def test_language_names_and_spellings():
    assert translate.code_of("ZH-cn") == "zh-CN" and translate.code_of("iw") == "he" and translate.name_of("pt") == "Portuguese"
    assert translate.same_language("ES", "es") and not translate.same_language("", "es") and not translate.same_language("zh-CN", "zh-TW")


def test_the_settings_are_kept_and_checked(api):
    saved = api.post("/api/translate/config", {"my_language": "DE", "chat": True, "per_minute": 99999, "reply_seconds": 1, "voices": {"xx": "v", "fr": "fr_001"}})["config"]
    assert (saved["my_language"], saved["my_language_name"], saved["chat"], saved["per_minute"], saved["reply_seconds"], saved["voices"]) == (
        "de", "German", True, 600, 2, {"fr": "fr_001"})
    assert api.post("/api/translate/config", {"my_language": "klingon"})["config"]["my_language"] == "de"
    assert {"code": "es", "name": "Spanish"} in api.get("/api/translate/config")["languages"]


def test_the_app_remembers_which_language_a_viewer_writes_in(api, service):
    api.post("/api/translate/config", {"chat": True})
    assert api.get("/api/translate/language?username=lucia")["language"] == ""
    api.sim(type="chat", message="¿De dónde eres?", username="lucia")
    api.sim(type="chat", message="This is already English", username="bob")
    work()
    assert api.get("/api/translate/language?username=lucia") ["language_name"] == "Spanish"
    assert api.get("/api/translate/language?username=bob")["language"] == "en"        # also for viewers who write in my language
    translate._languages.clear()                                                      # after a restart the chat log still knows
    assert api.get("/api/translate/language?username=lucia")["language"] == "es"


class Answer:
    def __init__(self, data):
        self._data = data

    def json(self):
        return self._data

    def raise_for_status(self):
        pass


def test_every_service_finds_out_the_language_itself(monkeypatch):
    """Version 2.0.1 told its second service that a text of unknown language was English, and got it back unchanged."""
    asked = []

    def get(url, params=None, **_kwargs):
        asked.append((url.split("/")[2], dict(params)))
        if "translate.googleapis.com" in url:
            return Answer([[["How are you today?", "wie geht es dir heute?", None, None, 10]], None, "de"])
        if "clients5.google.com" in url:
            return Answer([["How are you today?", "de"]])
        return Answer({"responseStatus": 200, "responseData": {"translatedText": "How are you today?", "detectedLanguage": "de-DE"}})
    monkeypatch.setattr(translate.requests, "get", get)
    for service in (translate._google, translate._google_second, translate._mymemory):
        assert service("wie geht es dir heute?", "en", "auto") == ("How are you today?", "de")
    assert [params.get("sl") or params.get("langpair") for _host, params in asked] == ["auto", "auto", "Autodetect|en"]

    def refused(url, params=None, **_kwargs):
        return Answer({"responseStatus": 429, "responseData": {"translatedText": "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY"}})
    monkeypatch.setattr(translate.requests, "get", refused)
    with pytest.raises(ValueError):
        translate._mymemory("wie geht es dir heute?", "en", "auto")
    assert translate.code_of("de-DE") == "de" and translate.code_of("pt-BR") == "pt"
