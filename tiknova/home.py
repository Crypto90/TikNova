"""VacuumAdventure: the streamer drives a classic round robot through real places and cleans them up.

The second full 3D game. Every round is in another place (DECKS): a living room after film night, with popcorn between
sofa and table and a drink that fell over, a garden whose grass is high and full of flowers, a pirate ship, the moon. The
robot becomes what the place needs: a mower, a snow blower, a boat. Living room and garden are free, the other places are
sold (``levels``). What is loose has weight and rolls away, what is dirty lies where it fell, and the time of day goes with
the work: the living room is clean when the sun comes up, the garden when the lights in the tree are lit. The streamer
drives with W A S D or the arrow keys; in auto mode the robot takes its lanes by itself.

Gifts decide how the round goes, and the streamer chooses which gift does what. Four help: a little helper robot with
the sender's name, turbo suction, a team of three that cleans side by side, and a wave of soap bubbles that runs out
from the robot. Six make trouble: popcorn that rains down, a drink that falls over (in the garden it makes the grass shoot
up), a sock in the brushes until the streamer has hammered them free, lights out, a pillow fight that leaves feathers
everywhere, and a house party after which everything is dirty again. In every place they are something else. At full gift power a small tornado takes up what lies
around and lets it end in the robot. Free for everybody: the first message of a viewer hides a lost coin with their picture,
likes charge a deep breath the streamer sets off, tapping makes the robot stronger while it lasts, and every hundred likes
send the tapper's own helper; so do a follow and a share, for a short while.

The game runs in the window the streamer plays in (templates/overlays/home.html, static/js/games/home.js, the places in
home_living.js and home_garden.js); what the server does for it is in ``hosted.Played``.
"""
from . import hosted, levels

HELP = ("helper", "turbo", "crew", "bubbles")
TROUBLE = ("popcorn", "spill", "sock", "dark", "pillows", "party")
NAMES = {"helper": "Helper robot", "turbo": "Turbo suction", "crew": "Robot team", "bubbles": "Bubble wave",
         "popcorn": "Rain of dirt", "spill": "Something tips over", "sock": "Caught in the brushes", "dark": "Out of sight", "pillows": "Things fly about", "party": "Everything dirty again"}      # in every place it is something else: see HERE in templates/overlays/home.html
GIFTS = {"helper": "Rose", "turbo": "Finger Heart", "crew": "Doughnut", "bubbles": "Galaxy",
         "popcorn": "TikTok", "spill": "Ice Cream Cone", "sock": "GG", "dark": "Perfume", "pillows": "Hand Hearts", "party": "Lion"}
MOST = {"helper": 8, "turbo": 4, "crew": 2, "bubbles": 2, "popcorn": 5, "spill": 4, "sock": 2, "dark": 2, "pillows": 2, "party": 1,
        "name": 1, "pulse": 1}                      # what one gift sent many times can do at once

SKINS = ("classic", "ladybird", "bee", "cat", "racer", "timber", "gold", "galaxy", "melon", "frog", "donut")      # what the robot can wear: the same names as HOME.SKINS in static/js/games/home_skins.js

DECKS = ("living", "garden", "japan", "market", "corner", "play", "pool", "snow", "ice", "egypt", "moon", "lake", "clouds", "candy", "magic", "spooky", "street", "carnival", "horror", "crypt", "xmas", "church", "field", "barn", "build", "autumn", "stadium", "football", "cinema", "drivein", "museum", "toyshop", "saloon", "restaurant", "joinery", "pirate", "island", "jungle", "castle", "dungeon", "billiard")      # the places: the same names and the same order as HOME.ORDER in static/js/games/home_site.js


def _other(coins: int) -> tuple[str, int]:
    """A gift that is not in the list helps, by what it is worth."""
    if coins >= 500:
        return "bubbles", 1
    if coins >= 30:
        return "crew", 1
    if coins >= 5:
        return "turbo", 1
    return "helper", max(1, coins)


game = hosted.Played("home", "VacuumAdventure", HELP, TROUBLE, NAMES, GIFTS, MOST, _other, {"follow": "helper", "share": "helper", "subscribe": "turbo", "tap": "helper"}, DECKS, peak="tornado", skins=SKINS)
levels.order = DECKS                  # a level that came later is not in here: it says itself what it is (tiknova/levels_cards.py)
game.known, game.playable, game.about, game.face = levels.every, levels.playable, levels.about, levels.face       # living room and garden are free, the others are bought (tiknova/levels.py)
