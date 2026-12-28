"""What lies in a Linux build beside our own files (scripts/linux_parts.py): only what the window needs, and nothing that is under the GPL."""
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import linux_parts  # noqa: E402

QT = "_internal/PySide6/Qt"
# All of this was in TikNova 2.5.2 for Linux, the first five in VacuumAdventure 1.0.3 as well.
UNDER_THE_GPL = ("_internal/libreadline.so.8", "_internal/python3.12/lib-dynload/readline.cpython-312-x86_64-linux-gnu.so", f"{QT}/lib/libQt6VirtualKeyboard.so.6",
                 f"{QT}/plugins/platforminputcontexts/libqtvirtualkeyboardplugin.so", "_internal/PySide6/QtDataVisualization.abi3.so", f"{QT}/lib/libQt6Quick3DUtils.so.6",
                 f"{QT}/lib/libQt6Charts.so.6", f"{QT}/lib/libQt6Graphs.so.6", f"{QT}/lib/libQt6QuickTimelineBlendTrees.so.6", f"{QT}/lib/libQt6WaylandCompositor.so.6",
                 f"{QT}/qml/QtQuick3D/libqquick3dplugin.so", f"{QT}/qml/QtQuick/VirtualKeyboard/Components/libqtvkbcomponentsplugin.so", f"{QT}/qml/QtGraphs/libgraphsplugin.so", f"{QT}/qml/QtWayland/Compositor/libqwaylandcompositorplugin.so", f"{QT}/plugins/qmltooling/libqmldbg_quick3dprofiler.so")
# And this is what the window needs, or what is ours.
MAY_STAY = ("TikNova", "_internal/libpython3.12.so.1.0", "_internal/libSDL3.so.0", "_internal/libtinfo.so.6", f"{QT}/lib/libQt6Core.so.6", f"{QT}/lib/libQt6Quick.so.6", f"{QT}/lib/libQt6QuickWidgets.so.6",
            f"{QT}/lib/libQt6WaylandClient.so.6", f"{QT}/lib/libQt6WebEngineCore.so.6", f"{QT}/lib/libQt6SerialPort.so.6", f"{QT}/plugins/generic/libqevdevkeyboardplugin.so", f"{QT}/plugins/platforminputcontexts/libibusplatforminputcontextplugin.so",
            "_internal/PySide6/QtWebEngineCore.abi3.so", "_internal/static/js/dashboard/charts.js", "_internal/templates/dashboard/charts.html")


def lay(folder: Path, names, words: bytes = b"\x7fELF") -> None:
    for name in names:
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(words)


def test_what_is_under_the_gpl_is_found_and_nothing_else(tmp_path):
    lay(tmp_path, UNDER_THE_GPL + MAY_STAY)
    assert linux_parts.not_ours_to_give(tmp_path) == sorted(str(Path(name)) for name in UNDER_THE_GPL)


@pytest.mark.skipif(sys.platform == "win32", reason="a Linux build, with links in it")
def test_a_build_is_made_smaller_and_stops_at_what_is_left_of_the_gpl(tmp_path, monkeypatch):
    lay(tmp_path, UNDER_THE_GPL + MAY_STAY)
    lay(tmp_path, ("_internal/libstdc++.so.6", "_internal/libgcc_s.so.1"))
    (tmp_path / "_internal/libQt6Charts.so.6").symlink_to(tmp_path / QT / "lib/libQt6Charts.so.6")
    asks = {"QtWebEngineCore.abi3.so": ["libQt6WebEngineCore.so.6", "libstdc++.so.6"], "libQt6WebEngineCore.so.6": ["libQt6Quick.so.6", "libQt6Core.so.6"], "libqtvirtualkeyboardplugin.so": ["libQt6VirtualKeyboard.so.6"],
            "libqquick3dplugin.so": ["libQt6Quick3DUtils.so.6"], "readline.cpython-312-x86_64-linux-gnu.so": ["libreadline.so.8"]}
    monkeypatch.setattr(linux_parts, "asks_for", lambda path: asks.get(path.name, []))
    with pytest.raises(SystemExit, match="under the GPL") as stopped:
        linux_parts.main(tmp_path)
    left = str(stopped.value).split(": ")[1].split(", ")
    assert left == sorted(UNDER_THE_GPL[i] for i in (0, 1, 4)), "these three PyInstaller has to leave out itself"
    assert {path.name for path in (tmp_path / QT / "lib").iterdir()} == {"libQt6WebEngineCore.so.6", "libQt6Quick.so.6", "libQt6Core.so.6"} and not (tmp_path / QT / "qml").exists()
    assert not (tmp_path / "_internal/libstdc++.so.6").exists() and not (tmp_path / "_internal/libgcc_s.so.1").exists(), "with those of the build the graphics driver of a newer Linux cannot be loaded"
    assert not (tmp_path / "_internal/libQt6Charts.so.6").is_symlink() and (tmp_path / QT / "plugins/platforminputcontexts/libibusplatforminputcontextplugin.so").exists()
    for name in left:
        (tmp_path / name).unlink()
    linux_parts.main(tmp_path)


def test_a_build_without_a_qt_of_its_own_is_only_looked_at(tmp_path, monkeypatch):
    """On an ARM Linux requirements.in leaves PySide6 out, and the window is made with what the system has."""
    monkeypatch.setattr(linux_parts, "asks_for", lambda _path: [])
    lay(tmp_path, ("TikNova", "_internal/libstdc++.so.6"))
    linux_parts.main(tmp_path)
    assert [path.name for path in (tmp_path / "_internal").iterdir()] == []
    lay(tmp_path, ("_internal/libreadline-1a2b3c4d.so.8.2",))
    with pytest.raises(SystemExit, match="under the GPL"):
        linux_parts.main(tmp_path)


def test_every_way_to_build_leaves_it_out_and_looks_at_the_result():
    said = subprocess.run([sys.executable, str(ROOT / "scripts" / "linux_parts.py"), "--leave-out"], capture_output=True, text=True, check=True, timeout=30).stdout.split()
    assert said[::2] == ["--exclude-module"] * len(linux_parts.excluded()) and {"readline", "PySide6.QtDataVisualization"} <= set(said[1::2])
    for way in (ROOT / "build.sh", ROOT / ".github" / "workflows" / "build.yml"):
        text = way.read_text(encoding="utf-8")
        assert text.index("linux_parts.py --leave-out) \\") < text.index("linux_parts.py dist/TikNova; fi"), way.name


@pytest.mark.skipif(not shutil.which("objdump") or sys.platform != "linux", reason="reads a program of Linux")
def test_the_libraries_a_program_needs_are_read():
    assert any(name.startswith("libc.so") for name in linux_parts.asks_for(Path(shutil.which("objdump")).resolve()))
