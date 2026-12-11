"""
TikNova - Custom Splash Screen
"""
import os
import tkinter as tk
from tkinter import font as tkfont


def _resource(rel):
    from . import paths
    return paths.resource(rel)


class SplashScreen:
    SIZE  = 480
    BAR_W = 360
    BAR_H = 8
    BAR_X = 60
    BAR_Y = 428

    def __init__(self):
        self._available = False
        try:
            from PIL import Image, ImageTk

            root = tk.Tk()
            self._root = root
            root.overrideredirect(True)
            root.wm_attributes("-topmost", True)
            root.configure(bg="black")
            try:
                root.wm_attributes("-transparentcolor", "black")
            except Exception:
                pass

            s = self.SIZE
            sw = root.winfo_screenwidth()
            sh = root.winfo_screenheight()
            root.geometry(f"{s}x{s}+{(sw-s)//2}+{(sh-s)//2}")

            icon_path = _resource(os.path.join("static", "icon.png"))
            img = Image.open(icon_path).convert("RGBA")
            img = img.resize((s, s), Image.Resampling.LANCZOS)
            bg  = Image.new("RGB", (s, s), (0, 0, 0))
            img_d = img.load()
            bg_d  = bg.load()
            for y in range(s):
                for x in range(s):
                    r, g, b, a = img_d[x, y]
                    if a < 80:
                        bg_d[x, y] = (0, 0, 0)
                    elif a < 255:
                        nr = (r * a) // 255
                        ng = (g * a) // 255
                        nb = (b * a) // 255
                        bg_d[x, y] = (0, 0, 0) if (nr < 8 and ng < 8 and nb < 8) else (nr, ng, nb)
                    else:
                        bg_d[x, y] = (r, g, b)

            self._photo = ImageTk.PhotoImage(bg)

            cv = tk.Canvas(root, width=s, height=s, bg="black", highlightthickness=0)
            cv.pack()
            self._cv = cv
            cv.create_image(0, 0, anchor="nw", image=self._photo)

            try:
                tf = tkfont.Font(family="Segoe UI", size=26, weight="bold")
                sf = tkfont.Font(family="Segoe UI", size=9)
                pf = tkfont.Font(family="Segoe UI", size=8)
            except Exception:
                tf = tkfont.Font(size=22, weight="bold")
                sf = tkfont.Font(size=9)
                pf = tkfont.Font(size=8)

            cx = s // 2
            cv.create_text(cx+1, 363, text="TikNova", font=tf, fill="#000000")
            cv.create_text(cx,   362, text="TikNova", font=tf, fill="#ffffff")
            cv.create_text(cx, 392, text="TikTok LIVE companion  ·  by gamernova.net", font=sf, fill="#8fa8dc")

            bx = self.BAR_X
            by = self.BAR_Y
            bw = self.BAR_W
            bh = self.BAR_H
            r  = bh // 2

            # Background Track (dark rounded pill)
            cv.create_oval(bx-1, by-1, bx+bh+1, by+bh+1, fill="#0d1836", outline="")
            cv.create_oval(bx+bw-bh-1, by-1, bx+bw+1, by+bh+1, fill="#0d1836", outline="")
            cv.create_rectangle(bx+r, by-1, bx+bw-r, by+bh+1, fill="#0d1836", outline="")

            # Pre-generate the gradient of the progress bar (blue -> cyan)
            self._grad_base = Image.new("RGBA", (bw, bh), (0,0,0,0))
            for i in range(bw):
                t = i / max(bw - 1, 1)
                cr = int(47  * (1 - t) + 34  * t)
                cg = int(132 * (1 - t) + 211 * t)
                cb = int(255 * (1 - t) + 238 * t)
                for y in range(bh):
                    self._grad_base.putpixel((i, y), (cr, cg, cb, 255))
            
            # Apply rounded edges to the gradient image itself via alpha mask
            mask = Image.new("L", (bw, bh), 0)
            from PIL import ImageDraw
            draw = ImageDraw.Draw(mask)
            draw.pieslice([0, 0, bh, bh], 90, 270, fill=255)
            draw.pieslice([bw-bh, 0, bw, bh], 270, 90, fill=255)
            draw.rectangle([r, 0, bw-r, bh], fill=255)
            self._grad_base.putalpha(mask)
            
            # Initially empty progress bar
            self._grad_photo = ImageTk.PhotoImage(self._grad_base.crop((0,0,1,bh)))
            self._bar_img = cv.create_image(bx, by, anchor="nw", image=self._grad_photo)

            self._st = cv.create_text(cx, by+bh+14, text="Starting...", font=pf, fill="#5b6c98")

            root.update()
            self._available = True
            from PIL import ImageTk as _ImageTk_keep
            self._ImageTk = _ImageTk_keep

        except Exception as e:
            print(f"[Splash] {e}")

    def update(self, progress, text=""):
        if not self._available:
            return
        try:
            fill_w = max(1, int(self.BAR_W * progress / 100))
            
            # Crop the pre-generated gradient to the current width
            cropped = self._grad_base.crop((0, 0, fill_w, self.BAR_H))
            self._grad_photo = self._ImageTk.PhotoImage(cropped)
            self._cv.itemconfig(self._bar_img, image=self._grad_photo)

            self._cv.itemconfig(self._st, text=text)
            self._root.update()
        except Exception:
            pass

    def close(self):
        if self._available:
            try:
                self._root.destroy()
            except Exception:
                pass
            self._available = False
