"""What the app knows about the levels of VacuumAdventure that are sold, without asking anybody (tiknova/levels.py does the rest)."""
import re
from datetime import date

DECKS = ("living", "garden", "japan", "market", "corner", "play", "pool", "snow", "ice", "egypt", "moon", "lake", "clouds", "candy", "magic", "spooky", "street", "carnival", "horror", "crypt", "xmas", "church", "field", "barn", "build", "autumn", "stadium", "football", "cinema", "drivein", "museum", "toyshop", "saloon", "restaurant", "joinery", "pirate", "island", "jungle", "castle", "dungeon", "billiard")      # the places the app was made with, in the order of the tour (HOME.ORDER in static/js/games/home_site.js); a level that came later is not in here
FREE = ("living", "garden")     # part of the app, for everybody
ENGINE = 1                      # goes up when a new version of the game no longer runs the packs made before: each number has packs of its own on the server

GAME = 8                        # goes up with every release that changed the game's own files: a level packed for a newer game waits until the app is updated

SHOP = "https://gamernova.net/api/psrpt_looks.php"                      # the project's shop: the same server, codes and keys as ControlTogether and CryptoPad
SUPPORTER_KEY = "3T_eRiJiscwiP1dkxhdM6wJTb8vELICk5DXUoJSozdU"          # signs supporter keys (Ed25519, public half)
PROOF_KEY = "V7VsVnK8372km23so04DALe9uieXZ3P4zrjNAjwaL2w"              # signs what an installation has bought
PACK_KEY = "-GquU-uuujNvlT2cbA5h3sze6_pO2yU960InJuYVMC0"                   # signs the level packs: "python3 scripts/home_levels.py key <file>" makes the pair and writes this half here

# What the shop says is what counts: the signed list of the levels brings prices, items and the address of the app of its own, so that
# they can change without a new version (paid/home/shop.json, scripts/home_levels.py shop). This is what is shown until it was asked.
MEDIA = "https://vacuumadventure.com/media/"        # the game's website: the film (clips/<level>.mp4) and the large pictures (shots/<level>-1.webp …) somebody sees before buying a level
KOFI = "https://ko-fi.com/crypto90"
KOFI_MEMBER = KOFI + "/tiers"
MEMBER_PRICE = "4 €"            # a month
STANDALONE = "https://github.com/Crypto90/VacuumAdventure"      # where VacuumAdventure can be downloaded as an app of its own; empty: still in the making
OFFERS = (                      # the one-time purchases; "kofi" is the last part of the item's address (ko-fi.com/s/…)
    {"id": "one", "levels": 1, "price": "3 €", "kofi": "b9bd366492"},
    {"id": "five", "levels": 5, "price": "10 €", "kofi": "45558a66ed"},
    {"id": "fifteen", "levels": 15, "price": "20 €", "kofi": "68a0327202"},
    {"id": "all", "levels": 0, "price": "25 €", "kofi": "2896297cd5", "until": "2027-01-31", "then": "39 €"},
)

_ITEM = re.compile(r"[A-Za-z0-9]{4,24}\Z")
_DAY = re.compile(r"\d{4}-\d\d-\d\d\Z")
_APP = re.compile(r"https://(?:(?:www\.)?vacuumadventure\.(?:com|de|net|app)|github\.com/Crypto90/VacuumAdventure)(?:/[\w./#-]*)?\Z")


def _price(text) -> bool:
    return isinstance(text, str) and 0 < len(text) <= 14 and any(letter.isdigit() for letter in text)


def _offer(offer) -> bool:
    return (isinstance(offer, dict) and bool(re.fullmatch(r"[a-z0-9-]{1,20}", str(offer.get("id")))) and type(offer.get("levels")) is int
            and 0 <= offer["levels"] <= 1000 and _price(offer.get("price")) and bool(_ITEM.match(str(offer.get("kofi")))))


def _launch(offer: dict) -> dict:
    """A launch price says how long it is there and what comes after it: {"until": "2027-01-31", "then": "39 €"}. After that day it costs what comes after it."""
    try:
        until, then = offer["until"], offer["then"]
        last = date.fromisoformat(until) if _DAY.match(until) and _price(then) else None
    except (KeyError, TypeError, ValueError):
        last = None
    if not last:
        return {}
    return {"until": until, "then": then} if date.today() <= last else {"price": then}


def shop(said) -> dict:
    """What there is to buy: as the shop's signed list has it ({"member", "standalone", "offers"}), and as it stands here where that says nothing."""
    said = said if isinstance(said, dict) else {}
    listed = said.get("offers") if isinstance(said.get("offers"), list) else []
    offers = [{**{name: offer[name] for name in ("id", "levels", "price", "kofi")}, **_launch(offer)} for offer in [offer for offer in listed if _offer(offer)] or OFFERS]
    return {"offers": [{**offer, "url": "https://ko-fi.com/s/" + offer["kofi"] if offer["kofi"] else KOFI + "/shop"} for offer in offers],
            "price": said["member"] if _price(said.get("member")) else MEMBER_PRICE,
            "standalone": said["standalone"] if _APP.match(str(said.get("standalone"))) else STANDALONE}
