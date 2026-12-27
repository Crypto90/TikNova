// The window of a game on Windows, as a program of its own.
//
// TikTok LIVE Studio, OBS and Streamlabs capture one window of one program. When it closes they look for another one: by the program, by
// the kind of window (its class), or by its title. As long as the games were windows of TikNova.exe, they found the dashboard then. So
// every game has a program, a kind of window and a title that nothing else on the computer has: VacuumAdventure.exe, StationShine.exe ...
// scripts/build_game_windows.py makes one of each out of this file; the names are in Game, which that script writes.
//
// TikNova starts it (tiknova/gamewindow.py) and talks to it in lines:
//   VacuumAdventure.exe <address> <folder of the browser> <width> <height> [<x> <y>]
//   it is told:  front | size <width> <height> | fill | close        (the end of the input means that TikNova has ended)
//                picture <kind> inner|dots <width> <height> [<x> <y>]        where another picture of the game belongs, see Picture
//                bar <address> <address of the chat or -> | bar none         what lies over the game for the streamer alone, see Bar
//                keys <F8 0/1> <F9 0/1> <button 0/1>        which keys TikNova wants to hear of, and whether the page shows its button for the control panel
//                drive 0/1                                  whether the automatic mode has the wheel, for as long as that panel is open
//                give <window>                              bring that window to the front; only the program that is there may
//                levels                                     the page opens its list of levels
//   it says:     place <x> <y> <width> <height> | window <number> | ready | failed <why> | closed
//                picture <kind> <x> <y> <width> <height>
//                bar on | bar refused <mark, old or why>
//                key F8 | key F9 | active                   a key; back in front while the automatic mode has the wheel
// What the page and its window say to each other is in static/js/drive.js.
// Places are counted like in the window of the dashboard (pywebview): in pixels, divided by how much Windows enlarges them. With three
// decimals, so that a window opens on exactly the pixel where it was, at 125 % too.
//
// Written for the compiler every Windows brings along, which knows C# up to version 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Web.WebView2.Core;

[assembly: AssemblyTitle(Game.Name)]
[assembly: AssemblyProduct(Game.Name)]
[assembly: AssemblyDescription("The window of " + Game.Name + ", a game of TikNova")]
[assembly: AssemblyCompany("TikNova")]
[assembly: AssemblyVersion(Game.Version)]
[assembly: AssemblyFileVersion(Game.Version)]

static class GameWindow
{
    const int LeastSize = 360, Overlapped = 0x00CF0000, ClipChildren = 0x02000000;
    static readonly Color Night = Color.FromArgb(255, 5, 9, 23);          // like the pages, so nothing flashes
    static readonly Native.Procedure procedure = Answer;                 // kept, or it would be tidied away while Windows still calls it
    static readonly Turns turns = new Turns();
    static StreamWriter output;
    static IntPtr handle;
    static CoreWebView2Controller controller;
    static CoreWebView2Environment engine;
    static bool filled, moving, gone, eight, nine, button, lent, held;    // eight and nine: which of the two keys TikNova wants; held: F9 is down
    static Native.Placement before;                                       // where it was before it filled the screen
    static Native.Box was;
    static string said = "";
    static int code;

    [STAThread]
    static int Main(string[] given)
    {
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.AutoFlush = true;
        try
        {
            Native.SetProcessDPIAware();
            Open(given[2], given[3], given.Length > 5 ? given[4] : null, given.Length > 5 ? given[5] : null);
            SynchronizationContext.SetSynchronizationContext(turns);      // what is awaited goes on in the thread of the window
            Browse(given[0], given[1]);
            Thread listener = new Thread(Listen);
            listener.IsBackground = true;
            listener.Start();
            Native.Message message;
            while (Native.GetMessageW(out message, IntPtr.Zero, 0, 0) > 0)
            {
                Native.TranslateMessage(ref message);
                Native.DispatchMessageW(ref message);
            }
        }
        catch (Exception error)
        {
            Fail(error);
        }
        return code;
    }

    /// A number of TikNova in pixels, and the other way round. Whole numbers are from an older version.
    static int Pixels(string number)
    {
        return (int)Math.Floor(double.Parse(number, CultureInfo.InvariantCulture) * Scale() + .01);
    }

    static string Number(int pixels)
    {
        return (Math.Ceiling(pixels / Scale() * 1000) / 1000).ToString("0.###", CultureInfo.InvariantCulture);
    }

    static void Say(string line)
    {
        try { output.WriteLine(line); }
        catch (IOException) { }                                           // TikNova has ended
        catch (ObjectDisposedException) { }
    }

    static void Fail(Exception error)
    {
        code = 3;
        Say("failed " + Why(error));
    }

    /// An error in one line.
    static string Why(Exception error)
    {
        return (error.GetType().Name + ": " + error.Message).Replace('\r', ' ').Replace('\n', ' ');
    }

    // ── The window ──────────────────────────────────────────────────────────

    static void Open(string width, string height, string x, string y)
    {
        IntPtr program = Native.GetModuleHandleW(null);
        Native.Kind kind = new Native.Kind();
        kind.Size = (uint)Marshal.SizeOf(typeof(Native.Kind));
        kind.Procedure = procedure;
        kind.Program = program;
        kind.Icon = Native.LoadIconW(program, new IntPtr(32512));        // the number the compiler gives to the program's own
        kind.Cursor = Native.LoadCursorW(IntPtr.Zero, new IntPtr(32512));
        kind.Background = Native.CreateSolidBrush(ColorTranslator.ToWin32(Night));
        kind.Name = Game.Program;
        if (Native.RegisterClassExW(ref kind) == 0) throw new System.ComponentModel.Win32Exception();
        IntPtr made = Native.CreateWindowExW(0, Game.Program, Game.Name, Overlapped | ClipChildren, 0, 0, LeastSize, LeastSize, IntPtr.Zero, IntPtr.Zero, program, IntPtr.Zero);
        if (made == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
        handle = made;
        int dark = 1;
        Native.DwmSetWindowAttribute(handle, 20, ref dark, 4);           // a dark title bar; an older Windows does not know it
        int wide = Pixels(width), high = Pixels(height), left, top;
        if (x != null)
        {
            left = Pixels(x);
            top = Pixels(y);
        }
        else                                                              // in the middle of the screen with the mouse
        {
            Point mouse;
            Native.GetCursorPos(out mouse);
            Native.Box free = Native.ScreenOf(Native.MonitorFromPoint(mouse, 2)).Free;
            left = Math.Max(free.Left, free.Left + (free.Right - free.Left - wide) / 2);
            top = Math.Max(free.Top, free.Top + (free.Bottom - free.Top - high) / 2);
        }
        Native.SetWindowPos(handle, IntPtr.Zero, left, top, wide, high, Native.SameOrder | Native.Asleep);
        Native.ShowWindow(handle, 1);
        Native.SetForegroundWindow(handle);
        Tell();
        Say("window " + handle.ToInt64().ToString(CultureInfo.InvariantCulture));
    }

    static double Scale()
    {
        try { return Math.Max(96, Native.GetDpiForWindow(handle)) / 96.0; }
        catch (EntryPointNotFoundException) { return 1; }                 // before Windows 10 1607; pywebview counts the same way
    }

    static void Tell()
    {
        Native.Box box;
        if (gone || filled || moving || handle == IntPtr.Zero || Native.IsIconic(handle) || !Native.IsWindowVisible(handle) || !Native.GetWindowRect(handle, out box)) return;
        string line = string.Join(" ", "place", Number(box.Left), Number(box.Top), Number(box.Right - box.Left), Number(box.Bottom - box.Top));
        if (line != said) Say(said = line);
    }

    static void Fill()
    {
        if (!filled)
        {
            Tell();
            before.Size = (uint)Marshal.SizeOf(typeof(Native.Placement));
            Native.GetWindowPlacement(handle, ref before);
            Native.GetWindowRect(handle, out was);
            Native.Box all = Native.ScreenOf(Native.MonitorFromWindow(handle, 2)).All;
            filled = true;
            Native.SetWindowLongPtrW(handle, -16, new IntPtr(Native.GetWindowLongPtrW(handle, -16).ToInt64() & ~(long)Overlapped));
            Native.SetWindowPos(handle, IntPtr.Zero, all.Left, all.Top, all.Right - all.Left, all.Bottom - all.Top, Native.NewFrame);
        }
        else
        {
            Native.SetWindowLongPtrW(handle, -16, new IntPtr(Native.GetWindowLongPtrW(handle, -16).ToInt64() | (long)Overlapped));
            Point middle = new Point((was.Left + was.Right) / 2, (was.Top + was.Bottom) / 2);
            if (before.Show != 2 && Native.MonitorFromPoint(middle, 0) != IntPtr.Zero)       // where it really was: Windows says of a window that fills half the screen where it was before that
                Native.SetWindowPos(handle, IntPtr.Zero, was.Left, was.Top, was.Right - was.Left, was.Bottom - was.Top, Native.SameOrder | Native.NewFrame);
            else
            {
                Native.SetWindowPlacement(handle, ref before);
                Native.SetWindowPos(handle, IntPtr.Zero, 0, 0, 0, 0, Native.SamePlace | Native.SameSize | Native.SameOrder | Native.NewFrame);
            }
            filled = false;
            Tell();
        }
    }

    static void Close()
    {
        if (gone) return;
        Tell();
        gone = true;
        EndSoon();                                                        // first: an engine that hangs while a picture is closed must not keep the program
        Bar.CloseAll();
        Picture.CloseAll();
        Say("closed");
        CoreWebView2Controller browser = controller;
        controller = null;
        Native.ShowWindow(handle, 0);
        try { if (browser != null) browser.Close(); }
        catch (Exception error) { Debug.WriteLine(error); }               // the engine may have ended before
        finally { Native.DestroyWindow(handle); }
    }

    static IntPtr Answer(IntPtr window, uint message, IntPtr first, IntPtr second)
    {
        try
        {
            switch (message)
            {
                case Native.Turn:
                    turns.Run();
                    return IntPtr.Zero;
                case Native.Closing:
                    Close();
                    return IntPtr.Zero;
                case Native.Destroyed:
                    Native.PostQuitMessage(0);
                    return IntPtr.Zero;
                case Native.Activated:
                    if ((first.ToInt64() & 0xFFFF) == 0) held = false;     // F9 is let go somewhere else
                    else if (lent && !Native.IsIconic(window)) Say("active");
                    break;
                case Native.Focus:
                    if (controller != null) controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);       // the keys belong to the game
                    return IntPtr.Zero;
                case Native.Limits:
                    IntPtr answer = Native.DefWindowProcW(window, message, first, second);
                    int least = (int)(LeastSize * (handle == IntPtr.Zero ? 1 : Scale()));
                    Marshal.WriteInt32(second, 24, least);                // ptMinTrackSize, the fourth of five points
                    Marshal.WriteInt32(second, 28, least);
                    return answer;
                case Native.MoveBegins:
                    moving = true;
                    break;
                case Native.MoveEnds:
                    moving = false;
                    Tell();
                    break;
                case Native.Changed:
                    IntPtr done = Native.DefWindowProcW(window, message, first, second);
                    if (controller != null)
                    {
                        Fit(handle, controller);
                        controller.NotifyParentWindowPositionChanged();
                    }
                    Bar.PlaceAll();
                    Tell();
                    return done;
            }
        }
        catch (Exception error)                                           // must not reach Windows, and a game that runs goes on
        {
            Debug.WriteLine(error);
        }
        return Native.DefWindowProcW(window, message, first, second);
    }

    // ── The page in it ──────────────────────────────────────────────────────

    static void Fit(IntPtr window, CoreWebView2Controller browser)
    {
        Native.Box box;
        if (Native.IsIconic(window) || !Native.GetClientRect(window, out box)) return;
        Rectangle size = new Rectangle(0, 0, box.Right, box.Bottom);
        if (browser.Bounds != size) browser.Bounds = size;
    }

    /// Set up like the window of the dashboard.
    static void Prepare(IntPtr window, CoreWebView2Controller browser)
    {
        browser.DefaultBackgroundColor = Night;
        Fit(window, browser);
        browser.AcceleratorKeyPressed += delegate(object sender, CoreWebView2AcceleratorKeyPressedEventArgs key)
        {
            if (key.KeyEventKind != CoreWebView2KeyEventKind.SystemKeyDown || key.VirtualKey != 0x73) return;      // Alt+F4
            key.Handled = true;
            Native.PostMessageW(window, Native.Closing, IntPtr.Zero, IntPtr.Zero);
        };
        CoreWebView2Settings settings = browser.CoreWebView2.Settings;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.AreDevToolsEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.IsSwipeNavigationEnabled = false;
    }

    /// F8 and F9 while the game has the keyboard. Nothing is registered in Windows for them, so no other program loses its F8. F9 counts when it
    /// is let go: until then the key belongs to this window, and whoever comes to the front meanwhile would hear the rest of it.
    static void Pressed(object sender, CoreWebView2AcceleratorKeyPressedEventArgs key)
    {
        bool panel = key.VirtualKey == 0x77 && eight, there = key.VirtualKey == 0x78 && nine;
        if (!panel && !there) return;
        if (key.KeyEventKind == CoreWebView2KeyEventKind.KeyUp)
        {
            key.Handled = true;
            if (!there || !held) return;
            held = false;
            Native.AllowSetForegroundWindow(-1);                          // LIVE Studio is brought to the front by another program of TikNova
            Say("key F9");
            return;
        }
        if (key.KeyEventKind != CoreWebView2KeyEventKind.KeyDown || Native.Down(0x10) || Native.Down(0x11) || Native.Down(0x12)) return;      // with Shift, Ctrl or Alt it is another one
        key.Handled = true;
        if ((key.KeyEventLParam & 0x40000000) != 0) return;               // only still held
        if (panel) Say("key F8");
        else held = true;
    }

    /// What the page of the game says. Its words come from drive.js; any other page has nothing to say here.
    static void Heard(string from, CoreWebView2WebMessageReceivedEventArgs message)
    {
        string word;
        if (!string.Equals(new Uri(message.Source).GetLeftPart(UriPartial.Path), from, StringComparison.OrdinalIgnoreCase)) return;
        try { word = message.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return; }                             // no plain words
        if (word == "here") Inform();
        else if (word == "panel" && button) Say("key F8");                // the round button does what the key does
    }

    /// How things stand, for the page: its button, the bar over it, who has the wheel, and whether F8 opens the panel, too.
    static void Inform()
    {
        Pass("with" + Flag(button) + Flag(Bar.Shown) + Flag(lent) + Flag(eight));
    }

    static void Pass(string words)
    {
        if (controller == null) return;
        try { controller.CoreWebView2.PostWebMessageAsString(words); }
        catch (Exception error) { Debug.WriteLine(error); }               // the page is just being loaded, and asks as soon as it is there
    }

    static string Flag(bool on)
    {
        return on ? " 1" : " 0";
    }

    /// A link goes to the browser of the streamer.
    static void Elsewhere(object sender, CoreWebView2NewWindowRequestedEventArgs link)
    {
        link.Handled = true;
        if (!link.Uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !link.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return;
        try { Process.Start(link.Uri); }
        catch (Exception error) { Debug.WriteLine(error); }
    }

    static async void Browse(string address, string folder)
    {
        try
        {
            // The game and its pictures go on while other windows cover them: the streamer plays in fullscreen on top of what is captured.
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions("--disable-features=ElasticOverscroll,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding");
            CoreWebView2Environment environment = engine = await CoreWebView2Environment.CreateAsync(null, folder, options);
            CoreWebView2Controller made = await environment.CreateCoreWebView2ControllerAsync(handle);
            if (gone)                                                     // closed again meanwhile
            {
                made.Close();
                return;
            }
            controller = made;
            Prepare(handle, controller);
            controller.AcceleratorKeyPressed += Pressed;
            CoreWebView2 page = controller.CoreWebView2;
            string own = new Uri(address).GetLeftPart(UriPartial.Authority) + "/", at = new Uri(address).GetLeftPart(UriPartial.Path);
            page.WebMessageReceived += delegate(object sender, CoreWebView2WebMessageReceivedEventArgs message) { Heard(at, message); };
            page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs link)
            {
                Picture picture = link.Uri.StartsWith(own, StringComparison.OrdinalIgnoreCase) ? Picture.Asked(link.Uri) : null;
                if (picture == null) Elsewhere(sender, link);
                else picture.Open(environment, link);
            };
            page.Navigate(address);
            if (Native.GetForegroundWindow() == handle) controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
            Say("ready");
            Bar.Settle();
        }
        catch (Exception error)
        {
            if (gone) return;
            Fail(error);                                                  // TikNova opens the game in a window of its own instead
            gone = true;
            Native.DestroyWindow(handle);
        }
    }

    // ── The other pictures of the game ──────────────────────────────────────

    /// A tall one for TikTok and a wide one for Twitch (tiknova/pictures.py). The page of the game opens them itself: only then do all of
    /// them run in one engine, and the game can hand them its picture. Each is a kind of window with a title of its own, so a program that
    /// captures one of them never takes another one for it. They never take the keys from the game.
    sealed class Picture
    {
        const int Beside = 24, Frame = Overlapped & ~0x00050000;          // always in the shape of the stream: no edges to pull at (0x40000), and it cannot fill the screen (0x10000)
        static readonly Dictionary<string, Picture> all = new Dictionary<string, Picture>();
        static readonly Dictionary<string, bool> known = new Dictionary<string, bool>();
        static readonly Native.Procedure answers = Hear;
        readonly string kind, word;
        string[] asked;                                                   // as TikNova has said it, see above
        string told = "";
        IntPtr window;
        CoreWebView2Controller browser;
        bool dragged;

        Picture(string kind)
        {
            this.kind = kind;
            word = kind == "tall" ? "TikTok" : "Twitch";
        }

        /// Where a picture belongs: the one the page opens in a moment, or the one that is there.
        public static void Belongs(string[] words)
        {
            Picture picture;
            if (!all.TryGetValue(words[1], out picture)) all[words[1]] = picture = new Picture(words[1]);
            picture.asked = words;
            if (picture.window != IntPtr.Zero) picture.Place();
        }

        /// The picture that belongs to an address the page wants to open.
        public static Picture Asked(string address)
        {
            foreach (Picture picture in all.Values)
                if (address.Contains("view=" + picture.kind)) return picture;
            return null;
        }

        public static void CloseAll()
        {
            foreach (Picture picture in all.Values) picture.Close();
        }

        public async void Open(CoreWebView2Environment environment, CoreWebView2NewWindowRequestedEventArgs link)
        {
            link.Handled = true;
            CoreWebView2Deferral later = link.GetDeferral();
            try
            {
                Close();
                IntPtr mine = window = Make();
                Place();
                CoreWebView2Controller made = await environment.CreateCoreWebView2ControllerAsync(mine);
                if (window != mine)                                       // closed again meanwhile
                {
                    made.Close();
                    return;
                }
                browser = made;
                Prepare(window, browser);
                browser.CoreWebView2.NewWindowRequested += Elsewhere;
                browser.CoreWebView2.WindowCloseRequested += delegate { Native.PostMessageW(mine, Native.Closing, IntPtr.Zero, IntPtr.Zero); };
                link.NewWindow = browser.CoreWebView2;
            }
            catch (Exception error)                                       // the page sees that no window came; the game goes on
            {
                Debug.WriteLine(error);
                Close();
            }
            finally
            {
                later.Complete();
            }
        }

        IntPtr Make()
        {
            IntPtr program = Native.GetModuleHandleW(null);
            string name = Game.Program + word;
            if (!known.ContainsKey(name))
            {
                Native.Kind made = new Native.Kind();
                made.Size = (uint)Marshal.SizeOf(typeof(Native.Kind));
                made.Procedure = answers;
                made.Program = program;
                made.Icon = Native.LoadIconW(program, new IntPtr(32512));
                made.Cursor = Native.LoadCursorW(IntPtr.Zero, new IntPtr(32512));
                made.Background = Native.CreateSolidBrush(ColorTranslator.ToWin32(Night));
                made.Name = name;
                if (Native.RegisterClassExW(ref made) == 0) throw new System.ComponentModel.Win32Exception();
                known[name] = true;
            }
            IntPtr there = Native.CreateWindowExW(0, name, Game.Name + " " + word, Frame | ClipChildren, 0, 0, LeastSize, LeastSize, IntPtr.Zero, IntPtr.Zero, program, IntPtr.Zero);
            if (there == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
            int dark = 1;
            Native.DwmSetWindowAttribute(there, 20, ref dark, 4);
            return there;
        }

        bool Exact { get { return asked[2] == "dots"; } }


        void Place()
        {
            int wide = Exact ? int.Parse(asked[3], CultureInfo.InvariantCulture) : Pixels(asked[3]), high = Exact ? int.Parse(asked[4], CultureInfo.InvariantCulture) : Pixels(asked[4]), left = 0, top = 0;
            Native.Box box = new Native.Box();                            // the size of the picture itself: the window around it comes on top
            box.Right = wide;
            box.Bottom = high;
            Native.AdjustWindowRectEx(ref box, Frame, false, 0);
            wide = box.Right - box.Left;
            high = box.Bottom - box.Top;
            uint how = Native.Asleep;
            bool there = Native.IsWindowVisible(window);
            if (there && (Native.IsIconic(window) || Native.IsZoomed(window))) Native.ShowWindow(window, 4);
            if (asked.Length > 6)
            {
                left = Pixels(asked[5]);
                top = Pixels(asked[6]);
            }
            else if (there) how |= Native.SamePlace;
            else                                                          // the first time: at the edge of the screen the game is on
            {
                Native.Box free = Native.ScreenOf(Native.MonitorFromWindow(handle, 2)).Free;
                left = kind == "wide" ? free.Left + Beside : Math.Max(free.Left, free.Right - wide - Beside);
                top = free.Top + Beside;
            }
            Native.SetWindowPos(window, filled || Exact ? handle : IntPtr.Zero, left, top, wide, high, there ? how | Native.SameOrder : how | Native.Shown);      // shown in the same call: ShowWindow would lift it over the game again. One as big as the stream would cover the game, and so would any over a game that fills the screen: they belong behind it
            Inform();
        }

        void Inform()
        {
            Native.Box box;
            if (dragged || window == IntPtr.Zero || Native.IsIconic(window) || !Native.IsWindowVisible(window) || !Native.GetWindowRect(window, out box)) return;
            string line = string.Join(" ", "picture", kind, Number(box.Left), Number(box.Top), Number(box.Right - box.Left), Number(box.Bottom - box.Top));
            if (line != told) Say(told = line);
        }

        void Close()
        {
            if (window == IntPtr.Zero) return;
            Inform();
            IntPtr mine = window;
            CoreWebView2Controller old = browser;
            window = IntPtr.Zero;
            browser = null;
            told = "";
            Native.ShowWindow(mine, 0);
            try { if (old != null) old.Close(); }
            catch (Exception error) { Debug.WriteLine(error); }
            finally { Native.DestroyWindow(mine); }
        }

        static IntPtr Hear(IntPtr window, uint message, IntPtr first, IntPtr second)
        {
            try
            {
                Picture picture = null;
                foreach (Picture one in all.Values)
                    if (one.window == window) picture = one;
                if (picture == null || window == IntPtr.Zero) return Native.DefWindowProcW(window, message, first, second);
                switch (message)
                {
                    case Native.Closing:
                        picture.Close();
                        return IntPtr.Zero;
                    case Native.Focus:
                        if (picture.browser != null) picture.browser.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);      // its page hands the keys to the game
                        return IntPtr.Zero;
                    case Native.Limits:
                        IntPtr answer = Native.DefWindowProcW(window, message, first, second);
                        if (picture.Exact)                                // ptMaxTrackSize: also bigger than the screen
                        {
                            Marshal.WriteInt32(second, 32, 16000);
                            Marshal.WriteInt32(second, 36, 16000);
                        }
                        return answer;
                    case Native.MoveBegins:
                        picture.dragged = true;
                        break;
                    case Native.MoveEnds:
                        picture.dragged = false;
                        picture.Inform();
                        break;
                    case Native.Changed:
                        IntPtr done = Native.DefWindowProcW(window, message, first, second);
                        if (picture.browser != null)
                        {
                            Fit(window, picture.browser);
                            picture.browser.NotifyParentWindowPositionChanged();
                        }
                        picture.Inform();
                        return done;
                }
            }
            catch (Exception error)
            {
                Debug.WriteLine(error);
            }
            return Native.DefWindowProcW(window, message, first, second);
        }
    }

    // ── The stream bar over the game ────────────────────────────────────────

    /// What only the streamer sees while she plays (tiknova/cockpit.py): two small see-through windows over the game, one with the strip, the
    /// match and the gifts at the upper edge, one with the chat at the bottom right. Three things keep them out of the stream, each enough for
    /// one way of capturing. They are not in the window of the game, so a capture of it has nothing to show. They are tool windows with an owner
    /// and a name of their own, so no program offers them. And Windows leaves them out of every copy of the screen: that is the mark. It is set
    /// before a window is shown and read back, before and after. Where Windows does not say yes there is no bar: an older one would paint a
    /// black box into the stream instead. Clicks go through to the game, and they never take the keys.
    sealed class Bar
    {
        const int Popup = unchecked((int)0x80000000), Tool = 0x00000080, NeverActive = 0x08000000, Through = 0x00000020, Layered = 0x00080000;
        const uint Unseen = 0x11, LeastBuild = 19041;                     // WDA_EXCLUDEFROMCAPTURE, and the first Windows that knows it (Windows 10, version 2004)
        static readonly Native.Procedure answers = Hear;
        static readonly Bar top = new Bar(), chat = new Bar();
        static readonly Bar[] both = new Bar[] { top, chat };
        static bool known;
#if TRIAL
        /// tests/real_cockpit.py builds this program once more for itself, to try the other ways of making such a window, and to take the mark
        /// off: only then is it proven that a copy of the screen would show the bar without it. The programs people get have none of this.
        static readonly string trial = " " + Environment.GetEnvironmentVariable("TIKNOVA_TRIAL") + " ";
        static readonly bool bare = trial.Contains(" bare "), plates = trial.Contains(" plates "), later = trial.Contains(" later "), first = trial.Contains(" first "), untold = trial.Contains(" untold ");
#endif
        string wanted = "", address = "";
        IntPtr window;
        CoreWebView2Controller browser;
        bool ready;                                                       // its page is there

        /// Does the bar lie over the game?
        public static bool Shown { get { return top.window != IntPtr.Zero && top.ready; } }

        /// How much the pages of the bar are enlarged. They were drawn for a game of 1600 x 900 and grow with it, like the writing in the game itself.
        /// In a picture less wide than that they go by its width, or the match would lie over the panels at the sides. Never wider than the game.
        public static double Size(int wide, int high)
        {
            return Math.Min(Math.Max(.75, Math.Min(high / 900.0, wide > high ? wide / 1600.0 : high / 900.0)), (wide - 16) / 600.0);
        }

        /// Left, top, width and height in the picture of the game, in dots of the screen. Nothing for a chat that would have no room.
        public static int[] Where(int wide, int high, bool chatting)
        {
            double size = Size(wide, high);
            if (!chatting) return new int[] { (int)((wide - 600 * size) / 2), 0, (int)(600 * size + .99), (int)(220 * size + .99) };
            if (high < 420 || wide < 700) return new int[] { };
            return new int[] { (int)(wide - 367 * size), (int)(high - 258 * size), (int)(336 * size + .99), (int)(200 * size + .99) };
        }

        /// What TikNova wants: an address for each of the two, or none.
        public static void Ask(string above, string beside)
        {
            top.wanted = above;
            chat.wanted = beside;
            Settle();
        }

        /// As soon as there is an engine, and whenever TikNova wants something else.
        public static void Settle()
        {
            if (engine == null || gone) return;
            foreach (Bar one in both)
            {
                if (one.wanted == one.address) continue;
                one.Close();
                if (one.wanted != "") one.Open();
            }
            Inform();
        }

        public static void PlaceAll()
        {
            foreach (Bar one in both)
            {
                try { one.Place(); }
                catch (Exception error) { turns.Post(Refuse, Why(error)); }
            }
        }

        public static void CloseAll()
        {
            foreach (Bar one in both) one.Close();
        }

        /// Without the mark, or with a fault in one of them, there is no bar at all. The game goes on.
        static void Refuse(object why)
        {
            if (gone || top.wanted == "" && chat.wanted == "") return;    // already said
            top.wanted = chat.wanted = "";
            CloseAll();
            Say("bar refused " + why);
            Inform();
        }

        /// Take the window out of every copy of the screen. True only when Windows says afterwards that it is.
        static bool Hide(IntPtr window)
        {
#if TRIAL
            if (bare) return true;
#endif
            uint mark;
            if (Native.GetWindowDisplayAffinity(window, out mark) && mark == Unseen) return true;
            return Native.SetWindowDisplayAffinity(window, Unseen) && Native.GetWindowDisplayAffinity(window, out mark) && mark == Unseen;
        }

        async void Open()
        {
            IntPtr mine = IntPtr.Zero;
            try
            {
                address = wanted;
                Native.Edition edition = new Native.Edition();
                edition.Size = (uint)Marshal.SizeOf(typeof(Native.Edition));
                if (Native.RtlGetVersion(ref edition) != 0 || edition.Build < LeastBuild)
                {
                    turns.Post(Refuse, "old");
                    return;
                }
                Native.DisableProcessWindowsGhosting();                   // should the game hang, Windows would lay a copy of its windows over them, and the copy of the bar has no mark
                mine = window = Make();
                if (!Hide(mine))
                {
                    turns.Post(Refuse, "mark");
                    return;
                }
                Native.SetLayeredWindowAttributes(mine, 0, 255, 2);       // such a window stays invisible until this has been said once
#if TRIAL
                if (first)                                                // shown while there is nothing in it
                {
                    ready = true;
                    Place();
                    ready = false;
                }
#endif
                CoreWebView2Controller made = await engine.CreateCoreWebView2ControllerAsync(mine);
                if (window != mine)                                       // closed again meanwhile
                {
                    made.Close();
                    return;
                }
                browser = made;
#if TRIAL
                if (later)
                {
                    Native.SetWindowLongPtrW(mine, -20, new IntPtr(Native.GetWindowLongPtrW(mine, -20).ToInt64() | (long)(Through | Layered)));
                    Native.SetLayeredWindowAttributes(mine, 0, 255, 2);
                }
#endif
                Furnish(mine);
                Place();
                browser.CoreWebView2.Navigate(address);
            }
            catch (Exception error)
            {
                Debug.WriteLine(error);
                if (window == mine) turns.Post(Refuse, Why(error));       // else it was closed again meanwhile, and that is what the engine complains about
            }
        }

        /// See-through: Windows is told to mix the whole window with what is behind it, and what nobody paints is black with nothing in it.
        /// Clicks go through it to the game. A window that is only switched off would swallow them, so there is no such one in its place.
        IntPtr Make()
        {
            IntPtr program = Native.GetModuleHandleW(null);
            string name = Game.Program + "Bar";
            if (!known)
            {
                Native.Kind made = new Native.Kind();
                made.Size = (uint)Marshal.SizeOf(typeof(Native.Kind));
                made.Procedure = answers;
                made.Program = program;
                made.Cursor = Native.LoadCursorW(IntPtr.Zero, new IntPtr(32512));
                made.Background = Native.CreateSolidBrush(0);
                made.Name = name;
                if (Native.RegisterClassExW(ref made) == 0) throw new System.ComponentModel.Win32Exception();
                known = true;
            }
            int more = Tool | NeverActive | Through | Layered, style = Popup | ClipChildren;
#if TRIAL
            if (later) more = Tool | NeverActive;
#endif
            IntPtr there = Native.CreateWindowExW(more, name, Game.Name + " Bar", style, 0, 0, 1, 1, handle, IntPtr.Zero, program, IntPtr.Zero);
            if (there == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
#if TRIAL
            if (plates) return there;
#endif
            Native.Behind how = new Native.Behind();
            how.Which = 3;                                                // both of what follows counts
            how.On = true;
            how.Where = Native.CreateRectRgn(0, 0, -1, -1);               // nowhere blurred
            int fault = Native.DwmEnableBlurBehindWindow(there, ref how);
            Native.DeleteObject(how.Where);
            if (fault < 0) Native.DestroyWindow(there);
            Marshal.ThrowExceptionForHR(fault);
            return there;
        }

        /// The engine is told whether its window can be seen. Made in a hidden window it draws nothing, and it goes on like that when the window is
        /// shown, whatever moves in the page: tried on a real Windows (tests/real_cockpit.py, the ways "untold").
        void Seen(IntPtr mine)
        {
#if TRIAL
            if (untold) return;
#endif
            bool now = Native.IsWindowVisible(mine);
            if (browser.IsVisible != now) browser.IsVisible = now;
        }

        /// It shows this one page and does nothing else, and its engine opens no window of its own: that one would have no mark.
        void Furnish(IntPtr mine)
        {
            browser.DefaultBackgroundColor = Color.Transparent;
#if TRIAL
            if (plates) browser.DefaultBackgroundColor = Color.FromArgb(255, 30, 23, 27);
#endif
            Fit(mine, browser);
            Seen(mine);
            browser.ShouldDetectMonitorScaleChanges = false;              // enlarged by Place alone
            CoreWebView2 page = browser.CoreWebView2;
            CoreWebView2Settings settings = page.Settings;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreDefaultScriptDialogsEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsBuiltInErrorPageEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = false;
            string own = address;
            page.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs way) { way.Cancel = !way.Uri.StartsWith(own, StringComparison.OrdinalIgnoreCase); };
            page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs link) { link.Handled = true; };
            page.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs file) { file.Cancel = true; };
            page.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs way)
            {
                if (window != mine) return;
                if (way.IsSuccess) Loaded();
                else turns.Post(Refuse, "its page did not load: " + way.WebErrorStatus);
            };
            page.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs what)
            {
                if (window == mine && what.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) turns.Post(Refuse, "its page has ended");
            };
        }

        void Loaded()
        {
            if (ready) return;                                            // it has only loaded itself again
            ready = true;
            Place();
            foreach (Bar one in both)
                if (one.wanted != "" && !one.ready) return;
            Say("bar on");
            Inform();
        }

        void Place()
        {
            if (window == IntPtr.Zero) return;
            Native.Box inside;
            Point corner = new Point(0, 0);
            int[] where = new int[0];
            if (!Native.IsIconic(handle) && Native.IsWindowVisible(handle) && Native.GetClientRect(handle, out inside) && inside.Right > 0 && Native.ClientToScreen(handle, ref corner))
            {
                where = Where(inside.Right, inside.Bottom, this == chat);
                double size = Size(inside.Right, inside.Bottom);
                if (browser != null && Math.Abs(browser.RasterizationScale - size) > .001) browser.RasterizationScale = size;      // not ZoomFactor: the engine keeps one for each site, and the game is on the same
            }
            bool there = Native.IsWindowVisible(window);
            if (where.Length == 0)
            {
                if (there) Native.ShowWindow(window, 0);
                return;
            }
            uint how = ready && !there ? Native.Asleep | Native.Shown : Native.Asleep;
            IntPtr above = Native.GetWindow(handle, 3);                   // just over the game, not over what covers the game
            while (above != IntPtr.Zero && (above == top.window || above == chat.window))
            {
                if (above == window) how |= Native.SameOrder;             // it is already there
                above = Native.GetWindow(above, 3);
            }
            Native.SetWindowPos(window, above, corner.X + where[0], corner.Y + where[1], where[2], where[3], how);
#if TRIAL
            if (plates) Native.SetWindowRgn(window, Native.CreateRectRgn(where[2] / 4, where[3] / 4, where[2] * 3 / 4, where[3] * 3 / 4), true);
#endif
        }

        void Close()
        {
            IntPtr mine = window;
            CoreWebView2Controller old = browser;
            window = IntPtr.Zero;
            browser = null;
            ready = false;
            address = "";
            if (mine == IntPtr.Zero) return;
            Native.ShowWindow(mine, 0);
            try { if (old != null) old.Close(); }
            catch (Exception error) { Debug.WriteLine(error); }
            finally { Native.DestroyWindow(mine); }
        }

        static IntPtr Hear(IntPtr window, uint message, IntPtr first, IntPtr second)
        {
            try
            {
                Bar bar = window == IntPtr.Zero ? null : window == top.window ? top : window == chat.window ? chat : null;
                if (message == Native.Clicked) return new IntPtr(3);      // not even the window comes to the front
                if (bar != null && message == Native.Closing) return IntPtr.Zero;
                if (bar != null && message == Native.Changed)
                {
                    IntPtr done = Native.DefWindowProcW(window, message, first, second);
                    if (Native.IsWindowVisible(window) && !Hide(window))  // Windows shows it by itself as well, when the game is no longer minimised
                    {
                        Native.ShowWindow(window, 0);
                        turns.Post(Refuse, "mark");
                        return done;
                    }
                    if (bar.browser != null)
                    {
                        Fit(window, bar.browser);
                        bar.Seen(window);
                        bar.browser.NotifyParentWindowPositionChanged();
                    }
                    return done;
                }
            }
            catch (Exception error)
            {
                Debug.WriteLine(error);
            }
            return Native.DefWindowProcW(window, message, first, second);
        }
    }

    // ── What TikNova says ───────────────────────────────────────────────────

    static void Listen()
    {
        StreamReader input = new StreamReader(Console.OpenStandardInput());
        try
        {
            string line;
            while ((line = input.ReadLine()) != null) turns.Post(Obey, line);
        }
        catch (IOException) { }
        turns.Post(Obey, "close");
        EndSoon();
    }

    /// The program ends by itself as soon as its window is gone. This is for an engine that does not come back from closing.
    static void EndSoon()
    {
        Thread waiting = new Thread(delegate() { Thread.Sleep(5000); Environment.Exit(code); });
        waiting.IsBackground = true;
        waiting.Start();
    }

    static void Obey(object line)
    {
        string[] words = ((string)line).Split(' ');
        if (gone) return;
        if (words[0] == "close") Close();
        else if (words[0] == "fill") Fill();
        else if (words[0] == "front")
        {
            if (Native.IsIconic(handle)) Native.ShowWindow(handle, 9);
            Native.SetForegroundWindow(handle);
        }
        else if (words[0] == "picture" && words.Length >= 5) Picture.Belongs(words);
        else if (words[0] == "bar" && words.Length >= 2) Bar.Ask(words[1] == "none" ? "" : words[1], words.Length < 3 || words[2] == "-" ? "" : words[2]);
        else if (words[0] == "keys" && words.Length == 4)
        {
            eight = words[1] == "1";
            nine = words[2] == "1";
            button = words[3] == "1";
            held = held && nine;
            Inform();
        }
        else if (words[0] == "drive" && words.Length == 2)
        {
            lent = words[1] == "1";
            Inform();
        }
        else if (words[0] == "give" && words.Length == 2)
        {
            if (Native.GetForegroundWindow() == handle) Native.SetForegroundWindow(new IntPtr(long.Parse(words[1], CultureInfo.InvariantCulture)));
        }
        else if (words[0] == "levels") Pass("levels");
        else if (words[0] == "size" && words.Length == 3)
        {
            if (filled) Fill();
            if (Native.IsIconic(handle) || Native.IsZoomed(handle)) Native.ShowWindow(handle, 9);
            Native.SetWindowPos(handle, IntPtr.Zero, 0, 0, Pixels(words[1]), Pixels(words[2]), Native.SamePlace | Native.SameOrder | Native.Asleep);
        }
    }

    /// Work for the thread of the window, in the order it comes.
    sealed class Turns : SynchronizationContext
    {
        readonly Queue<KeyValuePair<SendOrPostCallback, object>> waiting = new Queue<KeyValuePair<SendOrPostCallback, object>>();

        public override void Post(SendOrPostCallback work, object with)
        {
            lock (waiting) waiting.Enqueue(new KeyValuePair<SendOrPostCallback, object>(work, with));
            Native.PostMessageW(handle, Native.Turn, IntPtr.Zero, IntPtr.Zero);
        }

        public override SynchronizationContext CreateCopy()
        {
            return this;
        }

        public void Run()
        {
            while (true)
            {
                KeyValuePair<SendOrPostCallback, object> next;
                lock (waiting)
                {
                    if (waiting.Count == 0) return;
                    next = waiting.Dequeue();
                }
                next.Key(next.Value);
            }
        }
    }
}

/// What is needed of Windows. Not called Windows: a part of .NET is, and the compiler takes offence.
static class Native
{
    public const uint Destroyed = 0x0002, Activated = 0x0006, Focus = 0x0007, Closing = 0x0010, Clicked = 0x0021, Limits = 0x0024, Changed = 0x0047, MoveBegins = 0x0231, MoveEnds = 0x0232, Turn = 0x8000;
    public const uint SameSize = 0x0001, SamePlace = 0x0002, SameOrder = 0x0004, Asleep = 0x0010, NewFrame = 0x0020, Shown = 0x0040;

    public delegate IntPtr Procedure(IntPtr window, uint message, IntPtr first, IntPtr second);

    [StructLayout(LayoutKind.Sequential)]
    public struct Box { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct Kind
    {
        public uint Size, Style;
        public Procedure Procedure;
        public int More, MoreOfWindow;
        public IntPtr Program, Icon, Cursor, Background;
        public string Menu, Name;
        public IntPtr SmallIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Message
    {
        public IntPtr Window;
        public uint Number;
        public IntPtr First, Second;
        public uint Time;
        public Point Mouse;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Placement
    {
        public uint Size, Flags, Show;
        public Point Least, Most;
        public Box Normal;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Screen
    {
        public uint Size;
        public Box All, Free;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct Edition
    {
        public uint Size, Major, Minor, Build, Platform;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Pack;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Behind { public uint Which; public bool On; public IntPtr Where; public bool Maximised; }

    /// Is a key held down at this moment?
    public static bool Down(int key)
    {
        return GetAsyncKeyState(key) < 0;
    }

    public static Screen ScreenOf(IntPtr monitor)
    {
        Screen screen = new Screen();
        screen.Size = (uint)Marshal.SizeOf(typeof(Screen));
        GetMonitorInfoW(monitor, ref screen);
        return screen;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string name);
    [DllImport("ntdll.dll")] public static extern int RtlGetVersion(ref Edition edition);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateSolidBrush(int colour);
    [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr thing);
    [DllImport("dwmapi.dll")] public static extern int DwmEnableBlurBehindWindow(IntPtr window, ref Behind how);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
    [DllImport("user32.dll")] public static extern bool AdjustWindowRectEx(ref Box box, int style, bool menu, int more);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int process);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref Point place);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern ushort RegisterClassExW(ref Kind kind);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateWindowExW(int more, string kind, string title, int style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr program, IntPtr with);
    [DllImport("user32.dll")] public static extern IntPtr DefWindowProcW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern void DisableProcessWindowsGhosting();
    [DllImport("user32.dll")] public static extern IntPtr DispatchMessageW(ref Message message);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window, out Box box);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point place);
    [DllImport("user32.dll")] public static extern int GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern int GetMessageW(out Message message, IntPtr window, uint from, uint to);
    [DllImport("user32.dll")] public static extern bool GetMonitorInfoW(IntPtr monitor, ref Screen screen);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr window, uint which);
    [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr window, out uint mark);
    [DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtrW(IntPtr window, int what);
    [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr window, ref Placement placement);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Box box);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr LoadCursorW(IntPtr program, IntPtr number);
    [DllImport("user32.dll")] public static extern IntPtr LoadIconW(IntPtr program, IntPtr number);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(Point place, uint otherwise);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr window, uint otherwise);
    [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern void PostQuitMessage(int code);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool SetLayeredWindowAttributes(IntPtr window, int key, byte opacity, uint which);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr window, uint mark);
    [DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtrW(IntPtr window, int what, IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr window, ref Placement placement);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr behind, int x, int y, int width, int height, uint how);
#if TRIAL
    [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr window, IntPtr region, bool draw);
#endif
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
    [DllImport("user32.dll")] public static extern bool TranslateMessage(ref Message message);
}
