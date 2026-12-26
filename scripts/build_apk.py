"""Build VacuumAdventure for Android: one APK for phones, tablets and TVs.

    python scripts/build_apk.py [--out dist/VacuumAdventure.apk] [--release]

There is no Gradle in it and nothing is downloaded: the app is a small shell in Java around the page (mobile/android/), and the tools of the
Android SDK are asked directly. It needs a JDK (17 or newer) and an SDK with a platform and its build tools: JAVA_HOME and ANDROID_HOME say
where they are, otherwise the usual places are looked at.

Without --release it is signed with a key for tries that this script makes for itself, and the page can be looked into with Chrome
(chrome://inspect). --release takes the key of the project: ANDROID_KEY names the file, ANDROID_KEY_PASS holds its password. An update is only
installed over the app if it was signed with the same key, so that one must never be lost, and it never belongs into this repository. What does
belong here is its fingerprint, mobile/android/signed-by.txt: a release that was signed with another key would leave every player behind."""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]
SHELL = ROOT / "mobile" / "android"
BESIDE = {"id": "in", "zh-CN": "zh-rCN", "zh-TW": "zh-rTW"}      # how Android calls the folders of these languages
WRITTEN_FOR = "android-34"                               # the platform the shell was written against; a newer one may call something in it old
SIGNED_BY = SHELL / "signed-by.txt"
PACKED = (".mp3", ".webp", ".png", ".woff2")              # small enough as they are


def tool_places() -> tuple[Path, Path, Path]:
    """The JDK, the build tools and android.jar."""
    java = next((path for path in (Path(os.environ.get("JAVA_HOME") or "/nowhere"), *sorted(Path("/Library/Java/JavaVirtualMachines").glob("*17*/Contents/Home"))) if (path / "bin" / "javac").exists() or (path / "bin" / "javac.exe").exists()), None)
    if not java:
        found = shutil.which("javac")
        java = Path(found).resolve().parent.parent if found else None
    sdk = next((path for path in (Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or "/nowhere"), Path.home() / "Library/Android/sdk", Path.home() / "Android/Sdk", Path("/opt/homebrew/share/android-commandlinetools")) if (path / "platforms").is_dir()), None)
    if not java or not sdk:
        raise SystemExit("This needs a JDK (JAVA_HOME) and the Android SDK (ANDROID_HOME).")
    newest = lambda folder: sorted((path for path in folder.iterdir() if path.is_dir()), key=lambda path: [int(part) for part in re.findall(r"\d+", path.name)])[-1]      # noqa: E731
    platform = sdk / "platforms" / WRITTEN_FOR
    return java, newest(sdk / "build-tools"), (platform if platform.is_dir() else newest(sdk / "platforms")) / "android.jar"


def run(*command, **more) -> None:
    done = subprocess.run([str(part) for part in command], capture_output=True, text=True, **more)
    if done.returncode:
        raise SystemExit(f"{Path(str(command[0])).name} failed:\n{done.stdout}{done.stderr}")


def fingerprint(package: Path, tools: Path, environment: dict) -> str:
    """The SHA-256 of the certificate a package is signed with."""
    done = subprocess.run([str(tools / "apksigner"), "verify", "--print-certs", str(package)], capture_output=True, text=True, env=environment, check=True)
    return re.search(r"certificate SHA-256 digest: ([0-9a-f]{64})", done.stdout)[1]


def numbers(version: str) -> int:
    """1.2.3 is 10203: the number Android compares, larger with every version."""
    major, minor, patch = (int(part) for part in version.split("."))
    return major * 10000 + minor * 100 + patch


def strings(folder: Path) -> None:
    """The two sentences that are said without the page, when a device has no web view at all."""
    from phone import FIRST
    from tiknova import i18n, program
    for language in i18n.available():
        code = language["code"]
        words = {name: program.own_words(code).get(FIRST[name]) or FIRST[name] for name in ("old", "update")}
        if code != "en" and words == {name: FIRST[name] for name in words}:
            continue
        place = folder / ("values" if code == "en" else "values-" + BESIDE.get(code, code))
        place.mkdir(parents=True, exist_ok=True)
        lines = "".join('    <string name="%s">%s</string>\n' % (name, escape(text).replace("'", "\\'").replace('"', '\\"')) for name, text in words.items())
        (place / "strings.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' + lines + "</resources>\n", encoding="utf-8")


def compile_shell(work: Path, version: str, java: Path, tools: Path, platform: Path) -> None:
    """classes.dex"""
    made = work / "made" / "com" / "vacuumadventure" / "game"
    made.mkdir(parents=True, exist_ok=True)
    (made / "BuildConfig.java").write_text(f'package com.vacuumadventure.game;\n\nfinal class BuildConfig {{\n    static final String VERSION = "{version}";\n}}\n', encoding="utf-8")
    classes = work / "classes"
    classes.mkdir()
    sources = [*sorted((SHELL / "src").rglob("*.java")), *sorted((work / "made").rglob("*.java"))]
    run(java / "bin" / "javac", "-encoding", "UTF-8", "-source", "8", "-target", "8", "-Xlint:all,-options,-serial", *(["-Werror"] if platform.parent.name == WRITTEN_FOR else []), "-bootclasspath", f"{platform}{os.pathsep}{tools / 'core-lambda-stubs.jar'}", "-d", classes, *sources)
    run(tools / "d8", "--release", "--min-api", "26", "--lib", platform, "--output", work, *sorted(classes.rglob("*.class")), env={**os.environ, "JAVA_HOME": str(java)})


def shell(work: Path, version: str, places: tuple[Path, Path, Path], release: bool = False) -> None:
    """The app without its pages: bare.apk (the manifest, the pictures, the two sentences) and classes.dex."""
    java, tools, platform = places
    shutil.copytree(SHELL / "res", work / "res")
    strings(work / "res")
    run(tools / "aapt2", "compile", "--dir", work / "res", "-o", work / "res.zip")
    run(tools / "aapt2", "link", "-I", platform, "--manifest", SHELL / "AndroidManifest.xml", "--java", work / "made", "--version-name", version, "--version-code", numbers(version), "--auto-add-overlay", *([] if release else ["--debug-mode"]), "-o", work / "bare.apk", work / "res.zip")
    compile_shell(work, version, java, tools, platform)


def build(out: Path, release: bool) -> None:
    import phone
    from tiknova import program
    version, (java, tools, platform) = program.VACUUMADVENTURE.version, tool_places()
    key = Path(os.environ.get("ANDROID_KEY") or "") if release else ROOT / "build" / "android-tries.keystore"
    if release and not key.is_file():
        raise SystemExit("--release needs the project's key: ANDROID_KEY (its file) and ANDROID_KEY_PASS (its password).")
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        shell(work, version, (java, tools, platform), release)
        phone.write(work / "assets" / "www")                 # after the shell: what is wrong with that one shows within seconds
        with zipfile.ZipFile(work / "bare.apk", "a", zipfile.ZIP_DEFLATED, compresslevel=9) as pack:
            pack.write(work / "classes.dex", "classes.dex")
            for file in sorted((work / "assets").rglob("*")):
                if file.is_file():
                    pack.write(file, file.relative_to(work).as_posix(), zipfile.ZIP_STORED if file.suffix in PACKED else zipfile.ZIP_DEFLATED)
        run(tools / "zipalign", "-f", "4", work / "bare.apk", work / "even.apk")
        if not release and not key.exists():
            key.parent.mkdir(exist_ok=True)
            run(java / "bin" / "keytool", "-genkeypair", "-keystore", key, "-storepass", "android", "-keypass", "android", "-alias", "tries", "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000", "-dname", "CN=VacuumAdventure tries")
        out.parent.mkdir(parents=True, exist_ok=True)
        environment = {**os.environ, "JAVA_HOME": str(java), "ANDROID_KEY_PASS": os.environ.get("ANDROID_KEY_PASS", "") if release else "android"}
        run(tools / "apksigner", "sign", "--ks", key, "--ks-pass", "env:ANDROID_KEY_PASS", "--out", out, work / "even.apk", env=environment)
        mine = fingerprint(out, tools, environment)
        if release and (not SIGNED_BY.is_file() or SIGNED_BY.read_text(encoding="utf-8").split() != [mine]):
            out.unlink()
            raise SystemExit(f"This key has the fingerprint {mine}, and {SIGNED_BY.relative_to(ROOT)} does not name it. For the very first release, write it there; "
                             "afterwards it never changes: no phone would take the update.")
        (out.parent / (out.name + ".idsig")).unlink(missing_ok=True)
    print(f"{out}: version {version}, {out.stat().st_size / 1e6:.1f} MB, " + ("signed with the project's key" if release else "for tries"))


if __name__ == "__main__":
    asked = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    asked.add_argument("--out", type=Path, default=ROOT / "dist" / "VacuumAdventure.apk")
    asked.add_argument("--release", action="store_true")
    wanted = asked.parse_args()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as aside:      # as in scripts/phone.py: never the player's folder
        os.environ["VACUUMADVENTURE_DATA_DIR"] = os.environ["TIKNOVA_DATA_DIR"] = aside
        build(wanted.out.resolve(), wanted.release)
