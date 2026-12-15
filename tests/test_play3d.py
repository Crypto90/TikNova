"""The 3D games' tool box (static/js/play3d.js) is plain JavaScript, so its checks are too: tests/play3d_check.mjs drives
a pod into furniture, sweeps and throws dust, and measures what happens. Node runs them where it and the packages are there."""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.skipif(not shutil.which("node") or not (ROOT / "node_modules" / "three").is_dir(), reason="needs Node and npm install")
def test_nothing_is_driven_through_and_no_dust_is_lost():
    result = subprocess.run(["node", str(ROOT / "tests" / "play3d_check.mjs")], capture_output=True, text=True, timeout=600)
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-2000:]
