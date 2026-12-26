"""The app in other languages: pages, catalogues, the setting, and the rules that keep them complete."""
import ast
import collections
import glob
import importlib.util
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from flask import render_template

from tiknova import i18n, pages
from tiknova.core import VERSION, app

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOLDER = os.path.join(ROOT, "static", "i18n")
MARK = re.compile(r"\{[A-Za-z0-9_]*\}|<\s*/?\s*\d+\s*/?\s*>")
CODES = sorted(os.path.basename(path)[:-5] for path in glob.glob(os.path.join(FOLDER, "*.json")) if not os.path.basename(path).startswith("_"))


def catalogue(code):
    with open(os.path.join(FOLDER, code + ".json"), encoding="utf-8") as handle:
        return json.load(handle)


def texts():
    with open(os.path.join(FOLDER, "_texts.json"), encoding="utf-8") as handle:
        return json.load(handle)


@pytest.fixture()
def made_up(monkeypatch):
    """A language that exists only in this test."""
    words = {
        "Save": "Sichern",
        "Type a name": "Namen tippen",
        "Open the <1>Live</1> tab and type <2/> in chat.": "Im Chat <2/> tippen und den Tab <1>Live</1> öffnen.",
        "Nothing here yet.": "Noch <nichts> hier.",
    }
    monkeypatch.setitem(i18n._catalogues, "xx", words)
    i18n._pages.clear()
    return words


@pytest.fixture()
def build():
    """scripts/i18n_build.py, the script that collects the texts."""
    spec = importlib.util.spec_from_file_location("i18n_build", os.path.join(ROOT, "scripts", "i18n_build.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def dashboard():
    with app.test_request_context("/"):
        return render_template("dashboard.html", version=VERSION)


def tags(page):
    return collections.Counter(match.lower() for match in re.findall(r"<\s*(/?[a-zA-Z][a-zA-Z0-9]*)", re.sub(r"<script\b.*?</script\s*>", "", page, flags=re.S)))


# ── A page in another language ───────────────────────────────────────────────

def test_a_page_is_translated_text_by_text(made_up):
    page = '<html lang="en"><body><button title="Save">Save</button><input placeholder="Type a name"><p>Nothing here yet.</p></body></html>'
    out = i18n.localize_html(page, "xx")
    assert '<html lang="xx">' in out
    assert '<button title="Sichern">Sichern</button>' in out
    assert 'placeholder="Namen tippen"' in out
    assert "<p>Noch &lt;nichts&gt; hier.</p>" in out            # a translation can never become markup


def test_a_sentence_with_tags_inside_stays_one_sentence(made_up):
    page = '<p>Open the <b class="x">Live</b> tab and type <code>!hello</code> in chat.</p>'
    assert i18n.localize_html(page, "xx") == '<p>Im Chat <code>!hello</code> tippen und den Tab <b class="x">Live</b> öffnen.</p>'
    assert i18n.collect_html(page) == ["Open the <1>Live</1> tab and type <2/> in chat."]


def test_scripts_and_marked_parts_are_left_alone(made_up):
    page = '<p data-notranslate>Save</p><pre>Save</pre><script>const label = "Save";</script><style>.Save { color: red }</style><textarea>Save</textarea>'
    assert i18n.localize_html(page, "xx") == page
    assert i18n.collect_html(page) == []


def test_english_and_unknown_texts_stay_as_they_are(made_up):
    page = "<p>Save</p><p>A text nobody translated.</p>"
    assert i18n.localize_html(page, "en") == page
    assert i18n.localize_html(page, "xx") == "<p>Sichern</p><p>A text nobody translated.</p>"


def test_texts_the_server_sends_are_translated(made_up):
    assert i18n.t("Save", "xx") == "Sichern"
    assert i18n.t("Not in the list", "xx") == "Not in the list"
    assert i18n.localize({"label": "Save", "choices": ["Save", "Other"], "count": 3}, "xx") == {"label": "Sichern", "choices": ["Sichern", "Other"], "count": 3}


# ── The catalogues that ship with the app ────────────────────────────────────

def test_there_is_a_catalogue_for_every_offered_language():
    assert set(CODES) == set(i18n.NAMES) - {i18n.SOURCE}


@pytest.mark.parametrize("code", CODES)
def test_a_catalogue_keeps_every_gap_and_tag_of_its_english_text(code):
    for english, translated in catalogue(code).items():
        english = english.removesuffix(i18n.FEW)
        assert isinstance(translated, str) and translated.strip(), english
        normal = lambda text: sorted(re.sub(r"\s+", "", mark) for mark in MARK.findall(text))  # noqa: E731
        assert normal(english) == normal(translated), (code, english, translated)


@pytest.mark.parametrize("code", CODES)
def test_a_catalogue_covers_the_app(code, build):
    """Every text, and in the languages with a form of their own for a few of something that form as well."""
    known, wanted = set(catalogue(code)), set(texts())
    if code in build.FEW:
        wanted |= {many + i18n.FEW for many in build.counted()}
    assert known == wanted, f"{code}: missing {sorted(wanted - known)[:5]}, too many {sorted(known - wanted)[:5]} - run python scripts/i18n_build.py"


@pytest.mark.parametrize("code", CODES)
def test_what_has_to_be_typed_is_not_translated(code):
    """The app knows !giveaway open, not !sorteo abrir."""
    for english, translated in catalogue(code).items():
        for word in re.findall(r"![a-z]{2,}", english):
            assert word in translated, (english, translated)


@pytest.mark.parametrize("code", CODES)
def test_no_list_offers_the_same_words_twice(code):
    """In French, followers and subscribers were both called "Abonnés"."""
    words = catalogue(code)
    lists = [[" ".join(option.split()) for option in re.findall(r"<option[^>]*>([^<]*)<", block)] for block in re.findall(r"<select.*?</select>", dashboard(), re.S)]
    lists += [[choice[1] for choice in option.get("choices", [])] for overlay in pages.OVERLAYS for option in overlay["options"]]
    for options in lists:
        shown = {}
        for option in dict.fromkeys(options):
            shown.setdefault(words.get(option, option).casefold(), []).append(option)
        assert [same for same in shown.values() if len(same) > 1] == []


@pytest.mark.parametrize("code", CODES)
def test_the_dashboard_keeps_its_structure_in_every_language(code):
    english = dashboard()
    translated = i18n.localize_html(english, code)
    assert f'<html lang="{code}"' in translated
    assert tags(translated) == tags(english)
    assert translated != english


def test_the_list_of_texts_is_up_to_date(build):
    """A text added to the app has to reach the language files: python scripts/i18n_build.py"""
    collected, stored = set(build.collect()), set(texts())
    assert collected == stored, f"new: {sorted(collected - stored)[:8]}, gone: {sorted(stored - collected)[:8]} - run python scripts/i18n_build.py"


def test_scripts_do_not_glue_sentences_together(build):
    """ "Said in " + language reads wrong in most languages. A sentence is one text with gaps: TN.t("Said in {0}", [language])."""
    for path in build.scripts():
        with open(path, encoding="utf-8") as handle:
            source = re.sub(r"//[^\n]*", "", build.NOISE.sub("", handle.read()))
        assert build.from_glued(source) == [], os.path.basename(path)


# ── The setting ──────────────────────────────────────────────────────────────

def test_the_language_can_be_chosen(api, client):
    first = api.get("/api/i18n")
    assert first["chosen"] == "" and {"en", "de"} <= {entry["code"] for entry in first["languages"]}
    assert api.post("/api/i18n", {"language": "de"})["language"] == "de"
    assert 'lang="de"' in client.get("/").get_data(as_text=True)
    script = client.get("/i18n.js").get_data(as_text=True)
    assert 'window.TN_LANG = "de"' in script and "Einstellungen" in script
    assert api.post("/api/i18n", {"language": "klingon"})["chosen"] == "de"      # an unknown language changes nothing
    assert api.post("/api/i18n", {"language": "en"})["language"] == "en"
    assert 'lang="en"' in client.get("/").get_data(as_text=True)
    assert api.post("/api/i18n", {"language": ""})["chosen"] == ""               # back to the computer's language


@pytest.mark.parametrize("tag, expected", [("de_DE", "de"), ("de-AT", "de"), ("pt-BR", "pt"), ("zh-Hans-CN", "zh-CN"), ("zh_TW", "zh-TW"), ("zh-Hant-HK", "zh-TW"),
                                           ("fil-PH", "tl"), ("en-GB", "en"), ("nb-NO", "en"), ("", "en")])
def test_the_app_follows_the_language_of_the_computer(monkeypatch, api, tag, expected):
    monkeypatch.delenv("TIKNOVA_LANGUAGE")
    monkeypatch.setattr(i18n, "_tag", tag)
    assert api.get("/api/i18n")["language"] == expected
    assert api.post("/api/i18n", {"language": "fr"})["language"] == "fr"         # a choice wins over the computer


def test_overlay_and_dock_names_come_in_the_chosen_language(api):
    api.post("/api/i18n", {"language": "de"})
    words = catalogue("de")
    overlays = api.get("/api/overlays")["overlays"]
    assert [overlay["name"] for overlay in overlays] == [words.get(overlay["name"], overlay["name"]) for overlay in pages.OVERLAYS]
    assert any(overlay["name"] != source["name"] for overlay, source in zip(overlays, pages.OVERLAYS))
    assert api.get("/api/docks")["docks"][0]["name"] == words[pages.DOCKS[0]["name"]]


def test_the_stream_may_speak_another_language_than_the_app(api, client, sockets):
    """A streamer in Germany with an audience in Spain."""
    page = sockets("alerts")
    api.post("/api/i18n", {"language": "de"})
    assert page.events()[-1] == ("language_changed", {"language": "de", "audience": "de"})               # as long as nothing else is chosen
    said = api.post("/api/i18n", {"audience": "es"})
    assert (said["language"], said["audience"], said["chosen_audience"]) == ("de", "es", "es")
    assert page.events()[-1] == ("language_changed", {"language": "de", "audience": "es"})
    assert 'window.TN_LANG = "de"' in client.get("/i18n.js").get_data(as_text=True)
    script = client.get("/i18n.js?for=viewers").get_data(as_text=True)
    assert 'window.TN_LANG = "es"' in script and 'window.TN_FOR = "viewers"' in script
    overlay = client.get("/overlay/poll").get_data(as_text=True)
    assert '<html lang="es"' in overlay and '<script src="/i18n.js?for=viewers"></script>' in overlay
    spanish = catalogue("es")
    assert spanish["Winner"] in client.get("/overlay/coinmatch").get_data(as_text=True)
    api.post("/api/games/poll/start")
    tips = api.get("/api/interactions")["interactions"]
    assert tips[0]["title"] == spanish["Type a number, 1 to {most}"].replace("{most}", "3") or tips[0]["title"].startswith(spanish["Type a number, 1 to {most}"].split("{")[0])
    assert catalogue("de")["Settings"] in client.get("/").get_data(as_text=True)
    api.post("/api/actions/starter")
    rules = api.get("/api/actions")["rules"]
    follow = next(rule for rule in rules if rule["trigger_type"] == "follow")
    assert follow["name"] == catalogue("de")["New follower alert"] and follow["action"]["text"] == spanish["{user} just followed!"]
    assert api.post("/api/i18n", {"audience": ""})["audience"] == "de"


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
@pytest.mark.parametrize("code, numbers", [("ru", "1 one, 2 few, 4 few, 5 many, 11 many, 21 one, 22 few, 0 many"), ("pl", "1 one, 2 few, 5 many, 12 many, 21 many, 22 few"), ("cs", "1 one, 3 few, 5 many, 22 many"),
                                           ("ro", "1 one, 2 few, 19 few, 20 many, 101 few, 0 few"), ("fr", "0 one, 1 one, 2 many"), ("de", "0 many, 1 one, 2 many"), ("en", "0 many, 1 one, 21 many"), ("ja", "1 one, 2 many"), ("tl", "0 many, 1 one, 2 many, 4 many, 21 many")])
def test_a_number_gets_the_form_its_language_wants(client, api, code, numbers):
    api.post("/api/i18n", {"language": code})
    script = "globalThis.window = globalThis;\n" + client.get("/i18n.js").get_data(as_text=True)
    ask = """
window.TN_I18N["{0} things #few"] = "x";
const form = (n) => ({ "{0} thing": "one", "{0} things": "many", "{0} things #few": "few" })[TN_PLURAL(n, "{0} thing", "{0} things")];
console.log(process.argv.slice(2).map((n) => n + " " + form(Number(n))).join(", "));
if (TN_PLURAL(21, "one thing", "{0} things") !== "{0} things") throw new Error("a text without the number was used for 21");
"""
    said = subprocess.run(["node", "-", *[pair.split()[0] for pair in numbers.split(", ")]], input=script + ask, capture_output=True, text=True, encoding="utf-8")
    assert said.stdout.strip() == numbers, said.stderr


def test_a_dock_speaks_the_chosen_language(api, client):
    api.post("/api/i18n", {"language": "de"})
    page = client.get("/dock/chat").get_data(as_text=True)
    assert 'lang="de"' in page and '<script src="/i18n.js"></script>' in page
    assert catalogue("de")["Say it"] in page


def test_no_sentence_of_the_server_is_left_out_of_the_catalogue():
    """The script that collects the texts goes by how they look. A sentence it does not take for one stays English in every language."""
    root = Path(ROOT)
    known, left = set(json.loads((root / "static" / "i18n" / "_texts.json").read_text(encoding="utf-8"))), []
    for path in [*sorted((root / "tiknova").glob("*.py")), root / "app.py"]:
        if path.name == "audience.py":      # only VacuumAdventure as a game of its own says these, and has them in static/i18n/_alone (tests/test_alone.py)
            continue
        tree, skip = ast.parse(path.read_text(encoding="utf-8")), set()
        for node in ast.walk(tree):
            if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body and isinstance(node.body[0], ast.Expr):
                skip.add(id(node.body[0].value))
            if isinstance(node, ast.Call) and getattr(node.func, "attr", getattr(node.func, "id", "")) in ("debug", "info", "warning", "error", "exception", "critical", "print", "print_help", "add_argument"):
                skip.update(id(part) for value in [*node.args, *(keyword.value for keyword in node.keywords)] for part in ast.walk(value))
            if isinstance(node, ast.JoinedStr):
                skip.update(id(part) for part in ast.walk(node))
            if isinstance(node, ast.Assign) and any(getattr(target, "id", "").endswith("_BEFORE") for target in node.targets):
                skip.update(id(part) for part in ast.walk(node.value))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in skip:
                text = " ".join(node.value.split())
                if re.fullmatch(r"[A-Z][^{}<=]{20,}[.!?]", text) and len(text.split()) > 4 and text not in known:
                    left.append(f"{path.name}:{node.lineno} {text[:90]}")
    assert not left, "\n".join(left)
