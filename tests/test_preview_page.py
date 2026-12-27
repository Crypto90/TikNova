"""The card "Preview" of the Live page as a streamer uses it: the real page and scripts in Node. The part of the server is in test_preview.py."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from flask import render_template

from tiknova.core import OVERLAY_HOST, VERSION, app

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_card_the_switch_and_f9_as_a_streamer_uses_them(tmp_path):
    """Every state with its words, where the picture may lie and when not, pictures of OBS, scenes, F9, a browser tab, a Mac, another language (tests/preview_check.mjs)."""
    with app.test_request_context("/"):
        (tmp_path / "dashboard.html").write_text(render_template("dashboard.html", version=VERSION, links="", links_host=OVERLAY_HOST), encoding="utf-8")
    result = subprocess.run(["node", str(ROOT / "tests" / "preview_check.mjs"), str(tmp_path / "dashboard.html")], capture_output=True, text=True, encoding="utf-8", timeout=300)
    assert result.returncode == 0, "\n".join(line for line in result.stdout.splitlines() if not line.startswith("ok")) + result.stderr[-2000:]


def test_a_closed_card_costs_the_live_page_no_room():
    """Everything the card changes about the columns stands behind a class that only the open card sets."""
    style = re.sub(r"/\*.*?\*/", "", (ROOT / "static" / "css" / "input.css").read_text(encoding="utf-8"), flags=re.DOTALL)
    added = [rule for rule in re.findall(r"([^{}]+)\{", style[style.index(".tn-key {"):]) if "data-form" in rule or "grid-area" in rule or ".flat" in rule or ".low" in rule]
    assert added and all(".see" in rule for rule in added), added
    page = (ROOT / "templates" / "dashboard" / "live.html").read_text(encoding="utf-8")
    assert 'class="tn-card pv hidden" id="pv-main"' in page and 'class="tn-card pv hidden" id="pv-wide"' in page


def test_the_page_never_names_the_window_of_another_program():
    """What stands in the title bar of a foreign window may be a name or a message: the page has no business with it, and nothing is stored in the browser."""
    code = (ROOT / "static" / "js" / "dashboard" / "preview.js").read_text(encoding="utf-8")
    assert "localStorage" not in code and "tiktok.com" not in code and "innerHTML" not in code
