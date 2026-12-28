"""tiknova/livepage_mac.py without a Mac: the frameworks are stand-ins that take every call and remember it. What only WebKit can show (is the page
awake, is it silent, who sees the window) is tried by tests/real_livepage.py on a real one."""
import ast
import base64
import importlib.util
import json
import re
import sys
import threading
import types
from pathlib import Path
from unittest.mock import MagicMock

import pytest

FILE = Path(__file__).resolve().parent.parent / "tiknova" / "livepage_mac.py"
HOME = "https://www.tiktok.com"
ADDRESS = HOME + "/@somebody/live"


class Object:
    @classmethod
    def alloc(cls):
        return cls()

    def init(self):
        return self


class Ended(BaseException):
    """In the place of the end of the program. Nothing in there may catch it."""


@pytest.fixture
def mac(monkeypatch):
    for name in ("AppKit", "Foundation", "WebKit"):
        monkeypatch.setitem(sys.modules, name, MagicMock(name=name))
    sys.modules["AppKit"].NSObject = Object
    sys.modules["AppKit"].NSMakeRect = lambda *frame: frame
    sys.modules["Foundation"].NSURLErrorCancelled = -999
    sys.modules["Foundation"].NSURL.URLWithString_ = lambda text: text
    sys.modules["Foundation"].NSURLRequest.requestWithURL_ = lambda address: address
    sys.modules["Foundation"].NSBundle.bundleForClass_.return_value.objectForInfoDictionaryKey_.return_value = "1.2.3"
    for number, name in enumerate(("WKNavigationActionPolicyCancel", "WKNavigationActionPolicyAllow", "WKPermissionDecisionDeny")):
        setattr(sys.modules["WebKit"], name, number)
    sys.modules["WebKit"].WKNavigationResponsePolicyCancel, sys.modules["WebKit"].WKNavigationResponsePolicyAllow = 0, 1
    tools = types.ModuleType("PyObjCTools")
    tools.AppHelper = types.SimpleNamespace(callAfter=lambda run, *args: run(*args))
    monkeypatch.setitem(sys.modules, "PyObjCTools", tools)
    spec = importlib.util.spec_from_file_location("livepage_mac_with_stand_ins", FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    def end(code):
        raise Ended(code)
    monkeypatch.setattr(module, "os", types.SimpleNamespace(_exit=end, getpid=lambda: 7, kill=lambda _number, _signal: None, path=types.SimpleNamespace(expanduser=lambda _text: "/Users/somebody")))
    return module


class Out(list):
    """What the program has said, line by line."""

    def write(self, data: bytes) -> None:
        assert data.endswith(b"\n") and data.count(b"\n") == 1
        self.append(data[:-1].decode("ascii"))

    def flush(self) -> None:
        pass


@pytest.fixture
def reader(mac):
    made = mac.Reader(HOME, Out())
    mac._build(made)
    made.said = made._out
    return made


def loaded(reader) -> list[str]:
    return [call.args[0] for call in reader.web.loadRequest_.call_args_list]


def script(text="(function () {})();") -> str:
    return "script " + base64.b64encode(text.encode()).decode()


def ready(reader):
    reader.obey(script())
    reader.blocks("the list", None)
    return reader


def message(body, main=True, place=("https", "www.tiktok.com", 0)):
    said = MagicMock()
    said.body.return_value = body
    said.frameInfo.return_value.isMainFrame.return_value = main
    speaker = said.frameInfo.return_value.securityOrigin.return_value
    speaker.protocol.return_value, speaker.host.return_value, speaker.port.return_value = place
    return said


def action(place=("https", "www.tiktok.com", None), main=True, frame=True, download=False):
    asked = MagicMock()
    address = asked.request.return_value.URL.return_value
    address.scheme.return_value, address.host.return_value, address.port.return_value = place
    asked.shouldPerformDownload.return_value = download
    if frame:
        asked.targetFrame.return_value.isMainFrame.return_value = main
    else:
        asked.targetFrame.return_value = None
    return asked


def answer(status=200, main=True, shows=True):
    came = MagicMock()
    came.canShowMIMEType.return_value, came.isForMainFrame.return_value = shows, main
    came.response.return_value.statusCode.return_value = status
    return came


def problem(code):
    return types.SimpleNamespace(code=lambda: code)


def test_it_imports_nothing_of_the_app():
    """It is started for every LIVE, and what it does must not depend on the database or on a setting."""
    for node in ast.walk(ast.parse(FILE.read_text(encoding="utf-8"))):
        if isinstance(node, ast.ImportFrom):
            assert not node.level and node.module.split(".")[0] != "tiknova"
        if isinstance(node, ast.Import):
            assert not [name for name in node.names if name.name.split(".")[0] == "tiknova"]


@pytest.mark.parametrize("script_first", [True, False])
def test_no_page_is_asked_for_before_the_script_and_the_list_of_what_is_blocked_are_there(reader, script_first):
    first, second = (lambda: reader.obey(script()), lambda: reader.blocks("the list", None))[::1 if script_first else -1]
    reader.obey("go " + ADDRESS)
    first()
    assert not loaded(reader) and not reader.said
    second()
    assert reader.said == ["ready WebKit 1.2.3"] and loaded(reader) == [ADDRESS]
    reader.obey("go " + ADDRESS)                     # after a drop: the same program, the same page once more
    assert loaded(reader) == [ADDRESS, ADDRESS] and len(reader.said) == 1


def test_a_list_that_is_refused_ends_it_because_the_page_could_be_heard(reader):
    reader.obey(script())
    reader.obey("go " + ADDRESS)
    with pytest.raises(Ended):
        reader.blocks(None, "no room in\n/Users/somebody/Library")
    assert len(reader.said) == 1 and reader.said[0].startswith("failed ") and reader.said[0].endswith("no room in ~/Library") and not loaded(reader)


def test_the_script_runs_in_the_page_alone_and_the_mute_in_every_frame(mac, reader):
    made = mac.WebKit.WKUserScript.alloc.return_value.initWithSource_injectionTime_forMainFrameOnly_
    ready(reader)
    assert [(call.args[0], call.args[2]) for call in made.call_args_list] == [(mac.MUTE, False), ("(function () {})();", True)]
    assert {call.args[1] for call in made.call_args_list} == {mac.WebKit.WKUserScriptInjectionTimeAtDocumentStart}


@pytest.mark.parametrize("address", ["", "http://www.tiktok.com/@a/live", "https://www.tiktok.com.evil.test/@a/live", "https://www.tiktok.com:8443/@a/live", "https://m.tiktok.com/@a/live", "file:///etc/hosts", "about:blank"])
def test_it_goes_nowhere_else(reader, address):
    ready(reader).obey("go " + address)
    assert not loaded(reader) and reader.said[1:] == ([] if not address else ["page failed address"])


def test_it_answers_at_once_also_before_anything_is_there(reader):
    reader.obey("ping 5")
    assert reader.said == ["pong 5"]


def test_a_script_that_cannot_be_read_does_not_end_it(reader):
    reader.obey("script é")
    reader.obey("ping 1")
    assert len(reader.said) == 2 and reader.said[0].startswith("fault obey") and reader.said[1] == "pong 1"


def test_only_the_page_itself_is_heard_and_a_line_holds_no_second_one(reader):
    for body in ("data 1 AAAA", "here 0 0 0 0 0"):
        reader.hear(message(body))
    for body in ("a\nfailed crashed", "caf\u00e9", "", "a\x00b", "a\x7f", "x" * 1_500_001, 5, None, {"a": 1}):
        reader.hear(message(body))
    reader.hear(message("data 1 AAAA", main=False))
    for place in (("http", "www.tiktok.com", 0), ("https", "tiktok.com", 0), ("https", "www.tiktok.com", 8443), ("https", "www.tiktok.com.evil.test", 0)):
        reader.hear(message("data 1 AAAA", place=place))
    assert reader.said == ["note data 1 AAAA", "note here 0 0 0 0 0"]


def test_the_made_up_page_with_a_port_is_heard_as_well(mac):
    reader = mac.Reader("http://127.0.0.1:5123", Out())
    reader.hear(message("one", place=("http", "127.0.0.1", 5123)))
    reader.hear(message("two", place=("http", "127.0.0.1", 5124)))
    assert reader._out == ["note one"] and reader.may_go(action(("http", "127.0.0.1", 5123))) and not reader.may_go(action(("http", "127.0.0.1", 5124)))


def test_where_the_page_may_go(reader):
    assert reader.may_go(action())
    for place in (("http", "www.tiktok.com", None), ("https", "m.tiktok.com", None), ("https", "www.tiktok.com", 8443), ("snssdk1233", "live", None), ("about", None, None), ("file", None, None)):
        assert not reader.may_go(action(place)), place
    for place in (("https", "verify.example.test", None), ("about", None, None), ("blob", None, None), ("data", None, None)):
        assert reader.may_go(action(place, main=False)), place
    for place in (("snssdk1233", "live", None), ("itms-apps", "x", None), ("mailto", None, None), ("file", None, None)):
        assert not reader.may_go(action(place, main=False)), place
    assert not reader.may_go(action(frame=False)) and not reader.may_go(action(download=True)) and not reader.may_go(action(download=True, main=False))


def test_every_question_of_webkit_gets_an_answer(mac, reader):
    """WebKit ends the program when one does not, so the careful answer also comes out of a mistake."""
    broken, said = MagicMock(), []
    broken.request.side_effect = broken.canShowMIMEType.side_effect = RuntimeError("no")
    reader.ears.webView_decidePolicyForNavigationAction_decisionHandler_(None, broken, said.append)
    reader.ears.webView_decidePolicyForNavigationResponse_decisionHandler_(None, broken, said.append)
    assert said == [0, 0] and [line.split(":")[0] for line in reader.said] == ["fault may_go", "fault may_show"]
    reader.ears.webView_decidePolicyForNavigationAction_decisionHandler_(None, action(), said.append)
    reader.ears.webView_decidePolicyForNavigationResponse_decisionHandler_(None, answer(), said.append)
    reader.ears.webView_requestMediaCapturePermissionForOrigin_initiatedByFrame_type_decisionHandler_(None, None, None, 0, said.append)
    assert said == [0, 0, 1, 1, mac.WebKit.WKPermissionDecisionDeny]
    assert reader.ears.webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_(None, None, None, None) is None


def test_what_is_refused_is_in_the_log_once_and_names_nobody(reader):
    for number in range(100):
        asked = action(("https", "m.tiktok.com", None))
        asked.request.return_value.URL.return_value.absoluteString.return_value = f"https://m.tiktok.com/@somebody/live?{number}"
        reader.may_go(asked)
    assert len(reader.said) == 1 and reader.said[0].startswith("log ") and "somebody" not in reader.said[0]
    for number in range(1000):                       # a page that thinks of something new each time
        reader.may_go(action(("https", f"{number}.example.test", None)))
    assert len(reader.said) <= 40


def test_a_page_that_does_not_come_and_one_that_stays(reader):
    ready(reader).obey("go " + ADDRESS)
    del reader.said[:]
    reader.failed(problem(-999), True)               # another "go" came in between
    assert not reader.said
    reader.failed(problem(-1003), True)
    assert reader.said == ["page failed -1003"]
    reader.obey("go " + ADDRESS)
    assert reader.may_show(answer())
    reader.comes()
    reader.came()
    assert reader.said[1] == "page on"
    del reader.said[:]
    reader.failed(problem(102), True)                # it wanted to go somewhere else and was not let: it is still there
    assert not reader.said
    reader.failed(problem(-1005), False)             # it broke off in the middle
    assert reader.said == ["page failed -1005"]


def test_a_page_the_other_side_refuses_is_no_page(reader):
    ready(reader).obey("go " + ADDRESS)
    del reader.said[:]
    assert reader.may_show(answer(403))
    reader.comes()
    reader.came()
    assert reader.said == ["page failed 403"]
    assert reader.may_show(answer(404, main=False)) and len(reader.said) == 1      # a frame inside of it is no matter
    reader.may_show(answer(200))                     # it was asked again and lets us in
    reader.came()
    assert reader.said[1] == "page on"
    assert not reader.may_show(answer(shows=False))


def test_it_says_which_processes_are_its_own_and_only_when_they_change(reader):
    numbers = {"_webProcessIdentifier": 11, "_networkProcessIdentifier": 12, "_gpuProcessIdentifier": 0}
    reader.web.valueForKey_ = numbers.get
    reader.came()
    reader.came()
    numbers["_webProcessIdentifier"] = 21
    reader.came()
    assert [line for line in reader.said if line != "page on"] == ["log processes 7 11 12", "log processes 7 21 12"]


def test_a_page_that_crashes_ends_it(reader):
    with pytest.raises(Ended):
        reader.ears.webViewWebContentProcessDidTerminate_(None)
    assert reader.said == ["failed crashed"]


def test_the_process_that_carries_the_connections_is_looked_after(mac, reader):
    """WebKit starts another one and tells the page nothing, so its socket would be silent for ever."""
    there, asked = {12}, []

    def kill(number, signal):
        asked.append((number, signal))
        if number not in there:
            raise ProcessLookupError
    mac.os.kill = kill
    reader.web.valueForKey_ = {"_webProcessIdentifier": 11, "_networkProcessIdentifier": 12, "_gpuProcessIdentifier": 13}.get
    ready(reader).obey("go " + ADDRESS)
    del reader.said[:]
    reader.obey("ping 1")
    reader.comes()
    reader.obey("ping 2")
    assert reader.said == ["pong 1", "pong 2"] and asked == [(12, 0)]      # signal 0 asks and does nothing
    there.clear()
    reader.obey("go " + ADDRESS)                     # what is loaded anew says by itself whether it comes
    reader.obey("ping 3")
    assert reader.said[-1] == "pong 3"
    reader.comes()
    with pytest.raises(Ended):
        reader.obey("ping 4")
    assert reader.said[-1] == "failed crashed"


def test_an_older_webkit_that_does_not_name_its_processes_is_not_asked(mac, reader):
    mac.os.kill = lambda *_how: pytest.fail("nobody to ask for")
    reader.web.respondsToSelector_.return_value = False
    reader.comes()
    reader.came()
    reader.obey("ping 1")
    assert reader.said == ["page on", "log processes 7", "pong 1"]


def test_it_ends_when_nobody_listens_any_more(mac):
    class Closed(Out):
        def write(self, data):
            raise BrokenPipeError
    with pytest.raises(Ended):
        mac.Reader(HOME, Closed()).say("pong 1")


def test_the_window_nobody_sees_and_the_page_nobody_hears(mac, reader):
    window, web, config = reader.window, reader.web, mac.WebKit.WKWebViewConfiguration.alloc.return_value.init.return_value
    window.setAlphaValue_.assert_called_once_with(0)
    window.setIgnoresMouseEvents_.assert_called_once_with(True)
    window.setCanHide_.assert_called_once_with(False)
    window.setSharingType_.assert_called_once_with(mac.AppKit.NSWindowSharingNone)
    window.setLevel_.assert_called_once_with(-2147483624)
    window.orderBack_.assert_called_once()           # a window that is not on the screen lets its page sleep
    assert not window.makeKeyAndOrderFront_.called and not window.orderFront_.called
    web._setWindowOcclusionDetectionEnabled_.assert_called_once_with(False)
    web._setPageMuted_.assert_called_once_with(1)
    assert not web.setCustomUserAgent_.called and not config.setApplicationNameForUserAgent_.called      # its own name and no other
    config.setWebsiteDataStore_.assert_called_once_with(mac.WebKit.WKWebsiteDataStore.nonPersistentDataStore.return_value)
    config.setMediaTypesRequiringUserActionForPlayback_.assert_called_once_with(mac.WebKit.WKAudiovisualMediaTypeAll)


def test_an_older_webkit_without_the_newer_switches_works_as_well(mac):
    config = mac.WebKit.WKWebViewConfiguration.alloc.return_value.init.return_value
    web = mac.WebKit.WKWebView.alloc.return_value.initWithFrame_configuration_.return_value
    for one in (web, config.preferences.return_value):
        one.respondsToSelector_.return_value = False
    reader = mac.Reader(HOME, Out())
    mac._build(reader)
    assert not web._setPageMuted_.called and not web._setWindowOcclusionDetectionEnabled_.called and not config.preferences.return_value.setInactiveSchedulingPolicy_.called
    assert len(reader._out) == 1 and reader._out[0].startswith("log ")
    asked = action()
    asked.respondsToSelector_.return_value = False
    asked.shouldPerformDownload.side_effect = AttributeError
    assert reader.may_go(asked)


def test_what_is_blocked(mac):
    rules = json.loads(mac.BLOCKED)
    assert all(rule["action"] == {"type": "block"} for rule in rules)
    kinds, hosts = (rule["trigger"] for rule in rules)
    assert kinds == {"url-filter": ".*", "resource-type": ["image", "media"]} and list(hosts) == ["url-filter"]
    blocked = re.compile(hosts["url-filter"])
    assert blocked.search("https://pull-f5-va01.example.test/stage/a.flv") and blocked.search("http://pull-hls.example.test/a.m3u8")
    for address in ("https://www.tiktok.com/webcast/im/fetch/?a=pull-1", "wss://webcast-ws.tiktok.com/webcast/im/ws_proxy/", "https://push-a.example.test/", "https://www.tiktok.com/pull-x"):
        assert not blocked.search(address), address


@pytest.mark.parametrize("said, last", [(b"ping 1\nping 2\nclose\nping 3\n", "ping 2"), (b"ping 1\n", "ping 1"), (b"", None)])
def test_it_ends_when_it_is_told_to_and_when_the_input_ends(mac, monkeypatch, tmp_path, said, last):
    """The end of the input is the end of TikNova. It does not ask the first thread, which may hang."""
    ended, heard = [], []
    (tmp_path / "in").write_bytes(said)
    monkeypatch.setattr(mac, "open", lambda _which, *how, **more: open(tmp_path / "in", "rb"), raising=False)
    mac.os._exit = ended.append
    mac._listen(types.SimpleNamespace(obey=heard.append))
    assert ended == [0] and heard[-1:] == ([last] if last else [])


@pytest.mark.skipif(sys.platform != "darwin" or not all(importlib.util.find_spec(name) for name in ("objc", "AppKit", "WebKit")), reason="needs a Mac with pyobjc")
def test_webkit_knows_every_name_it_is_given():
    """On a real Mac: a method whose name has a slip in it is never called, and nobody is told."""
    import objc
    spec = importlib.util.spec_from_file_location("livepage_mac_for_real", FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    known = {method["selector"]: method["typestr"] for kind in ("WKNavigationDelegate", "WKUIDelegate", "WKScriptMessageHandler") for method in objc.protocolNamed(kind).instanceMethods()}
    ours = {method.selector: method.signature for name, method in vars(module.TikNovaLivePage).items() if name.startswith(("webView", "userContent"))}
    assert module.TikNovaLivePage._webCryptoMasterKeyForWebView_.selector == b"_webCryptoMasterKeyForWebView:"      # WebKit does not write about this one
    assert len(ours) == 10 and not {name: how for name, how in ours.items() if known.get(name) != how}


def test_the_real_program_says_goodbye_when_its_input_ends():
    """The whole of ``main`` with stand-ins, in a process of its own: what the libraries print does not get between the lines, and the end of the input ends it."""
    import subprocess
    code = f"""
import importlib.util, os, sys, threading, types
from unittest.mock import MagicMock
stop = threading.Event()
for name in ("AppKit", "Foundation", "WebKit"): sys.modules[name] = MagicMock()
sys.modules["AppKit"].NSObject = type("NSObject", (), {{"alloc": classmethod(lambda cls: cls()), "init": lambda self: self}})
tools = types.ModuleType("PyObjCTools"); tools.AppHelper = types.SimpleNamespace(callAfter=lambda run, *args: run(*args)); sys.modules["PyObjCTools"] = tools
sys.modules["WebKit"].WKContentRuleListStore.defaultStore.return_value.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler_ = lambda name, rules, done: done("list", None)
sys.modules["AppKit"].NSApplication.sharedApplication.return_value.run = lambda: (os.write(1, b"noise of a library\\n"), stop.wait(20))
spec = importlib.util.spec_from_file_location("livepage_mac", {str(FILE)!r}); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
sys.exit(module.main("https://www.tiktok.com"))
"""
    child = subprocess.Popen([sys.executable, "-I", "-c", code], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    child.stdin.write(b"ping 1\nscript KCk=\nping 2\n")
    child.stdin.flush()
    guard = threading.Timer(15, child.kill)
    guard.start()
    try:
        lines = [child.stdout.readline().decode() for _ in range(3)]
        assert lines[0] == "pong 1\n" and lines[1].startswith("ready WebKit ") and lines[2] == "pong 2\n"
        child.stdin.close()
        assert child.wait(5) == 0 and child.stdout.read() == b"" and b"noise of a library" in child.stderr.read()
    finally:
        guard.cancel()
        child.kill()
        child.stdout.close()
        child.stderr.close()


