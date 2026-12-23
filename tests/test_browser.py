"""Every tab of the dashboard and every overlay in a real browser: tests/browser_check.js opens them, sends every kind of event
and every gift effect, and any error a page reports is a failure. The other tests only read the pages; a mistake that shows when a
script runs (Station Shine once froze for good five seconds after a gift) gets past them.

Runs on GitHub with every push. Here: npm ci && npm install --no-save playwright && npx playwright install chromium, then
TIKNOVA_BROWSER_TESTS=required python -m pytest tests/test_browser.py (takes about two minutes)."""
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.skipif(os.environ.get("TIKNOVA_BROWSER_TESTS") != "required", reason="opens a browser; set TIKNOVA_BROWSER_TESTS=required")


@pytest.fixture(scope="module")
def running(tmp_path_factory):
    """The app itself with an empty data folder and without a way out of this computer. It reads no stream."""
    folder = tmp_path_factory.mktemp("browser")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    environment = dict(os.environ, TIKNOVA_UPDATE_FEED="http://127.0.0.1:9/none", TIKNOVA_LANGUAGE="en", NO_PROXY="127.0.0.1,localhost",
                       **dict.fromkeys(("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"), "http://127.0.0.1:9"))
    # On a signal the app writes down what every thread is doing: when a page hangs, that says where.
    begin = ("import faulthandler, runpy, signal, sys; sys.argv = sys.argv[1:]; "
             "faulthandler.register(signal.SIGUSR1, all_threads=True) if hasattr(signal, 'SIGUSR1') else None; runpy.run_path(sys.argv[0], run_name='__main__')")
    threads = open(folder / "threads.txt", "w+", encoding="utf-8")
    process = subprocess.Popen([sys.executable, "-c", begin, str(ROOT / "app.py"), "--no-window", "--port", str(port), "--data-dir", str(folder)], cwd=ROOT, env=environment,
                               stdout=subprocess.DEVNULL, stderr=threads)
    os.environ["TIKNOVA_APP_PID"] = str(process.pid)
    address = f"http://127.0.0.1:{port}"
    try:
        for _ in range(120):
            try:
                urllib.request.urlopen(address + "/api/app", timeout=2).read()
                break
            except OSError:
                time.sleep(0.25)
        yield address, folder / "tiknova.log", folder / "threads.txt"
    finally:
        os.environ.pop("TIKNOVA_APP_PID", None)
        process.terminate()
        process.wait(20)
        threads.close()


@pytest.mark.parametrize("part", ["dashboard", "overlays", "games", "lamp", "shine", "home"])
def test_no_page_reports_an_error(running, part):
    address, log, threads = running
    before = log.stat().st_size
    result = subprocess.run(["node", str(ROOT / "tests" / "browser_check.js"), address, part], capture_output=True, encoding="utf-8", timeout=400, check=False)
    if "did not load" in result.stderr:
        doing = re.split(r"\n(?=(?:Current thread|Thread) 0x)", threads.read_text(encoding="utf-8"))
        print(result.stderr, "\nThe app's threads that answer a page:\n", "\n".join(one for one in doing if "process_request_thread" in one)[:20000])
    assert result.returncode == 0, result.stdout[-6000:] + result.stderr[-2000:]
    with open(log, encoding="utf-8") as handle:
        handle.seek(before)
        said = handle.read()
    assert not re.findall(r"^.*\[(?:ERROR|CRITICAL)\].*$", said, re.M), said[-4000:]
