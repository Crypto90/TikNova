"""Guards against the two faults that once made most of the app dead:
overlays waiting for events nobody sends, and buttons without a handler."""
import glob
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as handle:
        return handle.read()


def all_text(pattern):
    return "\n".join(read(path) for path in glob.glob(os.path.join(ROOT, pattern), recursive=True))


def test_every_event_a_page_listens_for_is_sent_by_the_server():
    backend = all_text("tiknova/*.py")
    sent = set(re.findall(r'emit(?:_audio)?\(\s*"([a-z_]+)"', backend)) | set(re.findall(r'socketio\.emit\(\s*"([a-z_]+)"', backend))
    pages = all_text("templates/overlays/*.html") + all_text("static/js/dashboard/*.js")
    heard = set(re.findall(r'TN\.on\("([a-z_]+)"', pages)) | set(re.findall(r'socket\.on\("([a-z_]+)"', pages))
    heard -= {"connect", "disconnect"}
    assert heard, "no listeners found, the pattern is broken"
    assert heard <= sent, f"pages listen for events the server never sends: {sorted(heard - sent)}"


def test_every_handler_named_in_the_dashboard_exists():
    markup = all_text("templates/dashboard.html") + all_text("templates/dashboard/*.html") + all_text("static/js/dashboard/*.js")
    used = set(re.findall(r'data-(?:action|change|input|submit)="([a-zA-Z.]+)"', markup))
    defined = set(re.findall(r'(?:TN\.)?on\("([a-zA-Z]+\.[a-zA-Z]+)"', all_text("static/js/dashboard/*.js")))
    assert len(used) > 80, "handler names were not found, the pattern is broken"
    assert used <= defined, f"buttons without a handler: {sorted(used - defined)}"


def test_every_tab_has_a_page_and_a_script():
    shell = read("templates", "dashboard.html")
    tabs = re.findall(r'\("([a-z]+)", "[^"]+", "fa-', shell)
    assert len(tabs) >= 20
    for tab in tabs:
        assert os.path.isfile(os.path.join(ROOT, "templates", "dashboard", tab + ".html")), tab
        assert f'TN.tab("{tab}"' in read("static", "js", "dashboard", tab + ".js"), tab


def test_no_page_loads_anything_from_a_cdn():
    """The app must work offline; only the song player needs YouTube."""
    for path in glob.glob(os.path.join(ROOT, "templates", "**", "*.html"), recursive=True):
        text = open(path, encoding="utf-8").read()
        external = re.findall(r'<(?:script|link)[^>]+(?:src|href)="(https?://[^"]+)"', text)
        assert not external, f"{os.path.relpath(path, ROOT)} loads {external}"


def test_no_element_id_is_used_twice_in_the_dashboard(client):
    page = client.get("/").get_data(as_text=True)
    ids = re.findall(r'\sid="([^"{]+)"', page)
    twice = sorted({i for i in ids if ids.count(i) > 1})
    assert not twice, f"duplicate ids: {twice}"


def test_every_overlay_page_renders(client, api):
    overlays = api.get("/api/overlays")["overlays"]
    assert len(overlays) >= 25
    for overlay in overlays:
        assert client.get(overlay["path"]).status_code == 200, overlay["id"]
    for old in ("coinrain", "physics", "followers", "halving"):
        assert client.get("/overlay/" + old).status_code == 302  # links from older versions still work


def test_the_app_contains_no_emoji():
    """House rule: every picture is our own drawing (static/js/art.js). No emoji
    in pages, scripts, styles or texts the app shows."""
    pictograph = re.compile("[\U0001F000-\U0001FAFF☀-➿⭐⭕⬆️‍★☆]")
    patterns = ["app.py", "tiknova/*.py", "templates/**/*.html", "static/js/dashboard/*.js", "static/js/*.js", "static/css/input.css", "static/css/overlay.css"]
    found = {}
    for pattern in patterns:
        for path in glob.glob(os.path.join(ROOT, pattern), recursive=True):
            if path.endswith(".min.js"):
                continue
            hits = pictograph.findall(open(path, encoding="utf-8").read())
            if hits:
                found[os.path.relpath(path, ROOT)] = len(hits)
    assert not found, f"emoji found: {found}"


def test_every_drawing_an_overlay_asks_for_exists():
    art = read("static", "js", "art.js")
    drawings = set(re.findall(r"A\.([a-z0-9_]+) = ", art))
    assert len(drawings) > 80
    pages = all_text("templates/overlays/*.html") + all_text("static/js/dashboard/*.js")
    asked = set(re.findall(r'(?:TN\.art|ART\.svg|ART\.image|ART\.el)\("([a-z0-9_]+)"', pages))
    assert asked, "no drawing names found, the pattern is broken"
    assert asked <= drawings, f"drawings that do not exist: {sorted(asked - drawings)}"
