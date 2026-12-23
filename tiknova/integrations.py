"""Settings and helpers for the outside world: OBS, Discord, keystrokes, game detection."""
import collections
import re
import socket
import struct
import threading
import time
import unicodedata
from urllib.parse import urlsplit

import requests
from flask import request

from . import gamedetect, i18n, keys, obs
from .core import app, as_int, body, cfg_get, cfg_update, db, emit, fail, get_settings, logger, notify, ok

DISCORD_DEFAULTS = {
    "webhook_url": "",
    "live_alert": False,
    "live_message": "{streamer} is now live on TikTok! {url}",
}
_DISCORD_WEBHOOK = re.compile(r"^https://((canary|ptb)\.)?discord(app)?\.com/api/webhooks/\d+/[\w-]+$")
GAME_STYLES = ("cover_text", "text_only", "cover_only")


MINECRAFT_DEFAULTS = {"host": "127.0.0.1", "port": 25575, "password": "", "player": ""}
STREAMERBOT_DEFAULTS = {"host": "127.0.0.1", "port": 7474}


class DiscordError(RuntimeError):
    pass


class MinecraftError(RuntimeError):
    pass


def _rcon_packet(request_id: int, kind: int, payload: str) -> bytes:
    data = struct.pack("<ii", request_id, kind) + payload.encode("utf-8") + b"\x00\x00"
    return struct.pack("<i", len(data)) + data


def _rcon_read(sock) -> tuple[int, int, str]:
    def exactly(count: int) -> bytes:
        chunks = b""
        while len(chunks) < count:
            part = sock.recv(count - len(chunks))
            if not part:
                raise MinecraftError("The Minecraft server closed the connection.")
            chunks += part
        return chunks
    length = struct.unpack("<i", exactly(4))[0]
    if not 10 <= length <= 8192:
        raise MinecraftError("The Minecraft server sent an answer TikNova does not understand.")
    data = exactly(length)
    request_id, kind = struct.unpack("<ii", data[:8])
    return request_id, kind, data[8:-2].decode("utf-8", "replace")


def for_console(event: dict) -> dict:
    """The event for the text of a console command. What a viewer wrote stays inside its line and inside the quotes the
    streamer put around it: no line breaks, no straight quotes, no backslashes, and not longer than a line of chat."""
    def tame(text: str) -> str:
        text = "".join(" " if unicodedata.category(ch) in ("Cc", "Zl", "Zp") else ch for ch in text)
        return " ".join(text.replace("\\", "").replace('"', "”").replace("'", "’").split())[:200]
    return {key: tame(value) if isinstance(value, str) else value for key, value in event.items()}


def minecraft_command(commands: str) -> str:
    """Run one or more commands (one per line) on a Minecraft server through its
    remote console (RCON). ``{player}`` is replaced by the player name from the
    settings; a line ``delay 500`` waits that many milliseconds."""
    config = cfg_get("minecraft", MINECRAFT_DEFAULTS)
    if not config["password"]:
        raise MinecraftError("Minecraft is not set up yet (Integrations > Minecraft).")
    lines = [line.strip().lstrip("/") for line in commands.replace("{player}", config["player"]).splitlines() if line.strip()][:20]
    if not lines:
        raise MinecraftError("The Minecraft command is empty.")
    try:
        with socket.create_connection((config["host"], int(config["port"])), timeout=5) as sock:
            sock.settimeout(5)
            sock.sendall(_rcon_packet(1, 3, config["password"]))
            request_id, kind, _ = _rcon_read(sock)
            while kind != 2:  # some servers send an empty packet before the answer to the login
                request_id, kind, _ = _rcon_read(sock)
            if request_id == -1:
                raise MinecraftError("The Minecraft server refused the RCON password.")
            answer, sent = "", 0
            for number, line in enumerate(lines):
                if line.lower().startswith("delay "):
                    time.sleep(min(5.0, max(0.0, as_int(line.split()[1], 0) / 1000)))
                    continue
                sock.sendall(_rcon_packet(10 + number, 2, line))
                answer = _rcon_read(sock)[2]
                sent += 1
    except OSError as error:
        raise MinecraftError("The Minecraft server could not be reached. Is it running with RCON enabled?") from error
    return ("Minecraft: " + (answer.strip() or f"{sent} command{'' if sent == 1 else 's'} sent"))[:200]


def streamerbot_action(name: str, event: dict) -> None:
    """Run an action in Streamer.bot through its HTTP server (Servers/Clients > HTTP Server)."""
    config = cfg_get("streamerbot", STREAMERBOT_DEFAULTS)
    args = {"user": event.get("nickname") or event.get("username") or "", "userName": event.get("username") or "", "gift": event.get("gift") or "",
            "count": event.get("count", 1), "coins": event.get("diamonds_total", 0), "message": event.get("message") or "", "source": "TikNova"}
    try:
        response = requests.post(f"http://{config['host']}:{int(config['port'])}/DoAction", json={"action": {"name": name}, "args": args}, timeout=5)
    except requests.RequestException as error:
        raise RuntimeError("Streamer.bot could not be reached. Start its HTTP server under Servers/Clients.") from error
    if response.status_code >= 400:
        raise RuntimeError(f"Streamer.bot answered with status {response.status_code}. Does the action \"{name}\" exist?")


# ── Discord ──────────────────────────────────────────────────────────────────
# Discord takes about five messages in two seconds and refuses the rest for a moment. So what rules want to post
# waits in a line, and one worker sends it: everything that waits goes out together, and a refused post is sent again.

_discord_line: "collections.deque[str]" = collections.deque(maxlen=300)
_discord_lock = threading.Lock()
_discord_worker: threading.Thread | None = None
_discord_last = {"ok": None, "message": "", "at": 0.0}      # how the last post went, for the Integrations tab
_discord_told = {"message": "", "at": 0.0}


def _webhook(message: str) -> tuple[str, str]:
    """The address and the text to post. Raises if something is missing."""
    url = (cfg_get("discord", DISCORD_DEFAULTS).get("webhook_url") or "").strip()
    if not url:
        raise DiscordError("No Discord webhook is set up yet (Integrations > Discord).")
    if not _DISCORD_WEBHOOK.match(url):
        raise DiscordError("The Discord webhook link is not valid.")
    message = (message or "").strip()[:1900]
    if not message:
        raise DiscordError("The Discord message is empty.")
    return url, message


def _wait_asked(response) -> float:
    """How many seconds Discord wants to be left alone."""
    try:
        return max(0.5, float((getattr(response, "headers", None) or {}).get("Retry-After") or 2))
    except ValueError:
        return 2.0


def _post_discord(message: str, patience: float) -> None:
    """Post now. When Discord says "too many", wait as long as it asks, ``patience`` seconds in all."""
    url, message = _webhook(message)
    try:
        while True:
            try:
                response = requests.post(url, json={"content": message, "allowed_mentions": {"parse": []}}, timeout=8)
            except requests.RequestException as error:
                raise DiscordError(f"Discord could not be reached: {error.__class__.__name__}") from error
            if response.status_code != 429 or _wait_asked(response) > patience:
                break
            patience -= _wait_asked(response)
            time.sleep(_wait_asked(response))
        if response.status_code in (401, 403, 404):
            raise DiscordError("Discord does not know this webhook any more. Make a new one and paste its link under Integrations > Discord.")
        if response.status_code >= 300:
            raise DiscordError(f"Discord answered with status {response.status_code}.")
    except DiscordError as error:
        _discord_last.update(ok=False, message=str(error), at=time.time())
        raise
    _discord_last.update(ok=True, message="", at=time.time())


def send_discord(message: str) -> None:
    """Post a message to the configured Discord webhook, now. Raises if that fails."""
    _post_discord(message, patience=4)


def discord_later(message: str) -> None:
    """Put a message in the line. Raises at once if no webhook is set up; a failure on the way is shown in the dashboard."""
    global _discord_worker
    message = _webhook(message)[1]
    with _discord_lock:
        _discord_line.append(message)
        if _discord_worker is None:
            _discord_worker = threading.Thread(target=_work_off_discord, name="tiknova-discord", daemon=True)
            _discord_worker.start()


def _tell_discord(error: DiscordError) -> None:
    """Show in the dashboard that a message did not arrive. The same reason once a minute: in a gift rain it is the same for every message."""
    logger.warning("Discord: %s", error)
    if _discord_told["message"] != str(error) or time.time() - _discord_told["at"] >= 60:
        _discord_told.update(message=str(error), at=time.time())
        notify(f"A message did not reach Discord. {i18n.t(str(error))}", "error")


def _work_off_discord() -> None:
    global _discord_worker
    while True:
        with _discord_lock:
            if not _discord_line:
                _discord_worker = None
                return
            text = _discord_line.popleft()
            while _discord_line and len(text) + 1 + len(_discord_line[0]) <= 1900:
                text += "\n" + _discord_line.popleft()
        with app.app_context():
            try:
                _post_discord(text, patience=60)
            except DiscordError as error:
                _tell_discord(error)
            except Exception:  # noqa: BLE001 - the next message may still get through
                logger.exception("The Discord worker stumbled")


def announce_live(streamer: str) -> None:
    """Called when the TikTok stream connects. Sends the live alert if enabled. Returns at once: the connection must not wait for Discord."""
    config = cfg_get("discord", DISCORD_DEFAULTS)
    if not config.get("live_alert") or not config.get("webhook_url"):
        return
    message = (config.get("live_message") or DISCORD_DEFAULTS["live_message"])
    try:
        discord_later(message.replace("{streamer}", streamer).replace("{url}", f"https://www.tiktok.com/@{streamer}/live"))
    except DiscordError as error:
        _tell_discord(error)


def game_config() -> dict:
    settings = get_settings()
    extra = cfg_get("game", gamedetect.DEFAULTS)
    style = settings.game_overlay_style if settings.game_overlay_style in GAME_STYLES else "cover_text"
    return {
        "style": style,
        "prefix": settings.game_overlay_prefix if settings.game_overlay_prefix is not None else "Currently Playing:",
        "autohide": settings.game_overlay_autohide is not False,
        "enabled": bool(extra.get("enabled")),
        "manual_name": extra.get("manual_name") or "",
        "manual_image": extra.get("manual_image") or "",
    }


# ── Routes ───────────────────────────────────────────────────────────────────


@app.route("/api/integrations/obs", methods=["GET", "POST"])
def api_obs_config():
    settings = get_settings()
    if request.method == "POST":
        data = body()
        settings.obs_ws_host = str(data.get("host") or "localhost").strip()[:255]
        settings.obs_ws_port = as_int(data.get("port"), 4455, 1, 65535)
        settings.obs_ws_password = str(data.get("password") or "")[:255]
        db.session.commit()
        obs.disconnect()
        status = obs.status()
        if not status["connected"]:
            return fail(status.get("error", "Could not connect to OBS."), 200, saved=True, status=status)
        return ok(status=status)
    return ok(host=settings.obs_ws_host or "localhost", port=settings.obs_ws_port or 4455,
              password=settings.obs_ws_password or "")


@app.route("/api/obs/status")
def api_obs_status():
    return ok(status=obs.status())


@app.route("/api/obs/scenes")
def api_obs_scenes():
    try:
        return ok(scenes=obs.scenes())
    except obs.ObsError as error:
        return fail(str(error), 200, scenes=[])


@app.route("/api/obs/sources")
def api_obs_sources():
    try:
        return ok(sources=obs.sources())
    except obs.ObsError as error:
        return fail(str(error), 200, sources=[])


@app.route("/api/obs/refresh", methods=["POST"])
def api_obs_refresh():
    """Load every overlay again that OBS shows but that is not connected."""
    try:
        return ok(count=obs.refresh_overlays(as_int(urlsplit("//" + request.host).port, 80), by_hand=True))
    except obs.ObsError as error:
        return fail(str(error), 200)


@app.route("/api/integrations/discord", methods=["GET", "POST"])
def api_discord_config():
    if request.method == "POST":
        data = body()
        changes = {}
        if "webhook_url" in data:
            url = str(data["webhook_url"]).strip()
            if url and not _DISCORD_WEBHOOK.match(url):
                return fail("That is not a Discord webhook link. It starts with https://discord.com/api/webhooks/")
            if url != cfg_get("discord", DISCORD_DEFAULTS)["webhook_url"]:
                _discord_last.update(ok=None, message="", at=0.0)
                _discord_told.update(message="", at=0.0)
            changes["webhook_url"] = url
        if "live_alert" in data:
            changes["live_alert"] = bool(data["live_alert"])
        if "live_message" in data:
            changes["live_message"] = str(data["live_message"]).strip()[:500] or DISCORD_DEFAULTS["live_message"]
        cfg_update("discord", changes, DISCORD_DEFAULTS)
    return ok(config=cfg_get("discord", DISCORD_DEFAULTS), last=dict(_discord_last))


@app.route("/api/integrations/discord/test", methods=["POST"])
def api_discord_test():
    try:
        send_discord("TikNova is connected to this channel.")
        return ok()
    except DiscordError as error:
        return fail(str(error))


@app.route("/api/integrations/game", methods=["GET", "POST"])
def api_game_config():
    if request.method == "POST":
        data = body()
        settings = get_settings()
        if data.get("style") in GAME_STYLES:
            settings.game_overlay_style = data["style"]
        if "prefix" in data:
            settings.game_overlay_prefix = str(data["prefix"])[:50]
        if "autohide" in data:
            settings.game_overlay_autohide = bool(data["autohide"])
        db.session.commit()
        changes = {}
        if "enabled" in data:
            changes["enabled"] = bool(data["enabled"])
        if "manual_name" in data:
            changes["manual_name"] = str(data["manual_name"]).strip()[:80]
        if "manual_image" in data:
            image = str(data["manual_image"]).strip()[:500]
            changes["manual_image"] = image if image.startswith(("http://", "https://", "/static/")) else ""
        if data.get("not_a_game") or data.get("a_game"):      # a program that is never shown, and one that is again
            left = [name for name in gamedetect.not_games() if name.lower() != str(data.get("a_game") or data["not_a_game"]).lower()]
            changes["not_games"] = left + ([str(data["not_a_game"])[:200]] if data.get("not_a_game") else [])
        if changes:
            cfg_update("game", changes, gamedetect.DEFAULTS)
        emit("game_config_updated", game_config())
        gamedetect.refresh()
    return ok(config=game_config(), current=gamedetect.current(), not_games=gamedetect.not_games())


@app.route("/api/game/current")
def api_game_current():
    return ok(config=game_config(), current=gamedetect.current())


@app.route("/api/integrations/minecraft", methods=["GET", "POST"])
def api_minecraft_config():
    if request.method == "POST":
        data = body()
        changes = {}
        if "host" in data:
            changes["host"] = str(data["host"]).strip()[:255] or "127.0.0.1"
        if "port" in data:
            changes["port"] = as_int(data["port"], 25575, 1, 65535)
        if "password" in data:
            changes["password"] = str(data["password"])[:255]
        if "player" in data:
            changes["player"] = str(data["player"]).strip()[:40]
        cfg_update("minecraft", changes, MINECRAFT_DEFAULTS)
    return ok(config=cfg_get("minecraft", MINECRAFT_DEFAULTS))


@app.route("/api/integrations/minecraft/test", methods=["POST"])
def api_minecraft_test():
    try:
        return ok(message=minecraft_command("list"))
    except MinecraftError as error:
        return fail(str(error))


@app.route("/api/integrations/streamerbot", methods=["GET", "POST"])
def api_streamerbot_config():
    if request.method == "POST":
        data = body()
        changes = {}
        if "host" in data:
            changes["host"] = str(data["host"]).strip()[:255] or "127.0.0.1"
        if "port" in data:
            changes["port"] = as_int(data["port"], 7474, 1, 65535)
        cfg_update("streamerbot", changes, STREAMERBOT_DEFAULTS)
    return ok(config=cfg_get("streamerbot", STREAMERBOT_DEFAULTS))


@app.route("/api/integrations/keys")
def api_keys_status():
    usable, reason = keys.available()
    return ok(available=usable, reason=reason)


@app.route("/api/integrations/keys/check", methods=["POST"])
def api_keys_check():
    """Validate a keystroke text without pressing anything."""
    try:
        steps = keys.parse(str(body().get("keys") or ""))
        return ok(steps=len(steps))
    except keys.KeyError_ as error:
        return fail(str(error))
