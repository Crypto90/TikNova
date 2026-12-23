"""What Wikidata says and what a quiz must not say: corrections to the library of facts, made by hand.

scripts/quiz_build.py applies this list at the end of every build, so a mistake that was corrected here cannot come
back. To correct something without a build (and without the internet), add it here and run

    ./venv/bin/python scripts/quiz_build.py --correct

which applies the list to the files in static/quiz. The name behind each number is only there to be read;
tests/test_round2_arcade2.py checks that it is the name of that thing, that the files hold every correction and
that applying the list once more changes nothing.

What belongs here: something that is plainly wrong, something that is out of date, and something that can be
argued about on a live stream (a remake, a capital that is one in some way). What can be argued about is left
out rather than decided. A number is only written down where every serious source comes close to it; the others are None: then
nobody is asked about them.
"""

# Fields of a thing that are different from what Wikidata says; None = not asked about.
FIELDS = {
    "countries": {
        # Official languages
        ("Q30", "United States"): {"languages": ["Q1860"]},                       # English, by an order of March 2025; Spanish and Hawaiian are languages of parts of it
        ("Q229", "Cyprus"): {"languages": ["Q9129", "Q256"], "continent": None},  # Greek and Turkish; Europe or Asia, that can be argued
        ("Q781", "Antigua and Barbuda"): {"languages": ["Q1860"]},
        ("Q695", "Palau"): {"languages": ["Q1860"]},                              # Japanese is one of a single state (Palauan has no name in the library)
        ("Q889", "Afghanistan"): {"languages": ["Q178440", "Q58680"]},            # Dari and Pashto
        ("Q1025", "Mauritania"): {"languages": ["Q13955"]},                       # French is spoken there and not official
        ("Q813", "Kyrgyzstan"): {"languages": ["Q7737", "Q9255"]},                # Kyrgyz and Russian
        ("Q1032", "Niger"): {"languages": [], "people": 27_000_000},              # changed in 2025, and sources differ
        ("Q712", "Fiji"): {"languages": []},                                      # English, Fijian and Hindi, or none by law: that can be argued
        ("Q35", "Denmark"): {"languages": ["Q9035"], "area": 42_952},             # without Greenland and the Faroe Islands
        # Continents that can be argued about
        ("Q230", "Georgia"): {"continent": None},
        ("Q399", "Armenia"): {"continent": None},
        ("Q227", "Azerbaijan"): {"continent": None},
        # Money
        ("Q717", "Venezuela"): {"currency": None},                                # a new bolívar every few years
        # Inhabitants: numbers from an old census. These are rounded; Best Guess counts eight per cent off as near.
        ("Q805", "Yemen"): {"people": None},
        ("Q796", "Iraq"): {"people": 46_100_000},                                 # the census of 2024
        ("Q1045", "Somalia"): {"people": 18_700_000},
        ("Q1049", "Sudan"): {"people": 50_000_000},
        ("Q811", "Nicaragua"): {"people": 6_900_000},
        ("Q783", "Honduras"): {"people": 10_800_000},
        ("Q1020", "Malawi"): {"people": 21_500_000},
        ("Q1029", "Mozambique"): {"people": 34_500_000},
        ("Q114", "Kenya"): {"people": 55_000_000},
        ("Q1033", "Nigeria"): {"people": 230_000_000},
        ("Q16", "Canada"): {"people": 41_000_000},
        ("Q668", "India"): {"people": 1_450_000_000},
        ("Q924", "Tanzania"): {"people": 66_000_000},
    },
    "cities": {
        # A seat of government, a former capital with embassies, a capital of something, or a name that a capital has too:
        # none of them may stand there as "not a capital".
        ("Q5465", "Cape Town"): {"capital": True},
        ("Q3926", "Pretoria"): {"capital": True},
        ("Q1491", "La Paz"): {"capital": True},
        ("Q2471", "Sanaa"): {"capital": True},
        ("Q131694", "Aden"): {"capital": True},
        ("Q35381", "Colombo"): {"capital": True},
        ("Q1353", "Delhi"): {"capital": True, "people": None},
        ("Q1515", "Abidjan"): {"capital": True},
        ("Q43595", "Cotonou"): {"capital": True},
        ("Q3854", "Bujumbura"): {"capital": True},
        ("Q1960", "Dar es Salaam"): {"capital": True, "people": None},
        ("Q5869", "Lhasa"): {"capital": True},
        ("Q61092", "George Town"): {"capital": True},                             # Georgetown is the capital of Guyana
        ("Q16553", "San Jose"): {"capital": True},                                # San José that of Costa Rica
        ("Q133116", "Hamilton"): {"capital": True},                               # and Hamilton that of Bermuda
        # Inhabitants of the whole state, district or region, or an old census: not to be compared with other cities
        ("Q173270", "Veracruz"): {"people": None},
        ("Q162442", "Prayagraj"): {"people": None},
        ("Q66568", "Kanpur"): {"people": None},
        ("Q170688", "Santa Cruz de la Sierra"): {"people": None},
        ("Q1865", "Kuala Lumpur"): {"people": None},
        ("Q182059", "Kumasi"): {"people": None},
        ("Q3820", "Beirut"): {"people": None},
        ("Q35178", "Kuwait City"): {"people": None},
        ("Q11909", "Vadodara"): {"people": None},
        ("Q11725", "Chongqing"): {"people": None},
        ("Q3897", "Luanda"): {"people": None},
        ("Q1156", "Mumbai"): {"people": None},
        ("Q1355", "Bengaluru"): {"people": None},
        ("Q1538", "Pune"): {"people": None},
        ("Q1361", "Hyderabad"): {"people": None},
        ("Q1070", "Ahmedabad"): {"people": None},
        ("Q4629", "Surat"): {"people": None},
        ("Q8660", "Karachi"): {"people": None},
        ("Q11739", "Lahore"): {"people": None},
        ("Q1354", "Dhaka"): {"people": None},
        ("Q3624", "Addis Ababa"): {"people": None},
        ("Q1963", "Khartoum"): {"people": None},
        ("Q1520", "Astana"): {"people": None},
    },
    "mountains": {
        ("Q43512", "K2"): {"country": None},                                      # on the border of Pakistan and China
        ("Q207680", "Mount Kazbek"): {"country": None},                           # of Georgia and Russia
    },
    "rivers": {("Q216875", "Chenab River"): {"length": 974}},
    "films": {
        ("Q486239", "Saw"): {"year": 2004},
        ("Q20962283", "Passengers"): {"year": 2016},
        ("Q131390", "300"): {"year": None},                                       # shown first in 2006, in the cinemas in 2007
    },
    "series": {("Q232737", "The Walking Dead"): {"year": 2010}},                  # 2003 is the comic
    "games": {
        ("Q94501", "Grand Theft Auto"): {"year": 1997},
        ("Q944752", "Fable"): {"year": 2004},
        ("Q1062106", "Tekken 3"): {"year": 1997},
        ("Q610968", "Mario Bros."): {"year": 1983},                               # in the arcade; 1984 is a home version
        ("Q105731119", "Friday Night Funkin'"): {"year": 2020},
        ("Q23648408", "Grand Theft Auto VI"): {"year": None},                     # put off more than once: write the year here once it is out
        ("Q71910", "Tetris"): {"year": None},                                     # 1984 or 1985, and later everywhere else
        ("Q16972008", "Factorio"): {"year": None},                                # these could be bought and played years before they were finished
        ("Q58045522", "Deltarune"): {"year": None},
        ("Q161234", "0 A.D."): {"year": None},
        ("Q1471545", "Kerbal Space Program"): {"year": None},
        ("Q15304961", "Rust"): {"year": None},
        ("Q4052939", "War Thunder"): {"year": None},
        ("Q126194", "Minesweeper"): {"year": None},
        ("Q214142", "The Battle for Wesnoth"): {"maker": None},                   # one of many authors
        ("Q719960", "Harry Potter and the Philosopher's Stone"): {"maker": None},      # another studio for every machine
        ("Q1341049", "Need for Speed: Porsche Unleashed"): {"maker": None},
        ("Q219795", "Need for Speed: Carbon"): {"maker": "Q2373062"},             # EA Black Box, in Vancouver, and not EA Vancouver
        ("Q663665", "Need for Speed: ProStreet"): {"maker": "Q2373062"},
        ("Q726190", "Need for Speed: Underground 2"): {"maker": "Q2373062"},
    },
}

# Things that are not asked about at all.
LEFT_OUT = {
    "mountains": {
        "Q533871": "Feldberg",                                                    # there are two well-known ones, and this is the height of a village
        "Q309098": "Mount Meru",                                                  # in Tanzania, or the one of the myths
        "Q1471677": "Mount Ossa",                                                 # in Greece, or in Tasmania
    },
    "rivers": {                                                                   # their length depends on where one begins to measure
        "Q118251": "Madeira River", "Q4814791": "White Nile", "Q6862": "Amur River", "Q3411": "Mackenzie River", "Q134750": "St. Lawrence River", "Q143762": "Delaware River",
        "Q55500": "Han River",                                                    # in Korea, or in China
    },
    "films": {                                                                    # another film of the same name is as well known, or better
        "Q27044293": "The Lion King", "Q27188178": "Aladdin", "Q19946102": "Beauty and the Beast", "Q15046091": "Cinderella", "Q174385": "Alice in Wonderland", "Q3286391": "A Star Is Born",
        "Q648312": "The Italian Job", "Q205447": "Ocean's Eleven", "Q469624": "Planet of the Apes", "Q192979": "Clash of the Titans", "Q202508": "The Mummy", "Q223559": "Robin Hood",
        "Q160215": "King Kong", "Q202028": "War of the Worlds", "Q25136484": "It", "Q272599": "All Quiet on the Western Front", "Q213053": "Superman", "Q224130": "Fantastic Four",
        "Q151895": "Nosferatu", "Q18604504": "Suicide Squad", "Q57317060": "The Suicide Squad",
    },
    "series": {                                                                   # a new version of an older one, or a pilot years before the series
        "Q33162": "Top Gear", "Q371207": "Columbo", "Q237072": "Battlestar Galactica", "Q23599": "Shameless", "Q23619": "Queer as Folk", "Q3330940": "House of Cards", "Q728443": "Hawaii Five-0",
    },
    "books": {
        "Q733444": "Electra",                                                     # Sophocles and Euripides each wrote one
        "Q4845793": "Inferno",                                                    # Dan Brown, or Dante
    },
    "paintings": {                                                                # many painters have painted one of this name
        "Q1217213": "Annunciation", "Q1638622": "Adoration of the Magi", "Q318947": "Supper at Emmaus", "Q783215": "Saint John the Baptist", "Q546297": "Lamentation of Christ",
        "Q2470123": "Judith Beheading Holofernes",
    },
    "bands": {"Q269813": "Il Divo"},                                              # its four singers come from four countries
    "clubs": {
        "Q180305": "AS Monaco FC", "Q216773": "FC Vaduz",                         # they play in the league of another country
        "Q130521": "Guangzhou F.C.",                                              # dissolved in 2025
    },
}

# Studios that belong together, or whose games people know under the other's name. Two of a family never stand side by side
# as answers: "Konami" beside "Team Silent" would be two right answers.
FAMILIES = {
    "Nintendo": {"Q8093": "Nintendo", "Q170420": "Nintendo Entertainment Analysis & Development", "Q2633052": "Nintendo Research & Development 1", "Q19276565": "EAD Tokyo Group No. 2",
                 "Q20972825": "Nintendo Entertainment Planning & Development", "Q782028": "Game Freak", "Q1068734": "HAL Laboratory", "Q1317078": "Sora Ltd.", "Q150001": "Intelligent Systems",
                 "Q642707": "Rare Ltd."},
    "Square Enix": {"Q739552": "Square", "Q207784": "Square Enix"},
    "Konami": {"Q45700": "Konami", "Q598181": "Team Silent", "Q2531521": "Kojima Productions"},
    "Rockstar": {"Q94912": "Rockstar Games", "Q94893": "Rockstar North", "Q959329": "Rockstar San Diego", "Q1750959": "Rockstar Leeds", "Q65088849": "Digital Eclipse"},
    "Blizzard": {"Q178824": "Blizzard Entertainment", "Q2464302": "Blizzard North"},
    "EA": {"Q752317": "EA Vancouver", "Q2373062": "EA Black Box", "Q14148399": "EA Gothenburg", "Q1548159": "Criterion Games"},
    "Ubisoft": {"Q903621": "Ubisoft Montreal", "Q3547650": "Ubisoft Quebec", "Q500799": "Ubisoft Toronto", "Q3547646": "Ubisoft Sofia"},
    "Bethesda": {"Q3300783": "Bethesda Game Studios", "Q3561117": "ZeniMax Online Studios", "Q204474": "id Software", "Q6723623": "MachineGames", "Q672642": "Arkane Studios",
                 "Q629821": "Obsidian Entertainment"},
    "Warner": {"Q2319420": "Warner Bros. Games", "Q2696696": "NetherRealm Studios", "Q2307159": "Rocksteady Studios"},
    "Valve": {"Q193559": "Valve Corporation", "Q1046593": "Gearbox Software"},
    "Mojang": {"Q1129295": "Mojang Studios", "Q1383563": "Telltale Games"},
    "BioShock": {"Q743717": "Irrational Games", "Q1204929": "2K Marin"},
}
FAMILY_OF = {studio: family for family, studios in FAMILIES.items() for studio in studios}

# What things are called, where Wikidata's name is misspelt or not the one people use. "*" is for every language that is not named.
NAMES = {
    "Q199578": {"en": "Argentine peso", "es": "peso argentino"},
    "Q204656": {"en": "Peruvian sol", "de": "Peruanischer Sol", "el": "Σολ Περού", "hu": "perui sol", "id": "Sol Peru", "it": "sol peruviano", "ms": "Sol Peru", "pt": "sol peruano", "ru": "перуанский соль",
                "sv": "Peruansk sol", "tr": "Peru solü", "uk": "Перуанський соль", "zh-CN": "秘鲁索尔", "zh-TW": "秘魯索爾"},
    "Q4730": {"en": "Mexican peso", "es": "peso mexicano", "tl": "Piso ng Mehiko", "vi": "Peso Mexico"},
    "Q207523": {"en": "Vanuatu vatu", "ms": "Vatu Vanuatu"},
    "Q2373062": {"*": "EA Black Box", "ja": "EAブラックボックス"},
    "Q50822580": {"*": "Fortnite Battle Royale", "es": "Fortnite: Battle Royale", "ja": "フォートナイト バトルロイヤル", "ko": "포트나이트 배틀로얄", "ru": "Fortnite: Battle Royale", "th": "ฟอร์ตไนต์ แบตเทิลรอยัล",
                  "uk": "Fortnite: Battle Royale", "zh-CN": "堡垒之夜 大逃杀", "zh-TW": "要塞英雄 大逃殺"},
    "Q622634": {"en": "Five Weeks in a Balloon", "ms": "Five Weeks in a Balloon", "tl": "Five Weeks in a Balloon", "vi": "Năm tuần trên khinh khí cầu"},
    "Q169632": {"en": "Mother"},
    "Q208396": {"de": "Ferencváros Budapest"},
}


def things() -> set:
    """Everything a correction names that needs a name in every language."""
    values = [value for rows in FIELDS.values() for fields in rows.values() for value in fields.values()]
    return {one for value in values for one in (value if isinstance(value, list) else [value]) if isinstance(one, str)}


def correct(tables: dict) -> list[str]:
    """Apply the list to the tables. Returns the names of what a correction is for and is not there (any more)."""
    missing = []
    for table, rows in FIELDS.items():
        found = {row["id"]: row for row in tables[table]}
        for (qid, name), fields in rows.items():
            if qid in found:
                found[qid].update(fields)
            else:
                missing.append(name)
    for table, rows in LEFT_OUT.items():
        tables[table] = [row for row in tables[table] if row["id"] not in rows]
    for row in tables["games"]:
        row.pop("kin", None)
        if row.get("maker") in FAMILY_OF:
            row["kin"] = FAMILY_OF[row["maker"]]
    return missing


def rename(code: str, names: dict) -> None:
    """Apply the names of a language to what things are called in it."""
    for qid, languages in NAMES.items():
        name = languages.get(code) or languages.get("*")
        if name and qid in names:
            names[qid] = name
