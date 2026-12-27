"""A pretend OBS for the tests: it speaks obs-websocket 5 over a real connection, as OBS itself does.

Two scenes, and a camera that is only in the one that is not live. ``groups`` names the groups of a scene, whose sources are in
``items`` like those of a scene; ``pages`` are the browser sources and their addresses. ``habit`` is how it sends what it says.

It also gives pictures of its scenes and sources (tests/test_preview.py). ``size`` is how big its own picture is, ``canvases`` its further ones as
{number: (name, size, scenes)}, None for an OBS that does not know such a thing yet; ``skipped`` and ``drawn`` are its counters. A picture takes
``slow`` seconds. Everything asked for is in ``wishes``. ``muted`` are its microphones as {name: whether it is muted}, None for one that has just been taken out.
"""
import base64
import json
import socket
import threading
import time

from wsproto import ConnectionType, WSConnection
from wsproto.events import AcceptConnection, CloseConnection, Ping, Request, TextMessage

from tiknova.obs_socket import answer_to

MAIN_CANVAS = "6c69626f-6273-4c00-9d88-c5136d61696e"
SALT, CHALLENGE = "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=", "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY="


class PretendObs:
    def __init__(self):
        self.program, self.items, self.calls = "Gameplay", {("Just Chatting", "Camera"): [7, False]}, []
        self.groups, self.pages, self.muted = {}, {}, {}
        self.scenes, self.size, self.canvases, self.skipped, self.drawn, self.slow, self.starting, self.wishes = ["Just Chatting", "Gameplay"], (1920, 1080), None, 0, 0, 0, False, []
        self.password, self.habit, self.visits, self.asked, self._open = "", "plain", 0, [], []
        self._door = socket.create_server(("127.0.0.1", 0))
        self.port = self._door.getsockname()[1]
        threading.Thread(target=self._wait, daemon=True).start()

    def drop(self):
        """OBS was closed: every connection is gone."""
        while self._open:
            line = self._open.pop()
            try:
                line.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def stop(self):
        try:
            self._door.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass                                                    # not every system can shut down a socket that listens
        self._door.close()
        self.drop()

    def _wait(self):
        while True:
            try:
                line = self._door.accept()[0]
            except OSError:
                return
            self.visits += 1
            self._open.append(line)
            threading.Thread(target=self._talk, args=(line,), daemon=True).start()

    def _say(self, ws, op, data):
        text = json.dumps({"op": op, "d": data})
        if self.habit == "in pieces":
            half = len(text) // 2
            return ws.send(TextMessage(data=text[:half], message_finished=False)) + ws.send(TextMessage(data=text[half:]))
        before = b""
        if self.habit == "with pings":
            before = ws.send(Ping(payload=b"there?"))
        if self.habit == "with news":
            before = ws.send(TextMessage(data=json.dumps({"op": 5, "d": {"eventType": "ExitStarted", "eventIntent": 1}})))
        return before + ws.send(TextMessage(data=text))

    def _talk(self, line):
        ws, known = WSConnection(ConnectionType.SERVER), False
        try:
            while True:
                data = line.recv(65536)
                if not data:
                    return
                ws.receive_data(data)
                for event in ws.events():
                    if isinstance(event, Request):
                        if self.habit == "silent":
                            continue
                        hello = {"obsWebSocketVersion": "5.5.2", "rpcVersion": 1}
                        if self.password:
                            hello["authentication"] = {"challenge": CHALLENGE, "salt": SALT}
                        accepted, first = ws.send(AcceptConnection()), self._say(ws, 0, hello)
                        if self.habit == "in one go":               # the greeting comes together with the handshake
                            line.sendall(accepted + first)
                        else:
                            line.sendall(accepted)
                            line.sendall(first)
                    elif isinstance(event, TextMessage):
                        message = json.loads(event.data)
                        if message["op"] == 1:
                            if self.password and message["d"].get("authentication") != answer_to(self.password, SALT, CHALLENGE):
                                line.sendall(ws.send(CloseConnection(code=4009, reason="Authentication failed.")))
                                return
                            known = True
                            line.sendall(self._say(ws, 2, {"negotiatedRpcVersion": 1}))
                        elif message["op"] == 6 and known:
                            line.sendall(self._say(ws, 7, self._answer(message["d"])))
                    elif isinstance(event, CloseConnection):
                        line.sendall(ws.send(event.response()))
                        return
        except OSError:
            pass
        finally:
            line.close()

    def _answer(self, asked):
        kind, wish = asked["requestType"], asked.get("requestData") or {}
        self.asked.append(kind)
        self.wishes.append((kind, wish))
        found, scenes = {}, self.scenes
        item = next((item for item in self.items.values() if item[0] == wish.get("sceneItemId")), None)
        missing = {"result": False, "code": 600, "comment": "No source was found by that name."}
        status = {"result": True, "code": 100}
        if kind == "GetVersion":
            found = {"obsVersion": "30.2.0", "obsWebSocketVersion": "5.5.2", "rpcVersion": 1}
        elif self.starting:
            status = {"result": False, "code": 207, "comment": "OBS is not ready to perform the request."}
        elif kind == "GetVideoSettings":
            found = {"baseWidth": self.size[0], "baseHeight": self.size[1], "outputWidth": 1280, "outputHeight": 720, "fpsNumerator": 60, "fpsDenominator": 1}
        elif kind == "GetStats":
            self.drawn += 100
            found = {"renderSkippedFrames": self.skipped, "renderTotalFrames": self.drawn, "outputSkippedFrames": 0, "outputTotalFrames": self.drawn}
        elif kind == "GetCurrentProgramScene":
            found = {"currentProgramSceneName": self.program, "sceneName": self.program}
        elif kind == "GetCanvasList" and self.canvases is not None:
            found = {"canvases": [{"canvasName": "Main", "canvasUuid": MAIN_CANVAS, "canvasFlags": {"MAIN": True}, "canvasVideoSettings": {"baseWidth": self.size[0], "baseHeight": self.size[1]}}]
                     + [{"canvasName": name, "canvasUuid": uuid, "canvasFlags": {"MAIN": False}, "canvasVideoSettings": {"baseWidth": size[0], "baseHeight": size[1]}} for uuid, (name, size, _scenes) in self.canvases.items()]}
        elif kind == "GetSceneList" and wish.get("canvasUuid"):
            found = {"scenes": [{"sceneIndex": n, "sceneName": name} for n, name in enumerate(self.canvases[wish["canvasUuid"]][2])]}
        elif kind in ("GetSourceScreenshot", "OpenSourceProjector"):
            there = self.canvases[wish["canvasUuid"]][2] if wish.get("canvasUuid") else (*scenes, "Mic", "Camera")
            if wish.get("sourceName") not in there:
                status = missing
            elif kind == "GetSourceScreenshot":
                time.sleep(self.slow)
                found = {"imageData": "data:image/jpg;base64," + base64.b64encode(b"\xff\xd8 " + wish["sourceName"].encode()).decode()}
        elif kind == "OpenVideoMixProjector":
            pass
        elif kind == "GetSceneList":
            found = {"currentProgramSceneName": self.program, "scenes": [{"sceneIndex": n, "sceneName": name} for n, name in enumerate(scenes)]}
        elif kind == "GetInputList":
            found = {"inputs": [{"inputName": name} for name in ({"browser_source": self.pages, "wasapi_input_capture": self.muted}.get(wish.get("inputKind"), ("Mic", "Camera")))]}
        elif kind == "GetInputMute":
            if self.muted.get(wish.get("inputName")) is None:
                status = missing
            else:
                found = {"inputMuted": self.muted[wish["inputName"]]}
        elif kind == "GetInputSettings":
            found = {"inputSettings": {"url": self.pages[wish["inputName"]]} if self.pages[wish["inputName"]] else {}}
        elif kind == "PressInputPropertiesButton":
            self.calls.append((wish["inputName"], wish["propertyName"]))
        elif kind in ("GetSceneItemList", "GetGroupSceneItemList"):
            found = {"sceneItems": [{"sourceName": name, "sceneItemId": item[0], "isGroup": None} for (scene, name), item in self.items.items() if scene == wish["sceneName"]]
                     + [{"sourceName": name, "sceneItemId": 90, "isGroup": True} for name in self.groups.get(wish["sceneName"], ())]}
        elif kind == "SetCurrentProgramScene":
            if wish["sceneName"] in scenes:
                self.program = wish["sceneName"]
            else:
                status = missing
        elif kind == "GetSceneItemId":
            if (wish["sceneName"], wish["sourceName"]) in self.items:
                found = {"sceneItemId": self.items[(wish["sceneName"], wish["sourceName"])][0]}
            else:
                status = missing
        elif kind == "GetSceneItemEnabled":
            found = {"sceneItemEnabled": item[1]}
        elif kind == "SetSceneItemEnabled":
            item[1] = wish["sceneItemEnabled"]
            self.calls.append((wish["sceneName"], wish["sceneItemId"], wish["sceneItemEnabled"]))
        else:
            status = {"result": False, "code": 204}
        return {"requestType": kind, "requestId": asked["requestId"], "requestStatus": status, "responseData": found}
