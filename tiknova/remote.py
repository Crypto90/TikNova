"""Remote control links: one address per action, for a Stream Deck, a macro
pad or any program that can open a web address on this computer.

Every link carries a secret key, so only someone who was given the link can
use it. Example: http://127.0.0.1:5000/remote/<key>/rule/3
"""
import hmac
import os
import secrets
from urllib.parse import quote

from flask import request

from . import actions, games, paths, timer, wheel
from .core import app, as_int, cfg_get, cfg_set, emit_audio, fail, ok


def key() -> str:
    """The secret part of the links. Created on first use."""
    stored = cfg_get("remote").get("key")
    if not stored:
        stored = secrets.token_urlsafe(18)
        cfg_set("remote", {"key": stored})
    return stored


def _allowed(given: str) -> bool:
    return hmac.compare_digest(given.encode(), key().encode())


@app.route("/api/remote", methods=["GET", "POST"])
def api_remote():
    """The key for the dashboard. POST makes a new one, which ends all old links."""
    if request.method == "POST":
        cfg_set("remote", {"key": secrets.token_urlsafe(18)})
    return ok(key=key())


@app.route("/remote/<given>/rule/<int:rule_id>")
def remote_rule(given, rule_id):
    if not _allowed(given):
        return fail("Wrong key.", 403)
    if not actions.run_rule(rule_id, actions.by_hand("remote")):
        return fail("Rule not found.", 404)
    return ok(ran=rule_id)


@app.route("/remote/<given>/sound/<path:filename>")
def remote_sound(given, filename):
    if not _allowed(given):
        return fail("Wrong key.", 403)
    target = paths.safe_join(paths.SOUNDS_DIR, filename)
    if not target or not os.path.isfile(target):
        return fail("Sound not found.", 404)
    emit_audio("play_sound", {"url": "/user/sounds/" + quote(os.path.basename(target)), "volume": as_int(request.args.get("volume"), 100, 0, 100) / 100})
    return ok(played=os.path.basename(target))


@app.route("/remote/<given>/timer/<action>")
def remote_timer(given, action):
    if not _allowed(given):
        return fail("Wrong key.", 403)
    if action == "start":
        state = timer.start()
    elif action == "pause":
        state = timer.pause()
    elif action == "toggle":
        state = timer.pause() if timer.state()["running"] else timer.start()
    elif action == "reset":
        state = timer.reset()
    elif action == "add":
        state = timer.add(as_int(request.args.get("seconds"), 60, -86400, 86400))
    else:
        return fail("Unknown timer action.", 404)
    return ok(timer=state)


@app.route("/remote/<given>/wheel/spin")
def remote_wheel(given):
    if not _allowed(given):
        return fail("Wrong key.", 403)
    wheel.spin()
    return ok()


@app.route("/remote/<given>/game/<game>/<action>")
def remote_game(given, game, action):
    if not _allowed(given):
        return fail("Wrong key.", 403)
    runner = games._ACTIONS.get(game)
    if not runner or action not in ("start", "stop", "reset", "add"):
        return fail("Unknown game or action.", 404)
    try:
        return ok(state=runner(action, {"amount": as_int(request.args.get("amount"), 1, -1000, 1000)}))
    except ValueError as error:
        return fail(str(error))
