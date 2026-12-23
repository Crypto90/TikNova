"""Controllers that do not exist, plugged into the real SDL (SDL_AttachVirtualJoystick): what TikNova sends to them arrives
here, and what a hand would do is set by the test.

    pad = MadeUp(sdl, "ps5")        ps5, ps4, xbox (with motors in the triggers), steam, switch, plain
    pad.axis(5, 1.0); pad.button("south", True); pad.unplug()
    pad.shaken, pad.triggers, pad.packets, pad.lights       everything it was sent, in order

Started as a program it is the helper process of tiknova/gamepad.py with one of them plugged in. Every line in the file
named by TIKNOVA_MADE_UP_DOES moves it ({"axes": [...], "down": [...], "unplug": true}), and what it was sent is written to the file named by
TIKNOVA_MADE_UP_FELT."""
import ctypes
import json
import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tiknova import gamepad  # noqa: E402

# Only what is made up here is seen: a real controller of whoever runs the tests is left alone.
os.environ.update({name: "0" for name in ("SDL_JOYSTICK_HIDAPI", "SDL_JOYSTICK_MFI", "SDL_JOYSTICK_IOKIT", "SDL_JOYSTICK_WGI", "SDL_JOYSTICK_RAWINPUT", "SDL_JOYSTICK_GAMEINPUT", "SDL_JOYSTICK_DIRECTINPUT", "SDL_XINPUT_ENABLED")})

# kind: maker, product, name; SDL knows from the first two what it is
MODELS = {"ps5": (0x054C, 0x0CE6, "DualSense Wireless Controller"), "ps4": (0x054C, 0x09CC, "PS4 Controller"), "xbox": (0x045E, 0x0B22, "Xbox Elite Wireless Controller Series 2"),
          "steam": (0x28DE, 0x1302, "Steam Controller"), "switch": (0x057E, 0x2009, "Nintendo Switch Pro Controller"), "plain": (0x1234, 0x5678, "A controller nobody knows")}

RUMBLE, TRIGGERS = ctypes.CFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_uint16, ctypes.c_uint16), ctypes.CFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_uint16, ctypes.c_uint16)
LIGHT, EFFECT = ctypes.CFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_uint8, ctypes.c_uint8, ctypes.c_uint8), ctypes.CFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int)


class Description(ctypes.Structure):               # SDL_VirtualJoystickDesc
    _fields_ = [("version", ctypes.c_uint32), ("type", ctypes.c_uint16), ("padding", ctypes.c_uint16), ("vendor", ctypes.c_uint16), ("product", ctypes.c_uint16), ("axes", ctypes.c_uint16), ("buttons", ctypes.c_uint16),
                ("balls", ctypes.c_uint16), ("hats", ctypes.c_uint16), ("touchpads", ctypes.c_uint16), ("sensors", ctypes.c_uint16), ("padding2", ctypes.c_uint16 * 2), ("button_mask", ctypes.c_uint32), ("axis_mask", ctypes.c_uint32),
                ("name", ctypes.c_char_p), ("touchpad_list", ctypes.c_void_p), ("sensor_list", ctypes.c_void_p), ("userdata", ctypes.c_void_p), ("Update", ctypes.c_void_p), ("SetPlayerIndex", ctypes.c_void_p),
                ("Rumble", RUMBLE), ("RumbleTriggers", TRIGGERS), ("SetLED", LIGHT), ("SendEffect", EFFECT), ("SetSensorsEnabled", ctypes.c_void_p), ("Cleanup", ctypes.c_void_p)]


class MadeUp:
    def __init__(self, sdl: gamepad.Sdl, kind: str = "ps5"):
        self.lib = lib = sdl.lib
        lib.SDL_AttachVirtualJoystick.restype, lib.SDL_AttachVirtualJoystick.argtypes = ctypes.c_uint32, [ctypes.c_void_p]
        lib.SDL_DetachVirtualJoystick.restype, lib.SDL_DetachVirtualJoystick.argtypes = ctypes.c_bool, [ctypes.c_uint32]
        lib.SDL_OpenJoystick.restype, lib.SDL_OpenJoystick.argtypes = ctypes.c_void_p, [ctypes.c_uint32]
        lib.SDL_SetJoystickVirtualAxis.restype, lib.SDL_SetJoystickVirtualAxis.argtypes = ctypes.c_bool, [ctypes.c_void_p, ctypes.c_int, ctypes.c_int16]
        lib.SDL_SetJoystickVirtualButton.restype, lib.SDL_SetJoystickVirtualButton.argtypes = ctypes.c_bool, [ctypes.c_void_p, ctypes.c_int, ctypes.c_bool]
        self.shaken, self.triggers, self.packets, self.lights, self.told = [], [], [], [], None
        vendor, product, name = MODELS[kind]
        made = Description(ctypes.sizeof(Description), 1, 0, vendor, product, 6, 21)
        made.name = name.encode()
        made.button_mask, made.axis_mask = (1 << 21) - 1, 0x3F
        if kind != "plain":
            made.Rumble = RUMBLE(lambda _data, low, high: self._note(self.shaken, (low, high)))
        if kind == "xbox":
            made.RumbleTriggers = TRIGGERS(lambda _data, left, right: self._note(self.triggers, (left, right)))
        if kind in ("ps5", "ps4"):
            made.SetLED = LIGHT(lambda _data, red, green, blue: self._note(self.lights, (red, green, blue)))
        if kind == "ps5":
            made.SendEffect = EFFECT(lambda _data, packet, size: self._note(self.packets, ctypes.string_at(packet, size)))
        self.made = made                            # SDL calls these as long as it is plugged in
        self.number = lib.SDL_AttachVirtualJoystick(ctypes.byref(made))
        assert self.number, lib.SDL_GetError()
        self.handle = lib.SDL_OpenJoystick(self.number)
        for trigger in (4, 5):
            self.axis(trigger, 0)

    def _note(self, where: list, what) -> bool:
        where.append(what)
        if self.told:
            self.told({"shaken": self.shaken, "triggers": self.triggers, "packets": self.packets, "lights": self.lights}, where)
        return True

    def axis(self, axis: int, share: float) -> None:
        """share: -1 to 1; a trigger from 0 to 1, whose way starts at the other end of SDL's scale."""
        self.lib.SDL_SetJoystickVirtualAxis(self.handle, axis, round(32767 * (share * 2 - 1 if axis > 3 else share)))

    def button(self, name: str, down: bool) -> None:
        self.lib.SDL_SetJoystickVirtualButton(self.handle, gamepad.BUTTONS.index(name), down)

    def unplug(self) -> None:
        self.lib.SDL_DetachVirtualJoystick(self.number)


def _live(sdl: gamepad.Sdl) -> None:
    pad = MadeUp(sdl, os.environ.get("TIKNOVA_MADE_UP", "ps5"))
    does, felt = os.environ.get("TIKNOVA_MADE_UP_DOES", ""), os.environ.get("TIKNOVA_MADE_UP_FELT", "")
    if felt:
        def tell(all_, where):
            what = next(name for name, notes in all_.items() if notes is where)
            with open(felt, "a", encoding="utf-8") as handle:
                last = where[-1]
                handle.write(json.dumps({"at": round(time.monotonic(), 3), what: list(last)}) + "\n")
        pad.told = tell

    def follow():
        done = 0
        while True:
            time.sleep(0.02)
            try:
                with open(does, encoding="utf-8") as handle:
                    lines = handle.read().split("\n")[:-1]
            except OSError:
                continue
            for line in lines[done:]:
                now = json.loads(line)
                for axis, share in enumerate(now.get("axes", [])):
                    pad.axis(axis, share)
                for name in gamepad.BUTTONS if "down" in now else ():
                    pad.button(name, name in now["down"])
                if now.get("unplug"):
                    pad.unplug()
            done = len(lines)

    if does:
        threading.Thread(target=follow, daemon=True).start()


if __name__ == "__main__":
    sys.exit(gamepad.main(_live))
