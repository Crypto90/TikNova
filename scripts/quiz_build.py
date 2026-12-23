"""Builds the library of facts that Nova Quiz makes its questions from.

    ./venv/bin/python scripts/quiz_build.py [--cache <folder>]
    ./venv/bin/python scripts/quiz_build.py --correct

The facts come from Wikidata (https://www.wikidata.org), whose data is in the public domain (CC0): countries with
their capitals, continents, sizes, currencies and languages, big cities, mountains, rivers, the chemical elements,
and well-known films, series, books, paintings, video games, bands and football clubs. "Well-known" is measured
by the number of Wikipedia languages that have an article about a thing. A few small tables are written by hand
below (the planets, the Olympic Games, the football World Cups, team sports); Wikidata only gives their names.

It writes
    static/quiz/facts.json           the tables: what belongs to what, and the numbers
    static/quiz/names/<code>.json    what every thing is called in a language of the app
A thing without a name in a language is left out of that language's questions. Where Wikidata says that a name
is written the same in every language (a band, a game, many people), that name is used.
The game (tiknova/quiz.py) reads these files; it needs no internet.

What Wikidata has wrong is corrected by hand in scripts/quiz_corrections.py; every build ends with that list. With
--correct only the list is applied, to the files that are there: that needs no internet.

Running this again brings the tables up to date. It needs the internet and takes a few minutes. With --cache the
answers of Wikidata are kept in a folder, so a second run does not ask again.
"""
import hashlib
import http.client
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

import quiz_corrections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "static", "quiz")
ENDPOINT = "https://query.wikidata.org/sparql"
AGENT = "quiz-data-build/1.0"
# The languages of the app (static/i18n), and where Wikidata keeps their names.
LANGUAGES = {code: [code] for code in ("en", "cs", "de", "el", "es", "fr", "hi", "hu", "id", "it", "ja", "ko", "ms", "nl", "pl", "pt", "ro", "ru", "sv", "th", "tl", "tr", "uk", "vi")}
LANGUAGES.update({"zh-CN": ["zh-cn", "zh-hans", "zh"], "zh-TW": ["zh-tw", "zh-hant", "zh"]})
LATIN = {"en", "cs", "de", "es", "fr", "hu", "id", "it", "ms", "nl", "pl", "pt", "ro", "sv", "tl", "tr", "vi"}
CACHE = sys.argv[sys.argv.index("--cache") + 1] if "--cache" in sys.argv else ""

QUERIES = {
    "countries": """SELECT ?item ?capital ?continent ?area ?people ?currency ?language WHERE {
        ?item wdt:P31 wd:Q3624078 ; wdt:P463 wd:Q1065 .
        OPTIONAL { ?item wdt:P36 ?capital }
        OPTIONAL { ?item wdt:P30 ?continent }
        OPTIONAL { ?item p:P2046 ?st . ?st a wikibase:BestRank ; psn:P2046/wikibase:quantityAmount ?area }
        OPTIONAL { ?item wdt:P1082 ?people }
        OPTIONAL { ?item wdt:P38 ?currency }
        OPTIONAL { ?item wdt:P37 ?language } }""",
    "cities": """SELECT ?item ?country ?people ?links WHERE {
        FAMOUS(KIND, 60)
        ?item wdt:P1082 ?people ; wdt:P17 ?country . FILTER(?people > 500000) }""",
    "mountains": """SELECT ?item ?height ?country ?links WHERE {
        VALUES ?name { MOUNTAINS }
        ?item rdfs:label ?name ; wikibase:sitelinks ?links . FILTER(?links > 30)
        ?item p:P2044 ?st . ?st a wikibase:BestRank ; psn:P2044/wikibase:quantityAmount ?height .
        OPTIONAL { ?item wdt:P17 ?country } }""",
    "rivers": """SELECT ?item ?length ?links WHERE {
        FAMOUS(Q4022, 50)
        ?item p:P2043 ?st . ?st a wikibase:BestRank ; psn:P2043/wikibase:quantityAmount ?length }""",
    "elements": """SELECT ?item ?symbol ?number WHERE { ?item wdt:P31 wd:Q11344 ; wdt:P246 ?symbol ; wdt:P1086 ?number }""",
    "films": """SELECT ?item ?maker ?date ?links WHERE {
        FAMOUS(Q11424, 50)
        ?item wdt:P57 ?maker ; wdt:P577 ?date }""",
    "series": """SELECT ?item ?date ?links WHERE {
        FAMOUS(Q5398426, 35)
        ?item wdt:P580 ?date }""",
    "books": """SELECT ?item ?maker ?links WHERE {
        ?item wdt:VIA wd:KIND ; wikibase:sitelinks ?links . FILTER(?links > 40)
        ?item wdt:P50 ?maker }""",
    "paintings": """SELECT ?item ?maker ?links WHERE {
        ?item wdt:P31 wd:Q3305213 ; wikibase:sitelinks ?links . FILTER(?links > 28)
        ?item wdt:P170 ?maker }""",
    "games": """SELECT ?item ?maker ?date ?links WHERE {
        ?item wdt:P31 wd:Q7889 ; wikibase:sitelinks ?links . FILTER(?links > 22)
        ?item wdt:P577 ?date .
        OPTIONAL { ?item wdt:P178 ?maker } }""",
    "bands": """SELECT ?item ?country ?links WHERE {
        ?item wdt:P31 wd:KIND ; wikibase:sitelinks ?links . FILTER(?links > 40)
        ?item wdt:P495 ?country }""",
    "clubs": """SELECT ?item ?country ?links WHERE {
        ?item wdt:P31 wd:Q476028 ; wikibase:sitelinks ?links . FILTER(?links > 40)
        ?item wdt:P17 ?country }""",
}
# FAMOUS(kind, links) stands for: the things of a kind that so many Wikipedia languages write about. It is asked first and
# by itself, so the long questions behind it only look at a few thousand things and not at every mountain of the world.
FAMOUS = re.compile(r"FAMOUS\((\w+), (\d+)\)")
# A query with KIND in it is asked once for each of these kinds of thing: one small question each instead of a big one that takes too long.
# Books are found by their form (P7937: a novel, a novella, a play, a fairy tale). "Literary work" alone is too many things to
# look through, and "book" and "written work" bring scriptures and constitutions, which nobody "wrote" the way a quiz asks.
KINDS = {"books": ("P7937 Q8261", "P7937 Q149537", "P7937 Q25379", "P7937 Q699", "Q8261"), "bands": ("Q215380", "Q5741069", "Q2088357"),
         "cities": ("Q515", "Q1549591", "Q1637706", "Q5119", "Q174844", "Q200250", "Q208511")}
# There are too many mountains in Wikidata to look through them all for the famous ones in the time a question may take,
# so the famous ones are asked for by name. One that is not found under its name is simply not in the quiz.
MOUNTAINS = (
    "Mount Everest", "K2", "Kangchenjunga", "Lhotse", "Makalu", "Cho Oyu", "Dhaulagiri", "Manaslu", "Nanga Parbat", "Annapurna", "Mont Blanc", "Matterhorn", "Eiger", "Jungfrau",
    "Monte Rosa", "Zugspitze", "Grossglockner", "Großglockner", "Mount Elbrus", "Mount Kilimanjaro", "Kilimanjaro", "Mount Kenya", "Aconcagua", "Denali", "Mount Logan", "Mount Fuji",
    "Mount Etna", "Etna", "Mount Vesuvius", "Mount Olympus", "Mount Ararat", "Ben Nevis", "Mount Kosciuszko", "Aoraki / Mount Cook", "Table Mountain", "Mount Sinai", "Teide",
    "Mount Rushmore", "Mount St. Helens", "Mount Rainier", "Mount Whitney", "Chimborazo", "Cotopaxi", "Huascarán", "Popocatépetl", "Pico de Orizaba", "Mount Erebus", "Vinson Massif",
    "Puncak Jaya", "Mount Kinabalu", "Triglav", "Musala", "Gerlachovský štít", "Rysy", "Sněžka", "Piz Bernina", "Ortler", "Mulhacén", "Aneto", "Galdhøpiggen", "Kebnekaise", "Snowdon",
    "Scafell Pike", "Mount Damavand", "Damavand", "Mount Kazbek", "Kazbek", "Mauna Kea", "Mauna Loa", "Krakatoa", "Mount Pinatubo", "Mount Tambora", "Stromboli", "Hekla",
    "Eyjafjallajökull", "Mount Athos", "Sugarloaf Mountain", "Uluru", "Mount Roraima", "Ojos del Salado", "Mount Cook", "Mount Elgon", "Mount Stanley", "Ras Dashen", "Toubkal",
    "Mount Cameroon", "Mount Meru", "Mount Kailash", "Nanda Devi", "Mount Ossa", "Mount Parnassus", "Moldoveanu Peak", "Hoverla", "Botev Peak", "Mount Korab", "Dufourspitze",
    "Weisshorn", "Watzmann", "Brocken", "Feldberg", "Säntis", "Pilatus", "Rigi", "Vesuvius", "Mount Hood", "Mount Shasta", "Pikes Peak", "Mount Mitchell", "Mount Washington",
    "Mount Robson", "Mount Elbert", "Half Dome", "El Capitan", "Fitz Roy", "Cerro Torre", "Illimani", "Mount Tai", "Mount Emei", "Huangshan", "Mount Hua", "Paektu Mountain", "Hallasan",
    "Mount Apo", "Mount Mayon", "Mount Bromo", "Mount Merapi", "Mount Rinjani", "Mount Agung", "Adam's Peak", "Mount Aspiring", "Mount Taranaki", "Mount Ruapehu")
# How many of a table are kept at most: the best known.
MOST = {"cities": 450, "mountains": 180, "rivers": 160, "films": 600, "series": 280, "books": 340, "paintings": 240, "games": 520, "bands": 340, "clubs": 340}
# Tables whose names are titles that are translated: there a name from another language is no name.
TITLES = {"films", "series", "books", "paintings"}
# Things whose entry in Wikidata is not the one people know them by: the kingdoms are asked for as the countries.
RENAME = {"Q29999": "Q55", "Q756617": "Q35"}
LEFT_OUT = {"Q865"}                                       # listed as a member of the United Nations for the years before 1971
PLAIN = re.compile(r"^Q\d+$")

# ── Written by hand: small tables that do not change, or that Wikidata keeps in a shape that is hard to trust ──
PLANETS = (        # in their order from the Sun: diameter in km, moons known
    ("Q308", 4879, 0), ("Q313", 12104, 0), ("Q2", 12756, 1), ("Q111", 6792, 2), ("Q319", 142984, 95), ("Q193", 120536, 146), ("Q324", 51118, 28), ("Q332", 49528, 16))
OLYMPICS = (       # the Summer Games and their cities
    (1896, "Q1524"), (1900, "Q90"), (1904, "Q38022"), (1908, "Q84"), (1912, "Q1754"), (1920, "Q12892"), (1924, "Q90"), (1928, "Q727"), (1932, "Q65"), (1936, "Q64"), (1948, "Q84"),
    (1952, "Q1757"), (1956, "Q3141"), (1960, "Q220"), (1964, "Q1490"), (1968, "Q1489"), (1972, "Q1726"), (1976, "Q340"), (1980, "Q649"), (1984, "Q65"), (1988, "Q8684"),
    (1992, "Q1492"), (1996, "Q23556"), (2000, "Q3130"), (2004, "Q1524"), (2008, "Q956"), (2012, "Q84"), (2016, "Q8678"), (2020, "Q1490"), (2024, "Q90"))
WORLD_CUPS = (     # the men's football World Cups: the host (None where there were two) and the winner
    (1930, "Q77", "Q77"), (1934, "Q38", "Q38"), (1938, "Q142", "Q38"), (1950, "Q155", "Q77"), (1954, "Q39", "Q183"), (1958, "Q34", "Q155"), (1962, "Q298", "Q155"), (1966, "Q21", "Q21"),
    (1970, "Q96", "Q155"), (1974, "Q183", "Q183"), (1978, "Q414", "Q414"), (1982, "Q29", "Q38"), (1986, "Q96", "Q414"), (1990, "Q38", "Q183"), (1994, "Q30", "Q155"), (1998, "Q142", "Q142"),
    # 2026 (the host is None: there were three) comes in here with its winner.
    (2002, None, "Q155"), (2006, "Q183", "Q38"), (2010, "Q258", "Q29"), (2014, "Q155", "Q183"), (2018, "Q159", "Q142"), (2022, "Q846", "Q414"))
SPORTS = (         # team sports and how many players of a team are on the field
    ("Q2736", 11), ("Q5372", 5), ("Q1734", 6), ("Q8418", 7), ("Q41466", 6), ("Q5849", 15), ("Q5369", 9), ("Q7707", 7), ("Q5375", 11), ("Q1455", 11), ("Q41323", 11))
# What the hand-written tables must be called in English: a wrong number above would put a wrong thing into the quiz.
EXPECTED = {"Q308": "Mercury", "Q313": "Venus", "Q2": "Earth", "Q111": "Mars", "Q319": "Jupiter", "Q193": "Saturn", "Q324": "Uranus", "Q332": "Neptune",
            "Q1524": "Athens", "Q90": "Paris", "Q38022": "St. Louis", "Q84": "London", "Q1754": "Stockholm", "Q12892": "Antwerp", "Q727": "Amsterdam", "Q65": "Los Angeles", "Q64": "Berlin",
            "Q1757": "Helsinki", "Q3141": "Melbourne", "Q220": "Rome", "Q1490": "Tokyo", "Q1489": "Mexico City", "Q1726": "Munich", "Q340": "Montreal", "Q649": "Moscow", "Q8684": "Seoul",
            "Q1492": "Barcelona", "Q23556": "Atlanta", "Q3130": "Sydney", "Q956": "Beijing", "Q8678": "Rio de Janeiro",
            "Q77": "Uruguay", "Q38": "Italy", "Q142": "France", "Q155": "Brazil", "Q39": "Switzerland", "Q183": "Germany", "Q34": "Sweden", "Q298": "Chile", "Q21": "England", "Q96": "Mexico",
            "Q414": "Argentina", "Q29": "Spain", "Q30": "United States", "Q258": "South Africa", "Q159": "Russia", "Q846": "Qatar",
            "Q2736": "association football", "Q5372": "basketball", "Q1734": "volleyball", "Q8418": "handball", "Q41466": "ice hockey", "Q5849": "rugby union", "Q5369": "baseball",
            "Q7707": "water polo", "Q5375": "cricket", "Q1455": "field hockey", "Q41323": "American football"}


def fetch(url: str, data: dict | None = None) -> bytes:
    """A page from the internet, from the cache folder if it was asked for before."""
    key = hashlib.sha256((url + json.dumps(data or {}, sort_keys=True)).encode()).hexdigest()[:32]
    kept = os.path.join(CACHE, key + ".json") if CACHE else ""
    if kept and os.path.exists(kept):
        with open(kept, "rb") as handle:
            return handle.read()
    body = urllib.parse.urlencode(data).encode() if data else None
    for attempt in range(6):
        try:
            request = urllib.request.Request(url, data=body, headers={"User-Agent": AGENT, "Accept": "application/sparql-results+json"})
            answer = urllib.request.urlopen(request, timeout=90).read()
            json.loads(answer)                            # an answer that was cut off is no answer
            break
        except (OSError, ValueError, http.client.HTTPException) as problem:
            if attempt == 5:
                raise
            print("  again in a moment:", problem)
            time.sleep(15 * (attempt + 1))
    time.sleep(1)                                         # one question at a time, with a pause
    if kept:
        os.makedirs(CACHE, exist_ok=True)
        with open(kept, "wb") as handle:
            handle.write(answer)
    return answer


def ask(table: str) -> list[dict]:
    """The rows of a query: things as their Q number, numbers as numbers, dates as years."""
    bindings = []
    for kind in KINDS.get(table, ("",)):
        via, _, kind = kind.rpartition(" ")               # the property that says what kind a thing is: "instance of" unless named
        if kind:
            print("  ", via or "P31", kind)
        names = " ".join(f'"{name}"@{code}' for name in MOUNTAINS for code in ("en", "mul"))
        query = FAMOUS.sub(r"{ SELECT ?item ?links WHERE { ?item wdt:VIA wd:\1 ; wikibase:sitelinks ?links . FILTER(?links > \2) } }", QUERIES[table].replace("KIND", kind).replace("MOUNTAINS", names)).replace("VIA", via or "P31")
        bindings += json.loads(fetch(ENDPOINT, {"query": query}))["results"]["bindings"]
    rows = []
    for binding in bindings:
        row = {}
        for name, cell in binding.items():
            value = cell["value"]
            if cell["type"] == "bnode" or "/.well-known/genid/" in value:
                continue                                  # Wikidata's way of saying "somebody, but nobody knows who" or "some time"
            if name == "date" and cell["type"] != "literal":
                continue
            if cell["type"] == "uri":
                value = value.rsplit("/", 1)[-1]
            elif name == "date":
                value = int(value[:5] if value.startswith("-") else value[:4])
            elif name in ("area", "people", "links", "height", "length", "number"):
                value = float(value)
            row[name] = value
        rows.append(row)
    return rows


def grouped(rows: list[dict]) -> dict:
    """Per thing, everything said about it: a set of values for every column."""
    things: dict = {}
    for row in rows:
        thing = things.setdefault(row["item"], {})
        for name, value in row.items():
            if name != "item":
                thing.setdefault(name, set()).add(value)
    return things


def one(values: set | None):
    """The value of a column if there is exactly one, and it is a thing, a number or a short sign."""
    value = next(iter(values)) if values and len(values) == 1 else None
    return value if not isinstance(value, str) or PLAIN.match(value) or len(value) <= 3 else None


def in_batches(ids: list[str], query: str, size: int = 150):
    """The answers to a question about many things, asked for some of them at a time."""
    for start in range(0, len(ids), size):
        things = " ".join("wd:" + qid for qid in ids[start:start + size])
        yield from json.loads(fetch(ENDPOINT, {"query": query.replace("THINGS", things)}))["results"]["bindings"]
        if start % 1500 == 0:
            print(f"  {start} of {len(ids)}")


def names_of(ids: list[str]) -> dict:
    """What things are called: {Q number: {Wikidata language code: name}}. "mul" is the name that holds for every language."""
    codes = ", ".join(f'"{code}"' for code in sorted({code for codes in LANGUAGES.values() for code in codes} | {"mul"}))
    found: dict = {}
    for binding in in_batches(ids, f"SELECT ?item ?label WHERE {{ VALUES ?item {{ THINGS }} ?item rdfs:label ?label . FILTER(LANG(?label) IN ({codes})) }}"):
        found.setdefault(binding["item"]["value"].rsplit("/", 1)[-1], {})[binding["label"]["xml:lang"]] = binding["label"]["value"]
    return found


def links_of(ids: list[str]) -> dict:
    """How well known things are: the number of Wikipedia languages with an article."""
    return {binding["item"]["value"].rsplit("/", 1)[-1]: float(binding["links"]["value"])
            for binding in in_batches(ids, "SELECT ?item ?links WHERE { VALUES ?item { THINGS } ?item wikibase:sitelinks ?links }")}


def usable(name: str | None) -> bool:
    """A name a question can show: not too long, and no explanation in brackets."""
    return bool(name) and len(name) <= 56 and not PLAIN.match(name) and not any(sign in name for sign in "()[]/;")


def build() -> None:
    tables: dict = {}
    raw = {table: grouped(ask(table)) for table in QUERIES if not print("asking for", table)}

    # ── Countries, and what belongs to them ──
    spoken = sorted({language for facts in raw["countries"].values() for language in facts.get("language", set()) if PLAIN.match(language)})
    major = {language for language, links in links_of(spoken).items() if links >= 100}         # languages people have heard of
    countries = {}
    for qid, facts in raw["countries"].items():
        if qid in LEFT_OUT:
            continue
        area, people = max(facts.get("area", {0})), max(facts.get("people", {0}))
        countries[qid] = {"id": RENAME.get(qid, qid), "capital": one(facts.get("capital")), "continent": facts.get("continent", set()), "area": round(area / 1e6) if area else None,      # km²
                          "people": round(people) if people else None, "currency": one(facts.get("currency")), "languages": sorted(major & facts.get("language", set()))}
    known = {qid: row["id"] for qid, row in countries.items()}

    def best(table: str, make) -> list[dict]:
        rows = []
        for qid, facts in sorted(raw[table].items(), key=lambda item: -max(item[1].get("links", {0}))):
            row = make(qid, facts)
            if row:
                rows.append(row)
        return rows[:MOST[table]]

    capitals = {row["capital"] for row in countries.values() if row["capital"]}
    tables["cities"] = best("cities", lambda qid, facts: {"id": qid, "country": known[one(facts["country"])], "people": round(max(facts["people"])), "capital": qid in capitals}
                            if one(facts.get("country")) in known else None)
    tables["mountains"] = best("mountains", lambda qid, facts: {"id": qid, "height": round(max(facts["height"])), "country": known.get(one(facts.get("country")))} if 300 < max(facts["height"]) < 9000 else None)
    tables["rivers"] = best("rivers", lambda qid, facts: {"id": qid, "length": round(max(facts["length"]) / 1000)} if max(facts["length"]) > 100000 else None)      # km
    tables["elements"] = sorted(({"id": qid, "symbol": one(facts["symbol"]), "number": int(one(facts["number"]))} for qid, facts in raw["elements"].items()
                                 if one(facts.get("symbol")) and one(facts.get("number")) and one(facts["number"]) <= 118), key=lambda row: row["number"])
    for table in ("films", "books", "paintings", "games"):
        tables[table] = best(table, lambda qid, facts: {"id": qid, "maker": one(facts.get("maker")), **({"year": min(facts["date"])} if facts.get("date") else {})}
                             if one(facts.get("maker")) or table == "games" else None)
    tables["series"] = best("series", lambda qid, facts: {"id": qid, "year": min(facts["date"])})
    for table in ("bands", "clubs"):
        tables[table] = best(table, lambda qid, facts: {"id": qid, "country": known[one(facts["country"])]} if one(facts.get("country")) in known else None)
    tables["planets"] = [{"id": qid, "place": place + 1, "size": size, "moons": moons} for place, (qid, size, moons) in enumerate(PLANETS)]
    tables["olympics"] = [{"id": f"olympics{year}", "year": year, "city": city} for year, city in OLYMPICS]
    tables["worldcups"] = [{"id": f"worldcup{year}", "year": year, "host": host, "winner": winner} for year, host, winner in WORLD_CUPS]
    tables["sports"] = [{"id": qid, "players": players} for qid, players in SPORTS]

    # ── What everything is called ──
    ids: set = set()
    for rows in list(tables.values()) + [list(countries.values())]:
        for row in rows:
            ids.update(value for value in row.values() if isinstance(value, str) and PLAIN.match(value))
            ids.update(row.get("languages", []))
            ids.update(row["continent"] if isinstance(row.get("continent"), set) else [])
    labels = names_of(sorted(ids | quiz_corrections.things()))
    english = {qid: found.get("en") or found.get("mul") for qid, found in labels.items()}
    for qid, name in EXPECTED.items():
        assert english.get(qid) == name, f"{qid} should be {name} and is {english.get(qid)}"

    # The islands of the Pacific are one continent in a quiz, whatever its parts are called.
    pacific = {qid for qid, name in english.items() if name in ("Oceania", "Insular Oceania", "Australian continent", "Australia", "Zealandia")}
    oceania = next(qid for qid in pacific if english[qid] == "Oceania")
    for row in countries.values():
        row["continent"] = one({oceania if continent in pacific else continent for continent in row["continent"]})
    tables["countries"] = sorted(countries.values(), key=lambda row: row["id"])

    # A mountain was asked for by name, and a name can belong to several: the best known one is meant (the table is in that order).
    seen: set = set()
    tables["mountains"] = [row for row in tables["mountains"] if english.get(row["id"]) and not (english[row["id"]].removeprefix("Mount ") in seen or seen.add(english[row["id"]].removeprefix("Mount ")))]

    missing = quiz_corrections.correct(tables)
    if missing:
        print("not in the tables any more, so their corrections can go:", ", ".join(missing))
    title_ids = {row["id"] for table in TITLES for row in tables[table]}
    os.makedirs(os.path.join(OUT, "names"), exist_ok=True)
    for code, sources in LANGUAGES.items():
        names = {}
        for qid in sorted(ids | quiz_corrections.things(), key=lambda one_id: int(one_id[1:])):
            found = labels.get(qid, {})
            name = next((found[source] for source in sources if found.get(source)), None)
            if not name and (code in LATIN or qid not in title_ids):
                name = found.get("mul")                   # written the same in every language, says Wikidata
            if not name and code in LATIN and qid not in title_ids:
                name = found.get("en")                    # a name is written the same wherever the alphabet is
            if usable(name):
                names[qid] = name
        quiz_corrections.rename(code, names)
        store(names, "names", code + ".json")
        print(f"{code}: {len(names)} of {len(ids)} names")
    store(tables, "facts.json")
    print({table: len(rows) for table, rows in tables.items()})


def store(data: dict, *path: str) -> None:
    with open(os.path.join(OUT, *path), "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def load(*path: str) -> dict:
    with open(os.path.join(OUT, *path), encoding="utf-8") as handle:
        return json.load(handle)


def correct() -> None:
    """Apply the corrections made by hand to the files that are there."""
    tables = load("facts.json")
    quiz_corrections.correct(tables)
    store(tables, "facts.json")
    for code in LANGUAGES:
        names = load("names", code + ".json")
        quiz_corrections.rename(code, names)
        store(names, "names", code + ".json")


if __name__ == "__main__":
    correct() if "--correct" in sys.argv else build()
