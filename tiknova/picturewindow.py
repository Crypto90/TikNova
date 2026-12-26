"""The windows of the other pictures of a 3D game (pictures.py). On a Mac and on Linux the games are windows of the app itself, and these
as well. On Windows they belong to the program of the game (gamewindow.py, windows/GameWindow.cs), which is only told where they go.

Two programs show them: TikNova (play.py) and VacuumAdventure as a game of its own (alone.py). Both ask ``announce`` before the page opens
one, and ``change`` when it is to have another size.

The page of the game opens such a window itself, with window.open: only then do both run in one engine, and one can hand its picture to the
other inside the graphics card. pywebview gives every window that a page opens to the browser of the computer, so its answer to that
question is replaced here, for the one window that is expected (``expect``); everything else goes on as before.

The streamer plays in fullscreen, and then these windows lie behind it: they have to go on all the same, because another program captures
them. A Mac stops drawing a window nobody sees; that is switched off for the game and its pictures while there are any.
"""
import re
import sys
import threading
import time

from . import gamewindow, window as desktop
from .core import logger

NAMES = {"tall": "TikTok", "wide": "Twitch"}         # what stands behind the name of the game in the title. windows/GameWindow.cs and the page say the same
WAITS = 20.0                                         # the page opens its window right after it has asked; a question that comes later is another one
_lock = threading.RLock()
_expected: dict = {}                                 # (id() of the window of a game, kind) -> the Picture that comes next
_open: dict = {}                                     # (id() of the window of a game, kind) -> Picture; the Picture keeps that window, so the number stays its own


class Picture:
    """One such window. ``place`` has width and height, those of the picture without the window around it, and x and y if it was somewhere before.
    ``whole``: as big as the stream instead, 1080 x 1920 dots, also where it reaches over the edge of the screen: what captures it gets all of
    it. Nobody can pull at its edges, so it always has the shape of the stream. ``moved(place)`` is called whenever it is somewhere else."""

    def __init__(self, owner, kind: str, title: str, place: dict, whole, moved):
        self.owner, self.kind, self.title, self.asked, self.whole, self.moved, self.at = owner, kind, title, place, whole, moved, time.monotonic()
        self.native = self.view = self.delegate = None
        self._place = self._soon = None

    def told(self, place: dict) -> None:
        """It is somewhere else, or as big as something else. While the streamer drags it that comes many times a second, so it is kept half a second later, once."""
        with _lock:
            self._place = place
            if self._soon is None:
                self._soon = threading.Timer(.5, self.keep)
                self._soon.daemon = True
                self._soon.start()

    def keep(self) -> None:
        with _lock:
            place, self._place, self._soon = self._place, None, None
        if place:
            self.moved(place)

    def gone(self) -> None:
        self.keep()
        with _lock:
            if _open.get((id(self.owner), self.kind)) is self:
                del _open[(id(self.owner), self.kind)]
        self.native = self.view = self.delegate = None


def smaller(toolkit, size: tuple) -> dict:
    """Half as big as the stream, or as big as the screen lets it be."""
    wide, high = size[0] / 2, size[1] / 2
    try:
        room = min(low - 120 for _x, _y, _wide, low in desktop._screens(toolkit)[:1])
    except Exception:  # noqa: BLE001 - then the system makes it fit
        room = high
    much = max(.3, min(1, room / high))
    return {"width": round(wide * much), "height": round(high * much)}


def announce(toolkit, window, kind: str, title: str, known: dict | None, size: tuple, whole: bool, moved) -> dict:
    """The page in the ``window`` of a game opens another picture in a moment, ``size`` dots of the stream large. It comes where it was
    (``known``), and always in its own size: nobody can pull it into another one. Without a window the game runs in a browser, which finds
    a place itself. The answer is for the page; "none": this window has no way to show one."""
    if not window or not toolkit:
        return {"window": "browser", "width": size[0] // 2, "height": size[1] // 2}
    there = desktop.as_it_was(toolkit, known) if known else {}      # without x and y on a screen that is gone
    place = {**smaller(toolkit, size), **{key: there[key] for key in ("x", "y") if key in there}}
    if isinstance(window, gamewindow.GameWindow):
        window.picture(kind, place, size if whole else None)
    elif not expect(window, kind, title, place, size if whole else None, moved):
        return {"window": "none"}
    return {"window": "app", "width": place["width"], "height": place["height"]}


def change(toolkit, window, kind: str, size: tuple, whole: bool) -> None:
    """One that is there gets another size or shape at once."""
    if isinstance(window, gamewindow.GameWindow):
        window.picture(kind, smaller(toolkit, size), size if whole else None)
    else:
        resize(window, kind, smaller(toolkit, size), size if whole else None)


def expect(owner, kind: str, title: str, place: dict, whole, moved) -> bool:
    """The page in the window ``owner`` (of pywebview) is about to open this picture. False: this system has no way to show it."""
    try:
        with _lock:                                  # both pictures are asked for in the same moment, by two requests: the toolkit is made ready once
            _system().ready()
    except Exception as error:  # noqa: BLE001 - a toolkit that is built differently from the ones known here
        logger.warning("The other pictures of a game cannot be shown here: %s", error)
        return False
    with _lock:
        _expected.pop((id(owner), kind), None)       # so that it is the last one, also when it was asked for before and never came
        _expected[(id(owner), kind)] = Picture(owner, kind, title, place, whole, moved)
    return True


def _come(owner, kind: str = "") -> Picture | None:
    """The picture that is expected in this moment, once. Without a kind the one that was announced last: the page announces the next one only when this one is open."""
    with _lock:
        waiting = [key for key in _expected if key[0] == id(owner) and kind in ("", key[1])]      # a dict keeps the order they came in
        picture = _expected.pop(waiting[-1]) if waiting else None
        if not picture or time.monotonic() - picture.at > WAITS:
            return None
        if old := _open.get((id(owner), picture.kind)):
            _system().close(old)
        _open[(id(owner), picture.kind)] = picture
        return picture


def resize(owner, kind: str, place: dict, whole) -> None:
    """A window that is there gets the size it would open with now."""
    with _lock:
        picture = _open.get((id(owner), kind))
    if picture:
        picture.asked, picture.whole = place, whole
        _system().fit(picture)


def close(owner) -> None:
    """The game is closed, and its pictures with it."""
    with _lock:
        for key in [key for key in _expected if key[0] == id(owner)]:
            del _expected[key]
        mine = [picture for picture in _open.values() if picture.owner is owner]
    for picture in mine:
        _system().close(picture)


def keep_all() -> None:
    """The app is about to end: where the pictures are is written down now and not in half a second."""
    with _lock:
        pictures = list(_open.values())
    for picture in pictures:
        picture.keep()


def _system():
    return _Mac if sys.platform == "darwin" else _Qt


# ── Mac ──────────────────────────────────────────────────────────────────────


class _Mac:
    classes = None

    @classmethod
    def ready(cls) -> None:
        if cls.classes:
            return
        import AppKit
        import objc
        from webview.platforms import cocoa

        class TikNovaPictureWindow(AppKit.NSWindow):
            def constrainFrameRect_toScreen_(self, frame, screen):      # the system keeps a window as low as the screen; one that shows the whole stream may be higher
                return frame if getattr(self, "reaches", False) else objc.super(TikNovaPictureWindow, self).constrainFrameRect_toScreen_(frame, screen)

        class TikNovaPictureDelegate(AppKit.NSObject):
            def webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_(self, view, config, action, features):
                return None

            def webViewDidClose_(self, view):                    # window.close() in the page
                _Mac.close(self.picture)

            def windowDidMove_(self, _notification):
                _Mac.tell(self.picture)

            def windowDidResize_(self, _notification):
                _Mac.tell(self.picture)

            def windowDidChangeBackingProperties_(self, _notification):      # on a screen with other dots the same size is another number of them
                if self.picture.whole:
                    self.picture.asked = {key: self.picture.asked[key] for key in ("width", "height")}      # it stays where it was dragged to
                    _Mac.fit(self.picture)

            def windowWillClose_(self, _notification):
                _Mac.ended(self.picture)

        before = cocoa.BrowserView.BrowserDelegate.webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_

        def webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_(self, view, config, action, features):
            there = cocoa.BrowserView.get_instance("webview", view)
            asked = re.search(r"\bview=(\w+)", str(action.request().URL().query() or ""))
            picture = _come(there.pywebview_window, asked[1]) if there and asked else None
            return _Mac.build(picture, view, config) if picture else before(self, view, config, action, features)

        cocoa.BrowserView.BrowserDelegate.webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_ = webView_createWebViewWithConfiguration_forNavigationAction_windowFeatures_
        cls.classes = (TikNovaPictureWindow, TikNovaPictureDelegate)

    @staticmethod
    def _go_on(view, on: bool) -> None:
        """Whether a page stops as soon as other windows cover it. There is no public switch for that; without this one the picture just stands still while it is covered."""
        if view is not None and view.respondsToSelector_("_setWindowOcclusionDetectionEnabled:"):
            view._setWindowOcclusionDetectionEnabled_(not on)

    @classmethod
    def build(cls, picture: Picture, view, config):
        import AppKit
        import WebKit
        window = cls.classes[0].alloc().initWithContentRect_styleMask_backing_defer_(AppKit.NSMakeRect(0, 0, 360, 360), 1 | 2 | 4, AppKit.NSBackingStoreBuffered, False)      # with a title, a cross and a button to minimise it, but no edges to pull at
        window.setReleasedWhenClosed_(False)
        window.setTitle_(picture.title)
        window.setBackgroundColor_(AppKit.NSColor.colorWithSRGBRed_green_blue_alpha_(5 / 255, 9 / 255, 23 / 255, 1))
        shown = WebKit.WKWebView.alloc().initWithFrame_configuration_(window.contentView().bounds(), config)
        delegate = cls.classes[1].alloc().init()
        delegate.picture = picture
        shown.setUIDelegate_(delegate)
        window.setContentView_(shown)
        picture.native, picture.view, picture.delegate = window, shown, delegate
        cls._place(picture)
        window.setDelegate_(delegate)                             # from here on every move is the streamer's
        game = view.window()
        if picture.whole and game is not None:                    # it would cover the game: what captures it gets it from behind there, too
            window.orderWindow_relativeTo_(AppKit.NSWindowBelow, game.windowNumber())
        else:
            window.orderFront_(None)                              # not the keys: they stay with the game
        for one in (view, shown):
            cls._go_on(one, True)
        cls.tell(picture)
        return shown

    @staticmethod
    def _place(picture: Picture) -> None:
        import AppKit
        window, first = picture.native, AppKit.NSScreen.screens()[0].frame()
        asked, screen = picture.asked, window.screen() if window.isVisible() else None
        if asked.get("x") is not None and asked.get("y") is not None:      # the screen it goes to: its dots count
            corner = AppKit.NSMakePoint(asked["x"] + 40, first.size.height - asked["y"] - 10)
            screen = next((one for one in AppKit.NSScreen.screens() if AppKit.NSPointInRect(corner, one.frame())), screen)
        screen = screen or AppKit.NSScreen.mainScreen() or AppKit.NSScreen.screens()[0]
        free = screen.visibleFrame()
        size = (asked["width"], asked["height"])
        if picture.whole:
            size = tuple(dots / screen.backingScaleFactor() for dots in picture.whole)
        window.reaches = bool(picture.whole)
        frame = window.frame()
        old = (frame.origin.x, first.size.height - frame.origin.y - frame.size.height)      # counted from above, like place_of() in window.py
        outer = window.frameRectForContentRect_(AppKit.NSMakeRect(0, 0, *size)).size
        size = (outer.width, outer.height)
        if asked.get("x") is not None and asked.get("y") is not None:
            x, y = asked["x"], asked["y"]
        elif window.isVisible():
            x, y = old
        else:                                                     # the first time: at an edge of the screen, each at its own
            x = free.origin.x + 24 if picture.kind == "wide" else max(free.origin.x, free.origin.x + free.size.width - size[0] - 24)
            y = first.size.height - free.origin.y - free.size.height + 24
        window.setFrame_display_(AppKit.NSMakeRect(x, first.size.height - y - size[1], *size), True)

    @staticmethod
    def tell(picture: Picture) -> None:
        import AppKit
        window = picture.native
        if window is None or window.isMiniaturized():
            return
        frame, first = window.frame(), AppKit.NSScreen.screens()[0].frame()
        picture.told({"x": int(frame.origin.x), "y": int(first.size.height - frame.origin.y - frame.size.height), "width": int(frame.size.width), "height": int(frame.size.height)})

    @classmethod
    def ended(cls, picture: Picture) -> None:
        view, window = picture.view, picture.native
        if window is None:
            return
        cls.tell(picture)
        window.setDelegate_(None)
        view.setUIDelegate_(None)
        window.setContentView_(None)
        if view.respondsToSelector_("_close"):                    # so that the page of the game sees at once that this one is closed
            view._close()
        picture.gone()
        with _lock:
            more = any(other.owner is picture.owner for other in _open.values())
        if not more:                                              # one picture again: the game rests when nobody sees it, as before
            from webview.platforms import cocoa
            game = cocoa.BrowserView.instances.get(getattr(picture.owner, "uid", None))
            cls._go_on(getattr(game, "webview", None), False)

    @staticmethod
    def _soon(run, *args) -> None:
        from PyObjCTools import AppHelper
        AppHelper.callAfter(run, *args)                           # windows belong to the first thread

    @classmethod
    def fit(cls, picture: Picture) -> None:
        cls._soon(lambda: picture.native is not None and cls._place(picture))

    @classmethod
    def close(cls, picture: Picture) -> None:
        cls._soon(lambda: picture.native is not None and picture.native.close())


# ── Linux ────────────────────────────────────────────────────────────────────


class _Qt:
    """With the browser engine of Qt. Written after its description and pywebview's own window; it has never run on a real Linux."""
    classes = None

    @classmethod
    def ready(cls) -> None:
        if cls.classes:
            return
        from qtpy import QtCore
        from qtpy.QtWebEngineWidgets import QWebEngineView
        from qtpy.QtWidgets import QMainWindow
        from webview.platforms import qt
        page_kind = qt.BrowserView.WebPage.__mro__[1]             # QWebEnginePage, wherever this version of Qt keeps it

        class PictureWindow(QMainWindow):
            again = QtCore.Signal(object)                         # from any thread into the one the windows belong to

            def __init__(self, picture, profile):
                super().__init__()
                self.picture = picture
                self.setWindowTitle(picture.title)
                self.setStyleSheet("background: #050917")
                self.setAttribute(QtCore.Qt.WidgetAttribute.WA_ShowWithoutActivating)
                self.setAttribute(QtCore.Qt.WidgetAttribute.WA_DeleteOnClose)      # and its page with it, so the game sees that it is closed
                self.view = QWebEngineView(self)
                self.page = page_kind(profile, self.view)
                self.page.windowCloseRequested.connect(self.close)
                self.view.setPage(self.page)
                self.setCentralWidget(self.view)
                self.again.connect(lambda run: run())

            def moveEvent(self, event):
                super().moveEvent(event)
                _Qt.tell(self.picture)

            def resizeEvent(self, event):
                super().resizeEvent(event)
                _Qt.tell(self.picture)

            def closeEvent(self, event):
                _Qt.tell(self.picture)
                self.picture.gone()
                super().closeEvent(event)

        before = qt.BrowserView.WebPage.createWindow

        def createWindow(page, kind):                             # Qt does not say here which address it is for
            owner = next((view.pywebview_window for view in qt.BrowserView.instances.values() if getattr(view, "webview", None) is not None and view.webview.page() is page), None)
            picture = _come(owner) if owner is not None else None
            return _Qt.build(picture, page.profile()) if picture else before(page, kind)
        qt.BrowserView.WebPage.createWindow = createWindow
        cls.classes = (PictureWindow,)

    @classmethod
    def build(cls, picture: Picture, profile):
        window = cls.classes[0](picture, profile)
        cls._place(picture, window)
        picture.native = window
        window.show()
        if picture.whole:                                         # it would cover the game
            window.lower()
        return window.page

    @staticmethod
    def _place(picture: Picture, window) -> None:
        asked = picture.asked
        free = window.screen().availableGeometry()
        width, height = tuple(dots / window.devicePixelRatioF() for dots in picture.whole) if picture.whole else (asked["width"], asked["height"])
        window.setFixedSize(int(width), int(height))
        if asked.get("x") is not None and asked.get("y") is not None:
            window.move(int(asked["x"]), int(asked["y"]))
        elif not window.isVisible():
            window.move(free.left() + 24 if picture.kind == "wide" else max(free.left(), free.right() - int(width) - 24), free.top() + 24)

    @staticmethod
    def tell(picture: Picture) -> None:
        window = picture.native
        if window is not None and window.isVisible() and not window.isMinimized():
            picture.told({"x": window.x(), "y": window.y(), "width": window.width(), "height": window.height()})

    @classmethod
    def fit(cls, picture: Picture) -> None:
        if (window := picture.native) is not None:
            window.again.emit(lambda: cls._place(picture, window))

    @classmethod
    def close(cls, picture: Picture) -> None:
        if (window := picture.native) is not None:
            window.again.emit(window.close)
