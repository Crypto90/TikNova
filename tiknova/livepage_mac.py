"""The program that has TikTok's public page of a LIVE open on a Mac, in a window nobody sees. It is this app once more, started by
tiknova/livepage.py as ``<the app> --live-page <origin>``, and it speaks the lines written at the top of that file over its input and output.

It imports nothing of the app. WebKit runs under its own name and forgets everything of the page when it ends: nobody signs in, nothing is
pressed, the page gets no other place, no second window, no file, no camera and no sound. What it hears comes out through the script that
livepage.py sends (static/js/live_ear.js) and is passed on as it is; whether it can be believed is decided over there.

Measured on macOS 15.2 with a page of our own: three things keep it awake, and without any one of them it takes itself for hidden, and a clock of
one second ticks every other second. A window that is on the screen, although it is see-through and lies under the desktop; no look at whether
something covers it; and a window that stays when the streamer hides the other programs.
"""
import base64
import functools
import json
import os
import secrets
import sys
import threading

import AppKit
import Foundation
import WebKit
from PyObjCTools import AppHelper

ORIGIN = "https://www.tiktok.com"
UNDER_THE_DESKTOP = -2 ** 31 + 24                    # one below kCGDesktopWindowLevel, where the picture of the desktop is
SIZE = 1100, 800
FRAMES = ("http", "https", "about", "blob", "data")  # what a frame inside the page may show; everything else would ask another program of this Mac
LINE = 1_500_000                                     # livepage.LINE: a longer one is thrown away there anyway
MOST_SAID = 40                                       # different things for the log; the same one is said once

# Pictures and films cost gigabytes in a long LIVE, and a film would have sound. TikTok's streams come from hosts that begin with "pull-".
BLOCKED = json.dumps([{"trigger": {"url-filter": ".*", "resource-type": ["image", "media"]}, "action": {"type": "block"}},
                      {"trigger": {"url-filter": "^[a-z]+://pull-"}, "action": {"type": "block"}}])
# A page may start the voice of the Mac without a click, also one that is muted.
MUTE = "if (window.SpeechSynthesis) window.SpeechSynthesis.prototype.speak = function () {};"


def _place(scheme, host, port) -> str:
    return f"{scheme}://{host}" + (f":{port}" if port else "")


def _in_one_line(text: str) -> str:
    """Without the folder of whoever uses this Mac: a name is in it, and the log may be sent to somebody."""
    return " ".join(text.replace(os.path.expanduser("~"), "~").split())[:300]


def _careful(answer=None):
    """WebKit ends the whole program when one of its questions gets no answer, so a mistake in here gets the careful one."""
    def around(work):
        @functools.wraps(work)
        def run(self, *args):
            try:
                return work(self, *args)
            except Exception as error:  # noqa: BLE001 - see above
                self.note(f"fault {work.__name__}: {type(error).__name__} {error}")
                return answer
        return run
    return around


class Reader:
    """The page and what is said about it. Everything in here runs in the first thread."""

    def __init__(self, origin: str, out):
        self.origin, self._out = origin, out
        self.web = self.control = self.window = self.ears = self.key = self.awake = None
        self._blocked = self._heard = self._ready = False      # the list of what is blocked is in force; the script is there; TikNova knows both
        self._address = ""                           # what the last "go" said
        self._there = False                          # and the page of it has begun to come
        self._refused = False                        # the last answer for the page was a "no" of the other side
        self._carrier = 0                            # the number of WebKit's process that carries the page's connections
        self._said, self._processes = set(), None

    # what goes out

    def say(self, line: str) -> None:
        try:
            self._out.write(line.encode("ascii", "replace") + b"\n")
            self._out.flush()
        except OSError:                              # nobody listens any more
            os._exit(0)

    def note(self, line: str) -> None:
        """For the log: once."""
        line = _in_one_line(line)
        if line not in self._said and len(self._said) < MOST_SAID:
            self._said.add(line)
            self.say(line)

    def give_up(self, why: str) -> None:
        self.say("failed " + _in_one_line(why))
        os._exit(1)

    # what comes in

    @_careful()
    def obey(self, line: str) -> None:
        word, _, rest = line.partition(" ")
        if word == "ping":
            self._is_carried()
            self.say("pong " + rest)
        elif word == "script":
            self.control.removeAllUserScripts()
            for source, only_the_page in ((MUTE, False), (base64.b64decode(rest).decode("utf-8"), True)):
                self.control.addUserScript_(WebKit.WKUserScript.alloc().initWithSource_injectionTime_forMainFrameOnly_(source, WebKit.WKUserScriptInjectionTimeAtDocumentStart, only_the_page))
            self._heard = True
            self._tell_ready()
        elif word == "go":
            self._address = rest
            self._load()

    def _is_carried(self) -> None:
        """When the process that carries the connections ends, WebKit starts another one and tells the page nothing: its socket is gone, and it waits for ever."""
        try:
            if self._carrier:
                os.kill(self._carrier, 0)            # a question, nothing more
        except ProcessLookupError:
            self.give_up("crashed")

    def _load(self) -> None:
        if not self._ready or not self._address:     # never before everything is in force that is blocked there
            return
        address = Foundation.NSURL.URLWithString_(self._address) if self._address.startswith(self.origin + "/") else None
        self._there, self._carrier = False, 0
        if address is None:
            self.say("page failed address")
        else:
            self.web.loadRequest_(Foundation.NSURLRequest.requestWithURL_(address))

    @_careful()
    def blocks(self, rules, error) -> None:
        if rules is None:                            # without it the page could be heard in the stream
            self.give_up(f"the list of what is blocked was refused: {error}")
        self.control.addContentRuleList_(rules)
        self._blocked = True
        self._tell_ready()

    def _tell_ready(self) -> None:
        if self._blocked and self._heard and not self._ready:
            self._ready = True
            self.say(f"ready WebKit {Foundation.NSBundle.bundleForClass_(WebKit.WKWebView).objectForInfoDictionaryKey_('CFBundleVersion')}")
            self._load()

    # what WebKit asks and tells

    @_careful()
    def hear(self, message) -> None:
        frame, line = message.frameInfo(), message.body()
        speaker = frame.securityOrigin()
        if frame.isMainFrame() and _place(speaker.protocol(), speaker.host(), speaker.port()) == self.origin and isinstance(line, str) and 0 < len(line) <= LINE and line.isascii() and line.isprintable():
            self.say("note " + line)

    @_careful(False)
    def may_go(self, action) -> bool:
        address, frame = action.request().URL(), action.targetFrame()
        place = _place(address.scheme(), address.host(), address.port())
        if frame is None:
            why = "a second window"
        elif action.respondsToSelector_("shouldPerformDownload") and action.shouldPerformDownload():      # from macOS 11.3 on
            why = "a download"
        elif frame.isMainFrame():
            why = "" if place == self.origin else "another place"
        else:
            why = "" if address.scheme() in FRAMES else "a frame of another program"
        if why:
            self.note(f"log the page asked for {why} and did not get it: {place}")
        return not why

    @_careful(False)
    def may_show(self, answer) -> bool:
        if not answer.canShowMIMEType():             # it would become a file
            self.note("log the page sent a file, which is not kept")
            return False
        response = answer.response()
        status = response.statusCode() if response.respondsToSelector_("statusCode") else 200
        if answer.isForMainFrame():
            self._refused = status >= 400
            if self._refused:
                self.say(f"page failed {status}")
        return True

    @_careful()
    def comes(self) -> None:
        self._there = True
        self._carrier = self._number_of("_networkProcessIdentifier")

    def _number_of(self, name: str) -> int:
        return self.web.valueForKey_(name) or 0 if self.web.respondsToSelector_(name) else 0

    @_careful()
    def came(self) -> None:
        if self._refused:
            return
        self.say("page on")
        # They are no children of this one, so nobody else can find them: for whoever measures what the page costs.
        parts = [self._number_of(name) for name in ("_webProcessIdentifier", "_networkProcessIdentifier", "_gpuProcessIdentifier")]
        processes = " ".join(str(number) for number in [os.getpid(), *parts] if number)
        if processes != self._processes:
            self._processes = processes
            self.say("log processes " + processes)

    @_careful()
    def failed(self, error, early: bool) -> None:
        """``early``: nothing of the new page has come, so the one before is still there, if there is one. It fails like that as well when the page asked for something it did not get."""
        if error.code() != Foundation.NSURLErrorCancelled and not (early and self._there):
            self.say(f"page failed {error.code()}")


class TikNovaLivePage(AppKit.NSObject):
    """Passes on what WebKit asks and tells. The names are WebKit's."""

    def userContentController_didReceiveScriptMessage_(self, _control, message):
        self.reader.hear(message)

    def webView_decidePolicyForNavigationAction_decisionHandler_(self, _web, action, answer):
        answer(WebKit.WKNavigationActionPolicyAllow if self.reader.may_go(action) else WebKit.WKNavigationActionPolicyCancel)

    def webView_decidePolicyForNavigationResponse_decisionHandler_(self, _web, response, answer):
        answer(WebKit.WKNavigationResponsePolicyAllow if self.reader.may_show(response) else WebKit.WKNavigationResponsePolicyCancel)

    def webView_didCommitNavigation_(self, _web, _which):
        self.reader.comes()

    def webView_didFinishNavigation_(self, _web, _which):
        self.reader.came()

    def webView_didFailProvisionalNavigation_withError_(self, _web, _which, error):
        self.reader.failed(error, True)

    def webView_didFailNavigation_withError_(self, _web, _which, error):
        self.reader.failed(error, False)

    def webViewWebContentProcessDidTerminate_(self, _web):
        self.reader.give_up("crashed")

    def webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_(self, _web, _config, _action, _features):
        return None

    def webView_requestMediaCapturePermissionForOrigin_initiatedByFrame_type_decisionHandler_(self, _web, _origin, _frame, _kind, answer):
        answer(WebKit.WKPermissionDecisionDeny)      # without an answer of ours the system asks the streamer

    def _webCryptoMasterKeyForWebView_(self, _web):
        """A page that keeps a key of its own has it wrapped in another one. WebKit would put that one into the keychain, and the Mac would ask for the password there."""
        return self.reader.key


def _build(reader: Reader) -> None:
    config = WebKit.WKWebViewConfiguration.alloc().init()
    config.setWebsiteDataStore_(WebKit.WKWebsiteDataStore.nonPersistentDataStore())      # its cookies are gone when this program ends
    config.setMediaTypesRequiringUserActionForPlayback_(WebKit.WKAudiovisualMediaTypeAll)
    config.setAllowsAirPlayForMediaPlayback_(False)  # else the Mac may look for speakers in the network, and ask whether it may
    config.preferences().setJavaScriptCanOpenWindowsAutomatically_(False)
    if config.preferences().respondsToSelector_("setInactiveSchedulingPolicy:"):      # from macOS 14 on
        config.preferences().setInactiveSchedulingPolicy_(WebKit.WKInactiveSchedulingPolicyNone)
    reader.key = Foundation.NSData.dataWithBytes_length_(secrets.token_bytes(16), 16)
    reader.ears = TikNovaLivePage.alloc().init()
    reader.ears.reader = reader
    reader.control = config.userContentController()
    reader.control.addScriptMessageHandler_name_(reader.ears, "tn")

    frame = AppKit.NSMakeRect(0, 0, *SIZE)
    reader.web = web = WebKit.WKWebView.alloc().initWithFrame_configuration_(frame, config)
    web.setNavigationDelegate_(reader.ears)
    web.setUIDelegate_(reader.ears)
    # Two switches WebKit has, but does not write about: the first one keeps a covered page awake, the second one is one more lock on its sound.
    if web.respondsToSelector_("_setWindowOcclusionDetectionEnabled:"):
        web._setWindowOcclusionDetectionEnabled_(False)
    else:
        reader.note("log this WebKit has no switch that keeps a covered page awake")
    if web.respondsToSelector_("_setPageMuted:"):
        web._setPageMuted_(1)                        # _WKMediaAudioMuted

    reader.window = window = AppKit.NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(frame, AppKit.NSWindowStyleMaskBorderless, AppKit.NSBackingStoreBuffered, False)
    window.setReleasedWhenClosed_(False)
    window.setAlphaValue_(0)
    window.setIgnoresMouseEvents_(True)
    window.setSharingType_(AppKit.NSWindowSharingNone)      # no other program gets a picture of it
    window.setCanHide_(False)                        # "Hide Others" in the menu of another program
    window.setLevel_(UNDER_THE_DESKTOP)
    window.setCollectionBehavior_(AppKit.NSWindowCollectionBehaviorCanJoinAllSpaces | AppKit.NSWindowCollectionBehaviorStationary | AppKit.NSWindowCollectionBehaviorIgnoresCycle)
    window.setContentView_(web)
    window.orderBack_(None)


def _listen(reader: Reader) -> None:
    """In a thread of its own. The end of the input means that TikNova is gone: then this ends at once, also when the first thread hangs, and WebKit's
    own processes end with it."""
    try:
        with open(0, "rb", closefd=False) as lines:  # not sys.stdin: an app without a window for text may have none
            for line in lines:
                line = line.decode("ascii", "replace").strip()
                if line == "close":
                    break
                AppHelper.callAfter(reader.obey, line)
    finally:
        os._exit(0)


def main(origin: str = ORIGIN) -> int:
    out = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)                                    # whatever the system's libraries print must not get between the lines
    reader = Reader(origin.rstrip("/"), out)
    try:
        # Without this the Mac takes it for an app with an icon in the Dock until it hears otherwise a moment later.
        AppKit.NSBundle.mainBundle().infoDictionary()["LSUIElement"] = "1"
        program = AppKit.NSApplication.sharedApplication()
        program.setActivationPolicy_(AppKit.NSApplicationActivationPolicyAccessory)
        reader.awake = Foundation.NSProcessInfo.processInfo().beginActivityWithOptions_reason_(Foundation.NSActivityUserInitiatedAllowingIdleSystemSleep, "reads the messages of the LIVE")      # no nap for this program; the Mac itself may go to sleep
        _build(reader)
        WebKit.WKContentRuleListStore.defaultStore().compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler_("tiknova-live-page", BLOCKED, reader.blocks)
    except Exception as error:  # noqa: BLE001 - a system on which something of this is missing
        reader.give_up(f"{type(error).__name__} {error}")
    threading.Thread(target=_listen, args=(reader,), name="tiknova-live-page-listens", daemon=True).start()
    program.run()
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:2]))
