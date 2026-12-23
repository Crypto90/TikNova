"""TikTok stream key generator: starts a stream through the Streamlabs API and
returns the RTMP address and key for OBS."""
import os
import json
import threading
import glob
import re
import platform
import socket
import time
import webbrowser
from urllib.parse import urlparse, parse_qs
from http.server import BaseHTTPRequestHandler, HTTPServer
import requests
import hashlib
import base64

class TokenRetriever:
    STREAMLABS_API_URL = "https://streamlabs.com/api/v5/slobs/auth/data"

    def __init__(self):
        self.code_verifier = self._generate_code_verifier()
        self.code_challenge = self._generate_code_challenge(self.code_verifier)
        self._auth_code = None
        self._server_event = threading.Event()

    @staticmethod
    def _generate_code_verifier() -> str:
        return os.urandom(64).hex()

    @staticmethod
    def _generate_code_challenge(verifier: str) -> str:
        digest = hashlib.sha256(verifier.encode()).digest()
        return base64.urlsafe_b64encode(digest).decode().rstrip("=")

    @staticmethod
    def _find_free_port() -> int:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]

    def _make_handler(self):
        retriever = self

        class _CallbackHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                parsed = urlparse(self.path)
                params = parse_qs(parsed.query)

                if params.get("success", [""])[0] == "true" and "code" in params:
                    retriever._auth_code = params["code"][0]
                    body = b"<h2>Authentication successful! You can close this tab.</h2>"
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                else:
                    body = b"<h2>Authentication failed. Please try again.</h2>"
                    self.send_response(400)
                    self.send_header("Content-Type", "text/html")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

                retriever._server_event.set()

            def log_message(self, *_):
                pass

        return _CallbackHandler

    def _start_callback_server(self, port: int) -> HTTPServer:
        server = HTTPServer(("127.0.0.1", port), self._make_handler())
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        return server

    def retrieve_token(self, timeout: int = 300) -> str:
        port = self._find_free_port()

        auth_url = (
            f"https://streamlabs.com/slobs/login?"
            f"skip_splash=true&external=electron&tiktok&force_verify"
            f"&origin=slobs&port={port}"
            f"&code_challenge={self.code_challenge}&code_flow=true"
        )

        server = self._start_callback_server(port)

        print(f"Opening browser for Streamlabs login (callback on port {port})...")
        webbrowser.open(auth_url)

        completed = self._server_event.wait(timeout=timeout)
        threading.Thread(target=server.shutdown, daemon=True).start()

        if not completed:
            return None

        if not self._auth_code:
            return None

        return self._exchange_code_for_token(self._auth_code)

    def _exchange_code_for_token(self, code: str) -> str:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "StreamlabsDesktop/1.20.4 Chrome/122.0.6261.156 "
                "Electron/29.3.1 Safari/537.36"
            ),
            "Accept": "*/*",
            "Accept-Language": "en-US",
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-Mode": "cors",
            "Sec-Fetch-Dest": "empty",
        }
        params = {
            "code_verifier": self.code_verifier,
            "code": code,
        }

        try:
            response = requests.get(
                self.STREAMLABS_API_URL,
                params=params,
                headers=headers,
                timeout=30,
            )
        except requests.RequestException as e:
            return None

        if response.status_code != 200:
            return None

        try:
            data = response.json()
        except json.JSONDecodeError:
            return None

        if not data.get("success"):
            return None

        token = data["data"].get("oauth_token")
        return token


def _reason(answer, fallback: str) -> str:
    """What Streamlabs says is wrong, in its own words, out of the different shapes it says it in."""
    if isinstance(answer, dict):
        inner = answer.get("data") if isinstance(answer.get("data"), dict) else {}
        for text in (answer.get("message"), inner.get("message"), answer.get("error")):
            if isinstance(text, str) and text.strip():
                return text.strip()[:300]
    return fallback


NOT_REACHED = "Streamlabs could not be reached. Check the internet connection."


class StreamManager:
    def __init__(self):
        self.running = False
        self.rtmp_url = ""
        self.stream_key = ""
        self.stream_id = None
        self.token = None
        self.since = 0.0          # when the stream was started

    def running_stream(self) -> dict:
        """What is needed to go on with the running stream after a restart, or {}."""
        return {"id": self.stream_id, "url": self.rtmp_url, "key": self.stream_key, "token": self.token, "since": self.since} if self.stream_id else {}

    def go_on_with(self, stream: dict) -> None:
        """Take over a stream that an earlier run of the app started."""
        self.stream_id, self.rtmp_url, self.stream_key, self.token = stream["id"], stream.get("url") or "", stream.get("key") or "", stream.get("token")
        self.since, self.running = stream["since"], True

    def forget(self) -> None:
        self.running, self.stream_id, self.rtmp_url, self.stream_key = False, None, "", ""

    def get_local_token(self):
        if platform.system() == 'Windows':
            path_pattern = os.path.expandvars(
                r'%appdata%\slobs-client\Local Storage\leveldb\*.log'
            )
        elif platform.system() == 'Darwin':
            path_pattern = os.path.expanduser(
                '~/Library/Application Support/slobs-client/Local Storage/leveldb/*.log'
            )
        else:
            return None

        files = sorted(glob.glob(path_pattern), key=os.path.getmtime, reverse=True)
        token_pattern = re.compile(r'"apiToken":"([a-f0-9]+)"', re.IGNORECASE)

        for file in files:
            try:
                with open(file, 'rb') as f:
                    content = f.read().decode('utf-8', errors='ignore')
                content = re.sub(r'[\x00]', '', content)
                matches = token_pattern.findall(content)
                if matches:
                    return matches[-1]
            except Exception as e:
                pass

        return None

    def get_web_token(self):
        retriever = TokenRetriever()
        return retriever.retrieve_token()

    def get_account_info(self, token):
        self.token = token
        headers = {
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) StreamlabsDesktop/1.17.0 Chrome/122.0.6261.156 Electron/29.3.1 Safari/537.36",
            "authorization": f"Bearer {token}"
        }
        url = "https://streamlabs.com/api/v5/slobs/tiktok/info"
        try:
            response = requests.get(url, headers=headers, timeout=20).json()
            return response
        except Exception as e:
            return {"error": str(e)}

    def search_categories(self, token, query):
        if not query:
            return []
        query = query[:25]
        headers = {
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) StreamlabsDesktop/1.17.0 Chrome/122.0.6261.156 Electron/29.3.1 Safari/537.36",
            "authorization": f"Bearer {token}"
        }
        url = "https://streamlabs.com/api/v5/slobs/tiktok/info"
        try:
            info = requests.get(url, params={"category": query}, headers=headers, timeout=20).json()
            cats = info.get("categories", [])
            cats.append({"full_name": "Other", "game_mask_id": ""})
            return cats
        except Exception as e:
            return []

    def generate(self, token, title, category, mature_content):
        self.token = token
        headers = {
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) StreamlabsDesktop/1.17.0 Chrome/122.0.6261.156 Electron/29.3.1 Safari/537.36",
            "authorization": f"Bearer {token}"
        }
        url = "https://streamlabs.com/api/v5/slobs/tiktok/stream/start"
        files=(
            ('title', (None, title)),
            ('device_platform', (None, 'win32')),
            ('category', (None, category)),
            ('audience_type', (None, mature_content)),
        )
        try:
            response = requests.post(url, headers=headers, files=files, timeout=30).json()
            if "id" in response:
                self.stream_id = response["id"]
                self.rtmp_url = response.get("rtmp", "")
                self.stream_key = response.get("key", "")
                self.since, self.running = time.time(), True
                return {"success": True, "url": self.rtmp_url, "key": self.stream_key, "share_url": ""}
            else:
                return {"success": False, "error": _reason(response, "Streamlabs gave no reason.")}
        except Exception:
            return {"success": False, "error": NOT_REACHED}

    def stop(self, token=None):
        """End the stream. It is only forgotten once it is really over, else nobody could end it any more. ``token``: another
        login than the one it was started with."""
        token = token or self.token
        if not self.stream_id or not token:
            return {"success": False, "error": "There is no running stream to end."}

        headers = {
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) StreamlabsDesktop/1.17.0 Chrome/122.0.6261.156 Electron/29.3.1 Safari/537.36",
            "authorization": f"Bearer {token}"
        }
        url = f"https://streamlabs.com/api/v5/slobs/tiktok/stream/{self.stream_id}/end"
        try:
            answer = requests.post(url, headers=headers, timeout=20)
            try:
                response = answer.json()
            except ValueError:
                response = {}
        except Exception:
            return {"success": False, "error": NOT_REACHED}
        reason = _reason(response, f"Streamlabs answered with status {answer.status_code}.")
        over = isinstance(response, dict) and bool(response.get("success"))
        gone = token == self.token and (answer.status_code == 404 or re.search(r"not found|n.t exist|already ended|no (?:active|live) stream", reason, re.I))      # another account knows nothing of it
        if over or gone:
            self.forget()
            return {"success": True}
        return {"success": False, "error": reason}

stream_mgr = StreamManager()
