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
    for game in re.findall(r'hosted\.Played\(\s*"([a-z]+)"', backend):          # a 3D game sends its two events under its own name (tiknova/hosted.py)
        sent |= {game + "_event", game + "_updated"}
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


def test_drawings_with_a_front_look_to_the_right():
    """A car drove backwards and a whale swam tail first, because some side views were drawn looking left while the
    effects took them to look right. The rule now: a side view looks RIGHT, and whatever moves it mirrors it when it
    travels left. For each one this names a part that sits at its front, which must lie in the right half."""
    art = read("static", "js", "art.js")
    drawn = dict(re.findall(r"^  A\.([a-z0-9_]+) = '([^']*)';$", art, re.M))
    listed = lambda name: re.findall(r'"([a-z0-9_]+)"', re.search(r"const " + name + r" = \[(.*?)\];", art, re.S).group(1))
    sideways, tumbles = listed("SIDEWAYS"), listed("TUMBLES")
    headings = re.findall(r"([a-z0-9_]+): -?\d+", re.search(r"const HEADINGS = \{(.*?)\};", art).group(1))
    assert len(sideways) >= 9 and len(headings) >= 4 and len(tumbles) >= 20
    everything = sideways + headings + tumbles
    names = set(re.findall(r"^  A\.([a-z0-9_]+) = ", art, re.M))          # with the ones made from another drawing
    assert set(everything) <= names, f"not a drawing: {sorted(set(everything) - names)}"
    assert len(everything) == len(set(everything)), "a drawing may hold itself in one way only"
    front = {                                                            # the part at the front: its x must be > 32
        "car": r'<rect x="([\d.]+)" y="34" width="5.500" height="4.500" rx="2" fill="#fde047"/>',      # the headlight
        "train": r'<circle cx="([\d.]+)" cy="33" r="3.500" fill="#fde047"/>',                         # the lamp
        "bike": r'<circle cx="([\d.]+)" cy="18" r="3" fill="#fde047"/>',                              # the headlight
        "yacht": r'<path fill="url\(#G_cyan\)" d="M([\d.]+) ',                                         # the jib
        "whale": r'<circle cx="([\d.]+)" cy="32" r="2.500" fill="#0f172a"/>',                         # the eye
        "fish": r'<circle cx="([\d.]+)" cy="29" r="3" fill="#0f172a"/>',
        "swan": r'<circle cx="([\d.]+)" cy="15" r="1.800" fill="#0f172a"/>',
        "unicorn": r'<circle cx="([\d.]+)" cy="34" r="2.400" fill="#0f172a"/>',
        "megaphone": r'<path d="M([\d.]+) 22c5 5 5 15 0 20"',                                          # the sound it sends out
        "jet": r'<path fill="#0f172a" d="M([\d.]+) 29h8',                                              # the cockpit
    }
    assert set(sideways) | {"jet"} == set(front), "name the front of every side view here"
    for name, pattern in front.items():
        part = re.search(pattern, drawn[name])
        assert part, f"{name}: its front part was redrawn, name it here again"
        assert float(part.group(1)) > 32, f"{name} looks to the left: draw it looking right"
    # nobody tells the effects which way a drawing looks any more: they ask the drawing library
    pages = all_text("templates/overlays/*.html")
    assert "facing:" not in pages
    fx = read("static", "js", "fx.js")
    for emitter in ("rise", "fly", "pop", "rain", "drift"):
        body = re.search(r"\n    " + emitter + r"\((?:names, )?o\) \{(.*?)\n    \},", fx, re.S).group(1)
        assert "pose(name" in body, f"FX.{emitter} must hold a drawing by its pose"


def test_every_model_a_3d_game_asks_for_exists():
    pages = all_text("templates/overlays/*.html")
    calls = re.findall(r'P3\.models\("([a-z]+)", \[([^\]]*)\]', pages)
    asked = [(game, name) for game, names in calls for name in re.findall(r'"([A-Za-z0-9_/-]+)"', names)]
    assert len(calls) == pages.count("P3.models(") and all(names.strip() for _game, names in calls), "a call was not understood, the pattern is broken"      # a game that builds everything itself asks for none
    for game, name in asked:
        assert os.path.isfile(os.path.join(ROOT, "static", "models", game, name + ".glb")), f"{game}/{name}.glb is missing: run scripts/game_models.py"


def test_every_recorded_sound_a_game_asks_for_exists():
    pages = all_text("templates/overlays/*.html") + all_text("static/js/games/*.js")
    asked = set(re.findall(r'SFX\.(?:sample|bed)\("([a-z0-9-]+)"', pages))
    for table in re.findall(r"const SOUND = \{([^}]*)\}", pages):                # the sound of every effect of a game the streamer plays
        asked |= set(re.findall(r':\s*"([a-z0-9-]+)"', table))
    for stem, count in (("tick-", 5), ("crank-", 3), ("bump-", 2), ("chord-", 8), ("glass-", 3), ("pin-", 3), ("pop-", 3)):               # sounds with takes that are played in turn
        assert f'"{stem}"' in pages
        asked = {name for name in asked if name != stem} | {stem + str(take) for take in range(1, count + 1)}
    assert len(asked) >= 25, "the names of the recorded sounds were not found, the pattern is broken"
    missing = sorted(name for name in asked if not os.path.isfile(os.path.join(ROOT, "static", "sounds", "play", name + ".mp3")))
    assert not missing, f"recorded sounds a game asks for but scripts/game_sounds.py has not made: {missing}"
