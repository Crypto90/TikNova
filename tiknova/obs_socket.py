"""A small client for obs-websocket 5, the remote control that is built into OBS Studio 28 and later.

    client = ObsSocket("localhost", 4455, "password")
    client.request("SetCurrentProgramScene", {"sceneName": "Gameplay"})
    client.close()

TikNova only ever asks and waits for the answer, so there is no thread: a request is sent, and what OBS sends is
read until the answer is there. Written for TikNova after OBS's public description of the protocol
(https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md).
"""
import base64
import hashlib
import json
import socket
import time

from wsproto import ConnectionType, WSConnection
from wsproto.events import AcceptConnection, CloseConnection, Ping, RejectConnection, Request, TextMessage
from wsproto.utilities import ProtocolError

HELLO, IDENTIFY, IDENTIFIED, REQUEST, RESPONSE = 0, 1, 2, 6, 7      # what a message is ("op")
RPC_VERSION = 1
WRONG_PASSWORD = 4009                                               # why OBS closed the connection


class ObsRefused(RuntimeError):
    """OBS answered, and the answer is no: an unknown scene, a source that is not there. The connection is fine."""

    def __init__(self, kind: str, code: int, comment: str = ""):
        super().__init__(comment or f"{kind}: {code}")
        self.code = code


class ObsPasswordError(ConnectionError):
    """The password is wrong, or OBS wants one and none is set."""


def answer_to(password: str, salt: str, challenge: str) -> str:
    """The proof that one knows the password, without sending it."""
    def digest(text: str) -> str:
        return base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode("ascii")
    return digest(digest(password + salt) + challenge)


class ObsSocket:
    def __init__(self, host: str, port: int, password: str = "", timeout: float = 3):
        self._timeout = timeout
        self._asked = 0
        self._text = ""                                             # a message that has only arrived in part
        self._events = iter(())
        self._socket = socket.create_connection((host, port), timeout=timeout)
        self._ws = WSConnection(ConnectionType.CLIENT)
        try:
            self._start(f"[{host}]:{port}" if ":" in host else f"{host}:{port}", password)
        except BaseException:
            self._socket.close()
            raise

    def _start(self, address: str, password: str) -> None:
        until = time.monotonic() + self._timeout
        self._socket.sendall(self._ws.send(Request(host=address, target="/")))
        while True:
            event = self._next(until)
            if isinstance(event, AcceptConnection):
                break
            if isinstance(event, RejectConnection):
                raise ConnectionError(event.status_code)            # something else lives at this address
        hello = self._message(HELLO, until)
        proof = {"rpcVersion": RPC_VERSION, "eventSubscriptions": 0}        # 0: only answers, no news about what happens in OBS
        wanted = hello.get("authentication")
        if wanted:
            if not password:
                raise ObsPasswordError
            proof["authentication"] = answer_to(password, wanted["salt"], wanted["challenge"])
        self._send(IDENTIFY, proof)
        self._message(IDENTIFIED, until)

    def _send(self, op: int, data: dict) -> None:
        self._socket.settimeout(self._timeout)
        self._socket.sendall(self._ws.send(TextMessage(data=json.dumps({"op": op, "d": data}))))

    def _next(self, until: float):
        """The next thing that OBS sends; it waits for it, but not longer than ``until``."""
        while True:
            for event in self._events:
                return event
            left = until - time.monotonic()
            if left <= 0:
                raise TimeoutError
            self._socket.settimeout(left)
            data = self._socket.recv(65536)
            if not data:
                raise ConnectionResetError
            self._ws.receive_data(data)
            self._events = self._ws.events()

    def _message(self, op: int, until: float) -> dict:
        """What the next message of this kind says; others are passed over."""
        while True:
            event = self._next(until)
            if isinstance(event, Ping):
                self._socket.sendall(self._ws.send(event.response()))
            elif isinstance(event, CloseConnection):
                if event.code == WRONG_PASSWORD:
                    raise ObsPasswordError
                raise ConnectionResetError(event.code, event.reason)
            elif isinstance(event, TextMessage):
                self._text += event.data
                if event.message_finished:
                    message, self._text = json.loads(self._text), ""
                    if message.get("op") == op:
                        return message.get("d") or {}

    def request(self, kind: str, data: dict | None = None) -> dict:
        """Ask OBS for something and return its answer. ObsRefused: OBS said no; any other error: the connection is broken."""
        self._asked += 1
        number, until = str(self._asked), time.monotonic() + self._timeout
        self._send(REQUEST, {"requestType": kind, "requestId": number, "requestData": data or {}})
        while True:
            answer = self._message(RESPONSE, until)
            if answer.get("requestId") == number:
                break
        status = answer.get("requestStatus") or {}
        if not status.get("result"):
            raise ObsRefused(kind, int(status.get("code") or 0), str(status.get("comment") or ""))
        return answer.get("responseData") or {}

    def close(self) -> None:
        try:
            self._socket.settimeout(0.5)
            self._socket.sendall(self._ws.send(CloseConnection(code=1000)))
        except (OSError, ProtocolError):
            pass                                                    # it was closed already
        self._socket.close()
