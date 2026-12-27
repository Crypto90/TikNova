"""The pages: dashboard, overlays and the song widget.

``OVERLAYS`` describes every overlay once. The dashboard builds its gallery
(options, link, preview, test buttons) from this list, so an overlay that is
listed here is reachable, configurable and testable without extra code.
"""
import random
import socket
import threading
import time

from flask import abort, redirect, render_template, request, send_from_directory, url_for

from . import i18n, paths
from .core import OVERLAY_HOST, VERSION, app, as_int, body, cfg_get, cfg_set, emit, fail, get_settings, ok
from .state import session

_GIFT = {"type": "gift", "gift": "Rose", "diamonds": 1, "count": 5}
_BIG_GIFT = {"type": "gift", "gift": "Lion", "diamonds": 29999, "count": 1}
_FOLLOW = {"type": "follow"}
_CHAT = {"type": "chat", "message": "This overlay looks great!"}
_LIKE = {"type": "like", "count": 25}


def _select(key, label, choices, default=None):
    return {"key": key, "label": label, "type": "select", "choices": choices, "default": default or choices[0][0]}


def _number(key, label, default, minimum=0, maximum=100):
    return {"key": key, "label": label, "type": "number", "default": default, "min": minimum, "max": maximum}


def _check(key, label, default=False):
    return {"key": key, "label": label, "type": "checkbox", "default": default}


def _text(key, label, default=""):
    return {"key": key, "label": label, "type": "text", "default": default}


def _gift(key, label):
    """A gift, chosen by its picture. None ("") stands for all gifts."""
    return {"key": key, "label": label, "type": "gift", "default": ""}


def _sim(label, event):
    return {"label": label, "simulate": event}


def _post(label, url, payload=None):
    return {"label": label, "post": url, "payload": payload or {}}


OVERLAYS = [
    {
        "id": "alerts", "name": "Alerts, Sounds & Speech", "group": "Essentials", "width": 1920, "height": 1080,
        "description": "Shows the alerts of your Actions & Events and plays their sounds and text-to-speech. Add it once, full screen. "
                       "Made for gift spam: small cards whose counter jumps when a viewer sends the same gift again, and a big show only for big gifts.",
        "options": [_select("mode", "Style", [["smart", "Smart: small cards, big show for big gifts"], ["compact", "Small cards only"],
                                               ["full", "Big show for every alert"]]),
                    _number("big", "Big show from (coins)", 1000, 1, 1000000),
                    _number("lanes", "Small cards at once", 4, 1, 6),
                    _select("side", "Small cards on the", [["left", "Left"], ["right", "Right"]]),
                    _number("size", "Size of the small cards (%)", 100, 50, 250),
                    _select("position", "Big show at the", [["center", "Centre"], ["top", "Top"], ["bottom", "Bottom"]]),
                    _check("themes", "Give each kind of gift its own animation", True),
                    _number("screen", "Screen (a rule's alert names the screen it goes to)", 1, 1, 8)],
        "tests": [_post("Gift spam", "/api/overlays/alerts/test", {"burst": 16}),
                  _post("Rose", "/api/overlays/alerts/test", {"gift": "Rose", "coins": 5}),
                  _post("TikTok", "/api/overlays/alerts/test", {"gift": "TikTok", "coins": 10}),
                  _post("Heart Me", "/api/overlays/alerts/test", {"gift": "Heart Me", "coins": 30}),
                  _post("GG", "/api/overlays/alerts/test", {"gift": "GG", "coins": 20}),
                  _post("Doughnut", "/api/overlays/alerts/test", {"gift": "Doughnut", "coins": 30}),
                  _post("Perfume", "/api/overlays/alerts/test", {"gift": "Perfume", "coins": 20}),
                  _post("Confetti", "/api/overlays/alerts/test", {"gift": "Confetti", "coins": 100}),
                  _post("Money Gun", "/api/overlays/alerts/test", {"gift": "Money Gun", "coins": 500}),
                  _post("Corgi", "/api/overlays/alerts/test", {"gift": "Corgi", "coins": 299}),
                  _post("Swan", "/api/overlays/alerts/test", {"gift": "Swan", "coins": 699}),
                  _post("Galaxy", "/api/overlays/alerts/test", {"gift": "Galaxy", "coins": 1000}),
                  _post("Sports Car", "/api/overlays/alerts/test", {"gift": "Sports Car", "coins": 7000}),
                  _post("Whale", "/api/overlays/alerts/test", {"gift": "Whale Diving", "coins": 2150}),
                  _post("Rocket", "/api/overlays/alerts/test", {"gift": "Rocket", "coins": 20000}),
                  _post("Dragon", "/api/overlays/alerts/test", {"gift": "Dragon Flame", "coins": 26999}),
                  _post("Crown", "/api/overlays/alerts/test", {"gift": "Crown", "coins": 1999}),
                  _post("Lion", "/api/overlays/alerts/test", {"gift": "Lion", "coins": 29999}),
                  _post("Follow", "/api/overlays/alerts/test", {"event_type": "follow"})],
    },
    {
        "id": "chat", "name": "Chat", "group": "Essentials", "width": 480, "height": 700,
        "description": "The live chat on your stream, with avatars and badges for moderators and subscribers.",
        "options": [
            _select("theme", "Look", [["bubble", "Bubbles"], ["transparent", "Text only"], ["compact", "Compact"]]),
            _number("max", "Messages shown", 8, 1, 30),
            _number("hide_after", "Hide after seconds of silence (0 = never)", 0, 0, 600),
            _check("bot", "Show chatbot answers", True),
            _check("translations", "Show the translation under a message (chat translation under Translator)", False),
            _check("badges", "Show TikTok's badges beside the name (gifter level, team, top gifters, Super Fan)", True),
            _check("fan_club", "Show the Fan Club level beside the name", False),
        ],
        "tests": [_sim("Send a message", _CHAT), _sim("A message with badges", {**_CHAT, "level": 26, "team": "Team", "place": 1}), _sim("A message in Spanish", {"type": "chat", "message": "Hola a todos, saludos desde México"}),
                  _post("Clear the overlay", "/api/chat/remove", {"all": True})],
    },
    {
        "id": "events", "name": "Activity Feed", "group": "Essentials", "width": 480, "height": 500,
        "description": "A running list of follows, gifts, shares, subscribers and likes.",
        "options": [
            _select("theme", "Look", [["glass", "Glass"], ["neon", "Neon"], ["minimal", "Minimal"], ["card", "Card"]]),
            _number("max", "Entries shown", 5, 1, 20),
            _select("position", "Newest entry", [["top", "At the top"], ["bottom", "At the bottom"]]),
            _check("likes", "Include likes", False),
            _check("joins", "Include joins", False),
        ],
        "tests": [_sim("Follow", _FOLLOW), _sim("Gift", _GIFT), _sim("Share", {"type": "share"})],
    },
    {
        "id": "goals", "name": "Goals", "group": "Essentials", "width": 600, "height": 300,
        "description": "All active goals as progress bars. A link for one single goal is in the Goals tab.",
        "options": [],
        "tests": [_sim("25 likes", _LIKE), _sim("Follow", _FOLLOW), _sim("Gift", _GIFT)],
    },
    {
        "id": "lastx", "name": "Last Follower / Gifter / …", "group": "Labels", "width": 440, "height": 360,
        "description": "Banners that always show the most recent follower, gifter, commenter, sharer or subscriber.",
        "options": [
            _select("theme", "Look", [["glass", "Glass"], ["neon", "Neon"], ["strip", "Strip"]]),
            _check("follower", "Last follower", True), _check("gifter", "Last gifter", True),
            _check("commenter", "Last comment", True), _check("sharer", "Last share", False),
            _check("subscriber", "Last subscriber", False),
        ],
        "tests": [_sim("Follow", _FOLLOW), _sim("Gift", _GIFT), _sim("Comment", _CHAT)],
    },
    {
        "id": "leaderboard", "name": "Leaderboard", "group": "Labels", "width": 420, "height": 520,
        "description": "Ranking of this stream's top gifters or top likers, the richest viewers, the highest levels, "
                       "or the Likeathon: a like ranking that melts, so viewers have to keep tapping to stay on top.",
        "options": [
            _select("kind", "Ranking", [["gifters", "Top gifters (this stream)"], ["likers", "Top likers (this stream)"],
                                         ["likeathon", "Likeathon (melting like ranking)"], ["coins", "Most coins (all time)"],
                                         ["level", "Highest level"], ["alltime_gifters", "Top gifters (all time)"]]),
            _select("theme", "Look", [["glass", "Glass"], ["neon", "Neon"], ["minimal", "Minimal"]]),
            _number("count", "Places", 5, 1, 20),
            _text("title", "Title (empty = automatic)", ""),
        ],
        "tests": [_sim("Gift", _GIFT), _sim("Big gift", _BIG_GIFT), _sim("25 likes", _LIKE)],
    },
    {
        "id": "viewers", "name": "Viewer Count", "group": "Labels", "width": 360, "height": 100,
        "description": "The number of people watching right now.",
        "options": [_select("theme", "Look", [["glass", "Glass"], ["neon", "Neon"], ["plain", "Plain text"]]),
                    _text("label", "Label", "watching")],
        "tests": [_sim("42 viewers", {"type": "viewer_count", "count": 42}), _sim("1,337 viewers", {"type": "viewer_count", "count": 1337})],
    },
    {
        "id": "timer", "name": "Subathon Timer", "group": "Interactive", "width": 520, "height": 200,
        "description": "The countdown from the Subathon Timer tab. Time is added by follows, gifts, shares and likes.",
        "options": [_select("style", "Look", [["", "As set in the Timer tab"], ["cyan", "Neon cyan"], ["red", "Warning red"],
                                               ["gold", "Luxury gold"], ["clean", "Clean white"]])],
        "tests": [_post("Add 60 seconds", "/api/timer/add", {"seconds": 60})],
    },
    {
        "id": "wheel", "name": "Wheel of Fortune", "group": "Interactive", "width": 600, "height": 600,
        "description": "The prize wheel from the Wheel tab. Spin it by hand or let a rule spin it.",
        "options": [],
        "tests": [_post("Spin", "/api/wheel/spin")],
    },
    {
        "id": "giveaway", "name": "Giveaway", "group": "Interactive", "width": 1080, "height": 1920,
        "description": "Viewers type a word to enter, and when the entries close the app draws the winners. It shows the prize, the word, the countdown and the draw, and stays out of sight while no giveaway runs. Set it up in the Giveaway tab.",
        "options": [],
        "tests": [_post("Open", "/api/giveaway/open"), _sim("A viewer enters", {"type": "chat", "message": "!win"}), _post("Draw", "/api/giveaway/draw")],
    },
    {
        "id": "giftrain", "name": "Gift Rain", "group": "Effects", "width": 1080, "height": 1920,
        "description": "Every gift falls into the picture and bounces. With pile-up on, gifts collect at the bottom.",
        "options": [
            _check("pile_up", "Let gifts pile up", True),
            _select("style", "Falling objects", [["gift", "The gift's picture"], ["coin", "Gold coins"]]),
            _number("max", "Most objects on screen", 120, 10, 400),
        ],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
    {
        "id": "game", "name": "Now Playing (Game)", "group": "Labels", "width": 600, "height": 200,
        "description": "The game you are playing, found automatically for Steam and Epic or set by hand under Integrations.",
        "options": [],
        "tests": [],
    },
    {
        "id": "songs", "name": "Song Request Player", "group": "Essentials", "width": 500, "height": 140, "path": "/widget",
        "description": "Plays the song request queue and shows the current song. The look is chosen in the Song Requests tab.",
        "options": [],
        "tests": [],
    },
    {
        "id": "nextsongs", "name": "Next Songs", "group": "Essentials", "width": 500, "height": 560,
        "description": "The song requests for your viewers: what plays now, the next songs with who asked for them, how many are waiting, and how to request one. "
                       "It is a list only, the music comes from the Song Request Player. Its look is chosen in the Song Requests tab.",
        "options": [_select("position", "Where", [["top", "At the top"], ["bottom", "At the bottom"]]),
                    _number("rows", "Next songs shown", 5, 1, 10), _number("size", "Size (%)", 100, 50, 250), _text("title", "Title (empty = automatic)", ""),
                    _check("now", "Show the song that plays now", True), _check("covers", "Show the covers", True), _check("how", "Show how to request a song", True),
                    _check("hide", "Hide while no song is waiting", False)],
        "tests": [_post("Show sample songs", "/api/songs/board/test")],
    },
    {
        "id": "songreply", "name": "Song Request Answers", "group": "Essentials", "width": 500, "height": 260,
        "description": "Tells viewers what became of their song request: which place it has in the queue, or why it was not added. "
                       "When many ask at once, their songs come together on one card. Its look is chosen in the Song Requests tab.",
        "options": [_select("position", "Where", [["top", "At the top"], ["bottom", "At the bottom"]]),
                    _number("seconds", "Seconds on screen", 7, 3, 30), _number("max", "Cards at once", 2, 1, 4), _number("size", "Size (%)", 100, 50, 250),
                    _number("sound", "Sound for an added song (%, 0 = silent)", 0, 0, 100),
                    _check("added", "Show songs that were added", True), _check("refused", "Show why a song was not added", True)],
        "tests": [_post("A song is added", "/api/songs/reply/test", {"what": "added"}), _post("A song is refused", "/api/songs/reply/test", {"what": "refused"}),
                  _post("Many at once", "/api/songs/reply/test", {"what": "many"})],
    },
    {
        "id": "giftfeed", "name": "Gift Feed", "group": "Essentials", "width": 480, "height": 420,
        "description": "The latest gifts with the gift's picture, who sent it and what it was worth.",
        "options": [_number("max", "Gifts shown", 5, 1, 20), _number("min", "Only gifts worth at least (coins)", 0, 0, 1000000)],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
    {
        "id": "counter", "name": "Counter", "group": "Labels", "width": 340, "height": 110,
        "description": "One number of this stream: likes, new followers, shares, gift coins and more. With a target it counts down (“37 to go”).",
        "options": [
            _select("kind", "Counts", [["likes", "Likes"], ["followers", "New followers"], ["shares", "Shares"], ["diamonds", "Gift coins"],
                                        ["gifts", "Gifts"], ["subscribers", "New subscribers"], ["messages", "Chat messages"],
                                        ["viewers", "Viewers now"], ["peak_viewers", "Most viewers"]]),
            _number("target", "Count down from a target (0 = count up)", 0, 0, 100000000),
            _select("theme", "Look", [["glass", "Glass"], ["plain", "Plain text"]]),
            _text("label", "Own label (empty = automatic)", ""),
        ],
        "tests": [_sim("25 likes", _LIKE), _sim("Follow", _FOLLOW), _sim("Gift", _GIFT)],
    },
    {
        "id": "topgift", "name": "Top Gift / Top Streak", "group": "Labels", "width": 480, "height": 130,
        "description": "The most valuable gift of this stream with its sender, or the longest gift streak.",
        "options": [_select("kind", "Shows", [["gift", "Most valuable gift"], ["streak", "Longest streak"]]), _text("title", "Title (empty = automatic)", "")],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
    {
        "id": "giftcounter", "name": "Gift Counter", "group": "Labels", "width": 340, "height": 120,
        "description": "Counts how often one gift was sent in this stream, with an optional target. Use it as many times as you like.",
        "options": [_gift("gift", "Gift to count"), _number("target", "Target (0 = none)", 0, 0, 100000000),
                    _select("count", "Counts", [["gifts", "Number of gifts"], ["coins", "Their coin value"]]), _text("label", "Own label", "")],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
    {
        "id": "fireworks", "name": "Gift Fireworks", "group": "Effects", "width": 1920, "height": 1080,
        "description": "Gifts launch fireworks over your stream. Bigger gifts launch more and bigger rockets.",
        "options": [_number("min", "Only gifts worth at least (coins)", 1, 0, 1000000), _number("max", "Most rockets per gift", 12, 1, 40),
                    _check("names", "Show who sent the gift", True)],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
    {
        "id": "cannon", "name": "Gift Cannon", "group": "Effects", "width": 1920, "height": 1080,
        "description": "Shoots the gifter's profile picture and the gift across the screen, with sparks and confetti.",
        "options": [_number("min", "Only gifts worth at least (coins)", 1, 0, 1000000), _number("size", "Size (%)", 100, 40, 300),
                    _number("max", "Most gift pictures per shot", 8, 1, 30)],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
    {
        "id": "fountain", "name": "Like Fountain", "group": "Effects", "width": 1080, "height": 1920,
        "description": "Hearts rise from the bottom whenever likes come in. The more likes, the bigger the fountain.",
        "options": [_select("art", "What rises", [["hearts", "Hearts"], ["stars", "Stars and sparkles"], ["flames", "Flames"], ["thumbs", "Thumbs up"], ["mixed", "A mix"]]),
                    _select("side", "Where", [["full", "Whole width"], ["left", "Left"], ["center", "Centre"], ["right", "Right"]]),
                    _number("size", "Size (%)", 100, 30, 300)],
        "tests": [_sim("25 likes", _LIKE), _sim("500 likes", {"type": "like", "count": 500})],
    },
    {
        "id": "emojify", "name": "Chat Reactions", "group": "Effects", "width": 1920, "height": 1080,
        "description": "Reactions viewers type in chat (hearts, flames, laughing faces and more) fly across the stream, drawn in TikNova's own style.",
        "options": [_number("max", "Most reactions per message", 6, 1, 20), _number("size", "Size (%)", 100, 40, 300)],
        # The test stands for a viewer typing reactions; the characters are written as code points.
        "tests": [_sim("Send reactions", {"type": "chat", "message": "so good \U0001F525\U0001F602\u2764\U0001F389"})],
    },
    {
        "id": "snow", "name": "Weather", "group": "Effects", "width": 1920, "height": 1080,
        "description": "Ambient snow, petals, stars, hearts or leaves drifting over your stream.",
        "options": [_select("kind", "What falls", [["snow", "Snow"], ["petals", "Petals"], ["stars", "Stars"], ["hearts", "Hearts"], ["leaves", "Leaves"]]),
                    _number("amount", "Amount", 50, 5, 200)],
        "tests": [],
    },
    {
        "id": "coinjar", "name": "Coin Jar", "group": "Interactive", "width": 600, "height": 800,
        "description": "Gifts drop into a glass jar and pile up. Shows this stream's gift coins, with an optional target for a full jar.",
        "options": [_number("target", "Coins that fill the jar (0 = no target)", 0, 0, 100000000), _number("max", "Most objects in the jar", 160, 20, 400)],
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT), _post("Empty the jar", "/api/overlays/coinjar/empty")],
    },
    {
        "id": "battle", "name": "Gift Battle", "group": "Games", "width": 920, "height": 240,
        "description": "Two gifts race each other to a target. Set it up and start it in the Games tab.",
        "options": [],
        "tests": [_post("Start", "/api/games/battle/start"), _sim("Rose for the left team", {"type": "gift", "gift": "Rose", "diamonds": 1, "count": 12}),
                  _sim("TikTok for the right team", {"type": "gift", "gift": "TikTok", "diamonds": 1, "count": 9})],
    },
    {
        "id": "coinmatch", "name": "Coin Match", "group": "Games", "width": 480, "height": 480,
        "description": "A live auction: when the clock runs out, the viewer who sent the most gift coins wins. Run it from the Games tab.",
        "options": [],
        "tests": [_post("Start", "/api/games/coinmatch/start"), _sim("Bid 5", _GIFT), _sim("Big bid", _BIG_GIFT), _post("End now", "/api/games/coinmatch/stop")],
    },
    {
        "id": "wingoal", "name": "Win Goal", "group": "Games", "width": 380, "height": 190,
        "description": "A win counter you move by hand from the Games tab, for challenges like “10 wins today”.",
        "options": [],
        "tests": [_post("+1 win", "/api/games/wingoal/add", {"amount": 1}), _post("Reset", "/api/games/wingoal/reset")],
    },
    {
        "id": "pointsdrop", "name": "Points Drop", "group": "Games", "width": 1920, "height": 1080,
        "description": "Coins rain onto the stream and the fastest viewers catch them by typing a command. Start it in the Games tab or let it start by itself.",
        "options": [],
        "tests": [_post("Start a drop", "/api/games/pointsdrop/start"), _sim("A viewer catches", {"type": "chat", "message": "!get"}),
                  _post("End now", "/api/games/pointsdrop/stop")],
    },
    {
        "id": "penalty", "name": "Penalty Battle", "group": "Games", "width": 920, "height": 600,
        "description": "Every gift is a penalty kick: bigger gifts score more often. A viewer can stand in goal with !keeper.",
        "options": [],
        "tests": [_post("Start", "/api/games/penalty/start"), _sim("Kick (5 roses)", _GIFT), _sim("Big kick", _BIG_GIFT),
                  _sim("Stand in goal", {"type": "chat", "message": "!keeper"}), _post("Reset", "/api/games/penalty/reset")],
    },
    {
        "id": "poll", "name": "Chat Poll", "group": "Games", "width": 560, "height": 460,
        "description": "Ask a question and let chat vote by typing a number. The bars move live. Run it from the Games tab.",
        "options": [_check("hide", "Hide while no poll is running", False)],
        "tests": [_post("Start", "/api/games/poll/start"), _sim("Vote 1", {"type": "chat", "message": "1"}),
                  _sim("Vote 2", {"type": "chat", "message": "2"}), _post("End now", "/api/games/poll/stop")],
    },
    {
        "id": "titan", "name": "Titan Raid", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A whole game for your stream: everyone fights one giant together. Likes are hits, gifts are big attacks and chat casts spells. "
                       "It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("25 likes", _LIKE), _sim("Fire", {"type": "chat", "message": "fire"}), _sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT),
                  _post("Titan strikes", "/api/titan/strike"), _post("Rally", "/api/titan/rally")],
    },
    {
        "id": "clash", "name": "Star Clash", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A whole game for your stream: four fleets fight over a galaxy map. Viewers join a fleet by typing its colour, likes give it power and gifts launch ships. "
                       "It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("Join cyan", {"type": "chat", "message": "cyan"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT),
                  _post("Asteroid storm", "/api/clash/storm"), _post("End the round", "/api/clash/finish")],
    },
    {
        "id": "comet", "name": "Comet Run", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A whole game for your stream: short races on a track that is new every time. Viewers type join to line up a comet, likes are its boost, "
                       "a gift is a shield or a trap for the leader. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("Line up", {"type": "chat", "message": "join"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT),
                  _post("Start the race", "/api/comet/start"), _post("End the race", "/api/comet/finish")],
    },
    {
        "id": "treasure", "name": "Treasure Grid", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A whole game for your stream: chat digs up a field of a hundred tiles for a buried treasure. Viewers type a field like C7, every empty field tells how close "
                       "the treasure is, likes refill the energy and gifts light a row or drop a bomb. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("Dig C7", {"type": "chat", "message": "C7"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT),
                  _post("Fill the energy", "/api/treasure/refill"), _post("New treasure", "/api/treasure/new")],
    },
    {
        "id": "skyline", "name": "Skyline", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A whole game for your stream, and the calm one: chat builds a tower together. Every like is a brick, a gift is a floor with the sender's name, chat votes on special floors "
                       "and holds the tower when a storm comes. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT), _sim("Vote 2", {"type": "chat", "message": "2"}),
                  _sim("Hold the tower", {"type": "chat", "message": "hold"}), _post("Send a storm", "/api/skyline/storm")],
    },
    {
        "id": "sprint", "name": "Brain Sprint", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A quiz game for your stream that needs no words: sums, rows of numbers, the odd shape, counting, memory. The game makes the tasks itself and they get harder as chat gets better. "
                       "It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("Start a round", {"type": "chat", "message": "sprint"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT),
                  _post("Show the answer", "/api/sprint/skip"), _post("End the round", "/api/sprint/stop")],
    },
    {
        "id": "quiz", "name": "Nova Quiz", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A quiz for your chat: a question with four answers, ten questions a round, a podium and coins. The questions are made from a library of thousands of facts, "
                       "so none comes twice, and you can add your own. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("Start a round", {"type": "chat", "message": "quiz"}), _sim("An answer", {"type": "chat", "message": "B"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT),
                  _post("Show the answer", "/api/quiz/skip"), _post("End the round", "/api/quiz/stop")],
    },
    {
        "id": "guess", "name": "Best Guess", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A quiz where nobody has to know the answer: every answer is a number, and whoever comes closest scores most. How high is this mountain, in which year did this game come out, "
                       "how many dots are these? You can ask your own question and give the answer afterwards. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("Start a round", {"type": "chat", "message": "guess"}), _sim("A guess", {"type": "chat", "message": "42"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT),
                  _post("Show the answer", "/api/guess/skip"), _post("End the round", "/api/guess/stop")],
    },
    {
        "id": "vault", "name": "Vault", "group": "Full-page games", "width": 540, "height": 960,
        "description": "Chat cracks a code together. A viewer types a code, and the vault answers how many digits are right and in their place and how many are right but somewhere else; "
                       "everybody sees every answer, so chat works the code out attempt by attempt. The vaults get harder as chat gets better. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A code", {"type": "chat", "message": "123"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _post("One more attempt", "/api/vault/extra"), _post("Show the code", "/api/vault/show")],
    },
    {
        "id": "versus", "name": "Chat versus you", "group": "Full-page games", "width": 540, "height": 960,
        "description": "Four in a row, your whole chat against you. Chat votes for a column by typing its number, you drop your disc from the dashboard or the dock, "
                       "and the score is kept from stream to stream. If you would rather watch, the computer plays for you. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A vote for column 4", {"type": "chat", "message": "4"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _post("My move: column 3", "/api/versus/move", {"column": 3}),
                  _post("New game", "/api/versus/new")],
    },
    {
        "id": "island", "name": "Last Island", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A knock-out with one winner. Viewers join, and before every wave everybody picks an island without seeing what the others pick: the fullest island goes under. "
                       "The last one standing wins. Lifebelts from likes and gifts save a castaway once. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A viewer joins", {"type": "chat", "message": "join"}), _sim("Picks island A", {"type": "chat", "message": "A"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT),
                  _post("Start now", "/api/island/start"), _post("Send the wave", "/api/island/wave")],
    },
    {
        "id": "drift", "name": "Nebula Drift", "group": "Full-page games", "width": 540, "height": 960,
        "description": "Chat steers one ship through a canyon of asteroids by majority. At every fork there is a safe short way and a dangerous long one, and viewers vote with 1 or 2. "
                       "A flight ends when the hull is gone; the distance record stays from stream to stream. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A vote for the left way", {"type": "chat", "message": "1"}), _sim("A vote for the right way", {"type": "chat", "message": "2"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT),
                  _post("Asteroids ahead", "/api/drift/asteroids")],
    },
    {
        "id": "guard", "name": "Gate Guard", "group": "Full-page games", "width": 540, "height": 960,
        "description": "Viewers man a wall with five lanes while waves of creatures march on the gate. A viewer types 1 to 5 to stand on a lane; their defender shoots by itself, and every like is a shot more. "
                       "The waves grow with your chat, and the number of waves held is the record to beat. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A defender on lane 3", {"type": "chat", "message": "3"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _post("Call the next wave", "/api/guard/wave"), _post("Repair the gate", "/api/guard/repair")],
    },
    {
        "id": "stardrop", "name": "Star Drop", "group": "Full-page games", "width": 540, "height": 960,
        "description": "A star falls through a field of bumpers into craters worth coins, with one jackpot that grows. A viewer types 1 to 9 to drop a star from that chute. "
                       "Drops are free: nobody stakes coins, so nobody can lose any. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A star from chute 5", {"type": "chat", "message": "5"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _post("Bonus round", "/api/stardrop/bonus"), _post("Move the craters", "/api/stardrop/shuffle")],
    },
    {
        "id": "pond", "name": "Moon Pond", "group": "Full-page games", "width": 540, "height": 960,
        "description": "Viewers fish in a pond at night and collect thirty creatures, from common to legendary, in an album that stays from stream to stream. The weather decides what comes to the surface. "
                       "A calm game that runs all evening. It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A viewer casts", {"type": "chat", "message": "cast"}), _sim("Shows their album", {"type": "chat", "message": "album"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT),
                  _post("Feeding frenzy", "/api/pond/frenzy"), _post("Other weather", "/api/pond/weather")],
    },
    {
        "id": "lamp", "name": "Lamplighter", "group": "Full-page games", "width": 540, "height": 960,
        "description": "The game you play yourself: you fly a little ship through a dark sky and light its stars, with the arrow keys or a click. With auto mode on it flies by itself while you talk. "
                       "Gifts help with sparks, meteor showers and a supernova, or make trouble with dark clouds, frost and a black hole; you choose which gift does what. "
                       "It fills a portrait or a landscape scene. Set it up in the Arcade tab.",
        "options": [],
        "tests": [_sim("A viewer writes in chat", {"type": "chat", "message": "hello"}), _sim("25 likes", _LIKE), _sim("5 roses", _GIFT), _post("A meteor shower", "/api/lamp/try", {"effect": "shower"}),
                  _post("A dark cloud", "/api/lamp/try", {"effect": "cloud"}), _post("Frost on the ship", "/api/lamp/try", {"effect": "frost"}), _post("A black hole", "/api/lamp/try", {"effect": "hole"})],
    },
    {
        "id": "shine", "name": "Station Shine", "group": "3D games", "width": 540, "height": 960,
        "description": "A full 3D game you play yourself: you ride a polisher pod across the glass deck of a space station and make it shine, while gifts send helper drones or make trouble with meteor dust, "
                       "slime and power cuts. It runs in a window of its own that you capture for the stream; open it with a Play button in the 3D Games tab.",
        "options": [],
        "tests": [_post("A service drone", "/api/shine/try", {"effect": "drone"}), _post("A shine wave", "/api/shine/try", {"effect": "wave"}), _post("Meteor dust", "/api/shine/try", {"effect": "dust"}),
                  _post("A slime blob", "/api/shine/try", {"effect": "slime"}), _post("Jammed brushes", "/api/shine/try", {"effect": "jam"}), _post("A power cut", "/api/shine/try", {"effect": "blackout"})],
    },
    {
        "id": "home", "name": "VacuumAdventure", "group": "3D games", "width": 540, "height": 960,
        "description": "A full 3D game you play yourself: you drive a classic round robot through real places, a living room after film night or a garden full of flowers, and leave them clean, while gifts send helper robots or make trouble with popcorn, "
                       "spilled drinks and a pillow fight. It runs in a window of its own that you capture for the stream; open it with a Play button in the 3D Games tab.",
        "options": [],
        "tests": [_post("A helper robot", "/api/home/try", {"effect": "helper"}), _post("A bubble wave", "/api/home/try", {"effect": "bubbles"}), _post("Rain of dirt", "/api/home/try", {"effect": "popcorn"}),
                  _post("Something tips over", "/api/home/try", {"effect": "spill"}), _post("Caught in the brushes", "/api/home/try", {"effect": "sock"}), _post("Out of sight", "/api/home/try", {"effect": "dark"})],
    },
    {
        "id": "buddies", "name": "Stream Buddies", "group": "Interactive", "width": 1920, "height": 360,
        "description": "Every active viewer gets a little creature that walks along the bottom of your stream. "
                       "It talks when they chat, jumps and grows when they gift and wears a crown when they lead.",
        "options": [_number("max", "Most buddies at once", 20, 3, 60), _number("size", "Size (%)", 100, 50, 250),
                    _number("idle", "Leaves after minutes of silence", 5, 1, 120), _check("names", "Show names", True),
                    _check("speech", "Show what they say", True), _check("joins", "Viewers who only join get one too", False)],
        "tests": [_sim("Chat", _CHAT), _sim("Gift", _GIFT), _sim("Big gift", _BIG_GIFT), _sim("25 likes", _LIKE), _sim("Follow", _FOLLOW)],
    },
    {
        "id": "points", "name": "Points & Levels", "group": "Interactive", "width": 460, "height": 620,
        "description": "Shows viewers earning coins and celebrates every level a viewer reaches.",
        "options": [_number("min", "Only amounts of at least", 5, 1, 1000000), _check("spent", "Also show coins being spent", False),
                    _check("levels", "Celebrate new levels", True), _number("max", "Cards at once", 5, 1, 12)],
        "tests": [_sim("Gift (earns coins)", {"type": "gift", "gift": "Rose", "diamonds": 1, "count": 40}), _sim("Big gift (levels)", _BIG_GIFT)],
    },
    {
        "id": "socials", "name": "Social Media Rotator", "group": "Labels", "width": 480, "height": 120,
        "description": "Your other channels, one after another. Enter them under Overlays > Social media.",
        "options": [_select("theme", "Look", [["glass", "Glass"], ["neon", "Neon"], ["plain", "Plain text"]])],
        "tests": [],
    },
    {
        "id": "subtitles", "name": "Subtitles", "group": "Essentials", "width": 1920, "height": 320,
        "description": "Shows what you answer a viewer, translated into their language, for a few seconds. "
                       "You answer from the chat in the Live tab or from the Translator.",
        "options": [_select("position", "Where", [["bottom", "At the bottom"], ["top", "At the top"]]), _number("size", "Text size (%)", 100, 50, 250),
                    _select("theme", "Look", [["glass", "Glass"], ["plain", "Text only"]]),
                    _check("original", "Also show what you typed", True), _check("names", "Say who the answer is for", True)],
        "tests": [_post("Show a sample", "/api/translate/subtitle/test")],
    },
    {
        "id": "interactions", "name": "How to Interact", "group": "Labels", "width": 520, "height": 130,
        "description": "Tells viewers what they can do on your stream. It builds itself from your rules, commands, song requests and text-to-speech.",
        "options": [_number("seconds", "Seconds per tip", 6, 2, 60), _check("gifts", "Tips for gifts", True),
                    _check("commands", "Tips for chat commands", True), _check("other", "Tips for follows, likes and shares", True)],
        "tests": [],
    },
    {
        "id": "ticker", "name": "Banner", "group": "Labels", "width": 1920, "height": 70,
        "description": "A running line of text across the stream. Separate entries with | and use {viewers}, {likes}, {followers}, {coins}, "
                       "{top_gifter}, {last_follower}, {last_gifter}, {last_sharer} or {last_subscriber} for live values.",
        "options": [_text("text", "Text", "Welcome to the stream! | Top gifter: {top_gifter} | Newest follower: {last_follower} | {likes} likes so far"),
                    _number("speed", "Speed", 80, 20, 400), _select("theme", "Look", [["glass", "Glass"], ["neon", "Neon"], ["gold", "Gold"], ["plain", "Plain text"]]),
                    _select("icon", "Between entries", [["star", "Star"], ["heart", "Heart"], ["sparkle", "Sparkle"], ["gem", "Gem"], ["flame", "Flame"]])],
        "tests": [_sim("Follow", _FOLLOW), _sim("Gift", _GIFT)],
    },
    {
        "id": "frame", "name": "Webcam Frame", "group": "Effects", "width": 1920, "height": 1080,
        "description": "A glowing, moving frame for your camera that flashes on gifts, follows and subscriptions. Resize the source to fit your camera.",
        "options": [_select("look", "Look", [["neon", "Neon"], ["gold", "Gold"], ["fire", "Fire"], ["ice", "Ice"], ["rainbow", "Rainbow"]]),
                    _number("thickness", "Thickness", 8, 2, 40), _number("radius", "Rounded corners", 32, 0, 400),
                    _check("react", "Flash on gifts and follows", True), _check("label", "Name the latest supporter", True)],
        "tests": [_sim("Follow", _FOLLOW), _sim("Gift", _GIFT), _sim("Big gift", _BIG_GIFT)],
    },
]
_BY_ID = {overlay["id"]: overlay for overlay in OVERLAYS}
_LEGACY = {"coinrain": "giftrain", "physics": "giftrain", "followers": "viewers", "halving": "timer"}


def overlay_path(overlay: dict) -> str:
    return overlay.get("path") or "/overlay/" + overlay["id"]


@app.route("/")
def page_dashboard():
    return i18n.localize_html(render_template("dashboard.html", version=VERSION, links=OVERLAY_HOST if cfg_get("overlay_links", LINKS)["studio"] else "", links_host=OVERLAY_HOST))


@app.route("/api/overlays")
def api_overlays():
    # The names, descriptions and option labels are shown in the app's language; ids, keys and values stay as they are.
    chosen = cfg_get("overlay_options")

    def shown(overlay: dict) -> dict:
        return {**overlay, "path": overlay_path(overlay), "chosen": _options(overlay, chosen.get(overlay["id"])), "name": i18n.t(overlay["name"]), "group": i18n.t(overlay["group"]),
                "description": i18n.t(overlay["description"]),
                "options": [{**option, "label": i18n.t(option["label"]),
                             **({"choices": [[choice[0], i18n.t(choice[1])] for choice in option["choices"]]} if "choices" in option else {})}
                            for option in overlay["options"]],
                "tests": [{**test, "label": i18n.t(test["label"])} for test in overlay["tests"]]}
    return ok(overlays=[shown(overlay) for overlay in OVERLAYS])


def _options(overlay: dict, values) -> dict:
    """The options that differ from their defaults, each in a form the overlay understands."""
    result = {}
    for option in overlay["options"]:
        key, default = option["key"], option["default"]
        if not isinstance(values, dict) or key not in values:
            continue
        value = values[key]
        if option["type"] == "checkbox":
            value = bool(value)
        elif option["type"] == "number":
            value = as_int(value, default, option["min"], option["max"])
        elif option["type"] == "select":
            value = value if value in [choice[0] for choice in option["choices"]] else default
        else:
            value = str(value or "")[:500]
        if value != default:
            result[key] = value
    return result


LINKS = {"studio": False}      # whether the links are for TikTok LIVE Studio, which takes none to localhost


def _name_leads_here() -> bool:
    """Whether this computer finds itself under the name of the links for LIVE Studio. A router or an ad blocker may refuse a
    name that leads to the computer itself; a line in the hosts file helps then."""
    try:
        return {found[4][0] for found in socket.getaddrinfo(OVERLAY_HOST, None, socket.AF_INET)} == {"127.0.0.1"}
    except OSError:
        return False


@app.route("/api/overlays/links", methods=["GET", "POST"])
def api_overlay_links():
    """For which program the dashboard shows the links of the overlays."""
    if request.method == "POST":
        cfg_set("overlay_links", {"studio": bool(body().get("studio"))})
        emit("overlay_links", cfg_get("overlay_links", LINKS), to="dashboard")      # another window of it shows links as well
    studio = cfg_get("overlay_links", LINKS)["studio"]
    return ok(studio=studio, ready=studio and _name_leads_here())


@app.route("/api/overlays/<overlay_id>/options", methods=["POST"])
def api_overlay_options(overlay_id):
    """Keep the options of an overlay's card, so it shows the next time what the copied link holds. The link itself
    carries its options as before; what runs in OBS does not change by this."""
    overlay = _BY_ID.get(overlay_id)
    if not overlay:
        return fail("Unknown overlay.", 404)
    stored = cfg_get("overlay_options")
    stored[overlay_id] = _options(overlay, body().get("options"))
    cfg_set("overlay_options", {key: value for key, value in stored.items() if value})
    return ok(chosen=stored[overlay_id])


# ── The coin jar ─────────────────────────────────────────────────────────────
# It shows this stream's gift coins. Emptying it touches only the jar: it counts on from there, and the counters of the
# stream, its rankings and the other overlays stay as they are.


def _jar() -> dict:
    """What the stream's counters stood at when the jar was emptied, or {} if that was in another stream."""
    emptied = cfg_get("coinjar")
    return emptied if emptied.get("started_at") == session.started_at else {}


@app.route("/api/overlays/coinjar")
def api_coinjar():
    emptied = _jar()
    return ok(emptied=emptied, coins=max(0, session.diamonds - emptied.get("diamonds", 0)))


@app.route("/api/overlays/coinjar/empty", methods=["POST"])
def api_coinjar_empty():
    with session.lock:
        emptied = {"started_at": session.started_at, "diamonds": session.diamonds, "gifts": session.gifts}
    cfg_set("coinjar", emptied)
    emit("jar_emptied", {"emptied": emptied, "stats": session.snapshot()})
    return ok()


@app.route("/api/overlays/alerts/test", methods=["POST"])
def api_overlay_alert_test():
    """Show a sample alert. The body may name a gift (to see its theme), a style or another event type.
    ``burst`` sends that many small gifts from a few viewers in quick succession, like real gift spam."""
    data = body()
    burst = as_int(data.get("burst"), 0, 0, 60)
    usual = i18n.said("{user} sent {count}x {gift}!")

    def sentence(text: str, **values) -> str:
        for name, value in values.items():
            text = text.replace("{" + name + "}", str(value))
        return text
    if burst:
        def spam():
            people = (("luna", "Luna"), ("max", "Max"), ("pixel_pete", "Pixel Pete"))
            gifts = ("Rose", "Rose", "Rose", "TikTok", "Heart Me", "GG")
            for step in range(burst):
                username, nickname = people[0] if step % 3 else random.choice(people)
                gift_name = gifts[0] if step % 4 else random.choice(gifts)
                count = random.randint(1, 5)
                emit("show_alert", {"event_type": "gift", "style": "auto", "gift": gift_name, "gift_image": "", "coins": count, "count": count,
                                    "text": sentence(usual, user=nickname, count=count, gift=gift_name), "media_url": "", "duration_ms": 4500,
                                    "username": username, "nickname": nickname, "avatar_url": ""})
                time.sleep(0.2)
        threading.Thread(target=spam, name="tiknova-alert-test", daemon=True).start()
        return ok()
    gift = str(data.get("gift") or "")[:60]
    event_type = "gift" if gift or not data.get("event_type") else str(data["event_type"])[:20]
    if event_type == "gift":
        gift = gift or "Rose"
        text = sentence(usual, user="Test Viewer", count=as_int(data.get("count"), 1, 1), gift=gift)
    else:
        text = sentence({"follow": i18n.said("{user} just followed!"), "share": i18n.said("{user} shared the stream!"),
                         "subscribe": i18n.said("{user} subscribed!")}.get(event_type) or i18n.said("{user} says hello!"), user="Test Viewer")
    emit("show_alert", {"event_type": event_type, "style": str(data.get("style") or "auto")[:20], "gift": gift, "gift_image": "",
                        "coins": as_int(data.get("coins"), 0, 0), "count": as_int(data.get("count"), 1, 1),
                        "text": text, "media_url": "", "duration_ms": 4500,
                        "username": "test_viewer", "nickname": "Test Viewer", "avatar_url": ""})
    return ok()


@app.route("/overlay/<overlay_id>")
def page_overlay(overlay_id):
    if overlay_id in _LEGACY:  # links from older versions keep working
        return redirect(url_for("page_overlay", overlay_id=_LEGACY[overlay_id], **request.args))
    overlay = _BY_ID.get(overlay_id)
    if not overlay or overlay.get("path"):
        abort(404)
    return i18n.localize_html(render_template(f"overlays/{overlay_id}.html", overlay=overlay, version=VERSION), i18n.audience())


@app.route("/overlay/goals/<int:goal_id>")
def page_overlay_goal(goal_id):
    return redirect(url_for("page_overlay", overlay_id="goals", goal=goal_id, **request.args))


DOCKS = [
    {"id": "activity", "name": "Activity", "description": "Follows, gifts, shares and subscribers as they happen."},
    {"id": "chat", "name": "Chat", "description": "The live chat, readable at a glance."},
    {"id": "controls", "name": "Controls", "description": "Timer, wheel, songs, games and your rules as buttons."},
]


@app.route("/api/docks")
def api_docks():
    return ok(docks=[dict(dock, path="/dock/" + dock["id"], name=i18n.t(dock["name"]), description=i18n.t(dock["description"])) for dock in DOCKS])


@app.route("/dock/<dock_id>")
def page_dock(dock_id):
    """A small page for OBS (Docks > Custom Browser Docks), so the stream can be run without leaving OBS."""
    dock = next((d for d in DOCKS if d["id"] == dock_id), None)
    if not dock:
        abort(404)
    return i18n.localize_html(render_template("dock.html", dock=dock, version=VERSION))


@app.route("/streambar/<part>")
def page_streambar(part):
    """What lies over a game for the streamer alone (cockpit.py): the strip with the match and the gifts, and the chat. Only the windows of the game's own program show it."""
    if part not in ("top", "chat"):
        abort(404)
    return i18n.localize_html(render_template("streambar.html", version=VERSION))


@app.route("/widget")
def page_widget():
    theme = request.args.get("theme") or get_settings().theme or "modern"
    return i18n.localize_html(render_template("widget.html", theme=theme, version=VERSION), i18n.audience())


@app.route("/avatars/<path:filename>")
def user_avatar(filename):
    return send_from_directory(paths.AVATARS_DIR, filename, max_age=86400)
