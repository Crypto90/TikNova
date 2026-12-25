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
//   it says:     place <x> <y> <width> <height> | ready | failed <why> | closed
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
        EndSoon();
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
                        Fit();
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

    static void Fit()
    {
        Native.Box box;
        if (Native.IsIconic(handle) || !Native.GetClientRect(handle, out box)) return;
        Rectangle size = new Rectangle(0, 0, box.Right, box.Bottom);
        if (controller.Bounds != size) controller.Bounds = size;
    }

    static async void Browse(string address, string folder)
    {
        try
        {
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions("--disable-features=ElasticOverscroll");
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, folder, options);
            CoreWebView2Controller made = await environment.CreateCoreWebView2ControllerAsync(handle);
            if (gone)                                                     // closed again meanwhile
            {
                made.Close();
                return;
            }
            controller = made;
            controller.DefaultBackgroundColor = Night;
            Fit();
            controller.AcceleratorKeyPressed += delegate(object sender, CoreWebView2AcceleratorKeyPressedEventArgs key)
            {
                if (key.KeyEventKind != CoreWebView2KeyEventKind.SystemKeyDown || key.VirtualKey != 0x73) return;      // Alt+F4
                key.Handled = true;
                Native.PostMessageW(handle, Native.Closing, IntPtr.Zero, IntPtr.Zero);
            };
            CoreWebView2 page = controller.CoreWebView2;                  // set up like the window of the dashboard
            page.Settings.AreBrowserAcceleratorKeysEnabled = false;
            page.Settings.AreDefaultContextMenusEnabled = false;
            page.Settings.AreDevToolsEnabled = false;
            page.Settings.IsStatusBarEnabled = false;
            page.Settings.IsSwipeNavigationEnabled = false;
            page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs link)
            {
                link.Handled = true;
                if (!link.Uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !link.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return;
                try { Process.Start(link.Uri); }                          // in the browser of the streamer
                catch (Exception error) { Debug.WriteLine(error); }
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
    public const uint SameSize = 0x0001, SamePlace = 0x0002, SameOrder = 0x0004, Asleep = 0x0010, NewFrame = 0x0020;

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
