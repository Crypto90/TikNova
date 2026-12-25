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
//   it says:     place <x> <y> <width> <height> | ready | failed <why> | closed
//                picture <kind> <x> <y> <width> <height>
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
    static bool filled, moving, gone;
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
        Say("failed " + (error.GetType().Name + ": " + error.Message).Replace('\r', ' ').Replace('\n', ' '));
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
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, folder, options);
            CoreWebView2Controller made = await environment.CreateCoreWebView2ControllerAsync(handle);
            if (gone)                                                     // closed again meanwhile
            {
                made.Close();
                return;
            }
            controller = made;
            Prepare(handle, controller);
            CoreWebView2 page = controller.CoreWebView2;
            string own = new Uri(address).GetLeftPart(UriPartial.Authority) + "/";
            page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs link)
            {
                Picture picture = link.Uri.StartsWith(own, StringComparison.OrdinalIgnoreCase) ? Picture.Asked(link.Uri) : null;
                if (picture == null) Elsewhere(sender, link);
                else picture.Open(environment, link);
            };
            page.Navigate(address);
            if (Native.GetForegroundWindow() == handle) controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
            Say("ready");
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
    public const uint Destroyed = 0x0002, Focus = 0x0007, Closing = 0x0010, Limits = 0x0024, Changed = 0x0047, MoveBegins = 0x0231, MoveEnds = 0x0232, Turn = 0x8000;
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

    public static Screen ScreenOf(IntPtr monitor)
    {
        Screen screen = new Screen();
        screen.Size = (uint)Marshal.SizeOf(typeof(Screen));
        GetMonitorInfoW(monitor, ref screen);
        return screen;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string name);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateSolidBrush(int colour);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
    [DllImport("user32.dll")] public static extern bool AdjustWindowRectEx(ref Box box, int style, bool menu, int more);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern ushort RegisterClassExW(ref Kind kind);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateWindowExW(int more, string kind, string title, int style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr program, IntPtr with);
    [DllImport("user32.dll")] public static extern IntPtr DefWindowProcW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr DispatchMessageW(ref Message message);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window, out Box box);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point place);
    [DllImport("user32.dll")] public static extern int GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern int GetMessageW(out Message message, IntPtr window, uint from, uint to);
    [DllImport("user32.dll")] public static extern bool GetMonitorInfoW(IntPtr monitor, ref Screen screen);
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
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtrW(IntPtr window, int what, IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr window, ref Placement placement);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr behind, int x, int y, int width, int height, uint how);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
    [DllImport("user32.dll")] public static extern bool TranslateMessage(ref Message message);
}
