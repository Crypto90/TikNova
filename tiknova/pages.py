"""The pages: dashboard, overlays and the song widget.

``OVERLAYS`` describes every overlay once. The dashboard builds its gallery
(options, link, preview, test buttons) from this list, so an overlay that is
listed here is reachable, configurable and testable without extra code.
"""
import random
import threading
import time

from flask import abort, redirect, render_template, request, send_from_directory, url_for

from . import i18n, paths
from .core import VERSION, app, as_int, body, emit, get_settings, ok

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
        ],
        "tests": [_sim("Send a message", _CHAT), _sim("A message in Spanish", {"type": "chat", "message": "Hola a todos, saludos desde México"})],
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
        "id": "viewers", "name": "Viewer Count", "group": "Labels", "width": 260, "height": 100,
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
        "description": "Counts how often one gift was sent in this stream, with an optional target. Leave the gift empty to count all gifts. Use it as many times as you like.",
        "options": [_text("gift", "Gift to count (empty = all)", "Rose"), _number("target", "Target (0 = none)", 0, 0, 100000000),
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
        "tests": [_sim("5 roses", _GIFT), _sim("Big gift", _BIG_GIFT), _post("Empty the jar", "/api/stats/reset")],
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
    return i18n.localize_html(render_template("dashboard.html", version=VERSION))


@app.route("/api/overlays")
def api_overlays():
    # The names, descriptions and option labels are shown in the app's language; ids, keys and values stay as they are.
    def shown(overlay: dict) -> dict:
        return {**overlay, "path": overlay_path(overlay), "name": i18n.t(overlay["name"]), "group": i18n.t(overlay["group"]),
                "description": i18n.t(overlay["description"]),
                "options": [{**option, "label": i18n.t(option["label"]),
                             **({"choices": [[choice[0], i18n.t(choice[1])] for choice in option["choices"]]} if "choices" in option else {})}
                            for option in overlay["options"]],
                "tests": [{**test, "label": i18n.t(test["label"])} for test in overlay["tests"]]}
    return ok(overlays=[shown(overlay) for overlay in OVERLAYS])


@app.route("/api/overlays/alerts/test", methods=["POST"])
def api_overlay_alert_test():
    """Show a sample alert. The body may name a gift (to see its theme), a style or another event type.
    ``burst`` sends that many small gifts from a few viewers in quick succession, like real gift spam."""
    data = body()
    burst = as_int(data.get("burst"), 0, 0, 60)
    if burst:
        def spam():
            people = (("luna", "Luna"), ("max", "Max"), ("pixel_pete", "Pixel Pete"))
            gifts = ("Rose", "Rose", "Rose", "TikTok", "Heart Me", "GG")
            for step in range(burst):
                username, nickname = people[0] if step % 3 else random.choice(people)
                gift_name = gifts[0] if step % 4 else random.choice(gifts)
                count = random.randint(1, 5)
                emit("show_alert", {"event_type": "gift", "style": "auto", "gift": gift_name, "gift_image": "", "coins": count, "count": count,
                                    "text": f"{nickname} sent {count}x {gift_name}!", "media_url": "", "duration_ms": 4500,
                                    "username": username, "nickname": nickname, "avatar_url": ""})
                time.sleep(0.2)
        threading.Thread(target=spam, name="tiknova-alert-test", daemon=True).start()
        return ok()
    gift = str(data.get("gift") or "")[:60]
    event_type = "gift" if gift or not data.get("event_type") else str(data["event_type"])[:20]
    if event_type == "gift":
        gift = gift or "Rose"
        text = f"Test Viewer sent {gift}!"
    else:
        text = {"follow": "Test Viewer just followed!", "share": "Test Viewer shared the stream!",
                "subscribe": "Test Viewer subscribed!"}.get(event_type, "Test Viewer says hello!")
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
    return render_template(f"overlays/{overlay_id}.html", overlay=overlay)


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
    return i18n.localize_html(render_template("dock.html", dock=dock))


@app.route("/widget")
def page_widget():
    theme = request.args.get("theme") or get_settings().theme or "modern"
    return render_template("widget.html", theme=theme)


@app.route("/avatars/<path:filename>")
def user_avatar(filename):
    return send_from_directory(paths.AVATARS_DIR, filename, max_age=86400)
