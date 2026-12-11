"""The app in other languages: pages, catalogues, the setting, and the rules that keep them complete."""
import collections
import glob
import importlib.util
import json
import os
import re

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
        assert isinstance(translated, str) and translated.strip(), english
        normal = lambda text: sorted(re.sub(r"\s+", "", mark) for mark in MARK.findall(text))  # noqa: E731
        assert normal(english) == normal(translated), (code, english, translated)


@pytest.mark.parametrize("code", CODES)
def test_a_catalogue_covers_the_app(code):
    known, wanted = catalogue(code), texts()
    missing = [text for text in wanted if text not in known]
    assert len(missing) <= len(wanted) * 0.02, f"{code}: {len(missing)} texts are not translated, e.g. {missing[:5]} - run python scripts/i18n_build.py"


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


def test_a_dock_speaks_the_chosen_language(api, client):
    api.post("/api/i18n", {"language": "de"})
    page = client.get("/dock/chat").get_data(as_text=True)
    assert 'lang="de"' in page and '<script src="/i18n.js"></script>' in page
    assert catalogue("de")["Say it"] in page
