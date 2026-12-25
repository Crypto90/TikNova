"""Station Shine: the streamer rides a polisher pod across the glass deck of a space station and makes it shine.

The first full 3D game. The station has eleven decks (DECKS), and every shift is on another one, or always on the one
the streamer likes best. The deck is covered in stardust and slime. Where the pod's brushes pass, the floor turns
mirror-bright and reflects the stars behind the great window. A big number counts the stardust that is left;
at zero the deck shines, the best helpers earn coins and the next shift starts on a dusty deck again. The
streamer drives with W A S D or the arrow keys; left alone, the pod finds the dust by itself.

Gifts decide how the shift goes, and the streamer chooses which gift does what. Four help: a service drone with
the sender's name, power brushes, a cleaning crew that crosses the deck, and a shine wave that runs out from the
pod. Six make trouble: meteor dust through a leak, a slime blob that crawls about and leaves its trail, brushes
that jam until the streamer has hammered them free, a power cut, a dust storm and the airlock blast that covers
the whole deck again. Free for everybody: the first message of a viewer hides a name badge under the dust for the
pod to find, likes charge a pulse the streamer fires, tapping powers the brushes while it lasts and every hundred likes
send the tapper's own drone, and a follow or a share sends a drone for a short while.

The game runs in the window the streamer plays in (templates/overlays/shine.html, static/js/games/shine.js,
the decks in static/js/games/shine_decks.js);
what the server does for it is in ``hosted.Played``.
"""
from . import hosted

HELP = ("drone", "turbo", "crew", "wave")
TROUBLE = ("dust", "slime", "jam", "blackout", "storm", "airlock")
NAMES = {"drone": "Service drone", "turbo": "Power brushes", "crew": "Cleaning crew", "wave": "Shine wave",
         "dust": "Meteor dust", "slime": "Slime blob", "jam": "Jammed brushes", "blackout": "Power cut", "storm": "Dust storm", "airlock": "Airlock blast"}
GIFTS = {"drone": "Rose", "turbo": "Finger Heart", "crew": "Doughnut", "wave": "Galaxy",
         "dust": "TikTok", "slime": "Ice Cream Cone", "jam": "GG", "blackout": "Perfume", "storm": "Hand Hearts", "airlock": "Lion"}
MOST = {"drone": 10, "turbo": 4, "crew": 3, "wave": 2, "dust": 5, "slime": 4, "jam": 2, "blackout": 2, "storm": 2, "airlock": 1,
        "name": 1, "pulse": 1}                      # what one gift sent many times can do at once


DECKS = ("observatory", "lagoon", "cargo", "candy", "reactor", "biodome", "ice", "music", "zen", "mine", "arcade")      # the same names and the same order as in static/js/games/shine_decks.js


def _other(coins: int) -> tuple[str, int]:
    """A gift that is not in the list helps, by what it is worth."""
    if coins >= 500:
        return "wave", 1
    if coins >= 30:
        return "crew", 1
    if coins >= 5:
        return "turbo", 1
    return "drone", max(1, coins)


game = hosted.Played("shine", "Station Shine", HELP, TROUBLE, NAMES, GIFTS, MOST, _other, {"follow": "drone", "share": "drone", "subscribe": "turbo", "tap": "drone"}, DECKS, peak="zero")
game.face = lambda deck: {"picture": f"/static/img/decks/{deck}.webp"}      # how a deck looks when the chat votes and where the streamer chooses one
