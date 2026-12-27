// The preview of the Live page on Windows, and the switch to LIVE Studio or OBS and back, as a program of its own.
//
// TikNova starts it (tiknova/previewwindow.py) and talks to it in lines:
//   TikNovaPreview.exe <number of TikNova's window> <folder of the browser> <the only place its browser may go to>
//   it is told:  show none | show studio | show page <address>      what the picture is
//                place <x> <y> <width> <height> | hide               where it belongs, as shares of the inside of TikNova's window
//                out [<x> <y> <width> <height>] | in                 into a window of its own, back over the card
//                next | keep                                         this window of LIVE Studio is not the right one; it is, so stay with it
//                zoom <factor>                                       how large TikTok's page is drawn
//                word back <text> | word note <text>                 the button on the sign; what stands in the window of its own without a picture
//                key 0 | key 1                                       whether F9 may be used
//                home <window>                                       where the way back leads: a game, or 0 for TikNova
//                go studio | go obs | back                           the switch
//                veil 1 | veil 0                                     the control panel lies beside a game: no window of this program may be in a recording
//                game <window> <x> <y> <width> <height> | game none  the picture of that game in the control panel, and where it belongs
//                word drives <text> | word play <text> | word panel <key>      what stands on it, and the key that leads back to the game
//                ping <number> | close                               (the end of the input means that TikNova has ended)
//   it says:     ready | failed <why> | pong <number> | log <text> | fault <text>
//                program <studio or obs> <0 gone, 1 there, 2 minimised>
//                source missing <how many are not the right one> | source minimized | source failed <code>
//                source on <how many windows it may be> <1 if the streamer said that it is the right one>
//                page loading | page on | page failed <code>
//                seen moving | seen still | seen black | seen anew      (anew: another picture, what was said of the last one is over)
//                went front | went behind | went refused | went gone | went minimized | went back | went stayed
//                key 1 | key 0 <code> | pressed | box <x> <y> <width> <height> | closed | zoomed <factor>
//                veiled 1 | veiled 0 | pressed F8 | game on | game missing | game failed <why>
//
// Who does what: the first thread owns every window, the browser, the picture and F9, and does nothing that waits. "Watch" looks once a second
// which programs run and whether the picture moves. "Listen" reads the lines and hands them to the first thread. Every switch has a thread of its
// own, because it waits until a window has really come to the front.
//
// What it never does: minimise a window, press a key or a button in another program, read anything of TikTok's page, keep a picture. The one
// thing it changes in a window that is not its own is a mark in the style of TikNova's window, see Cover.
//
// Written for the compiler every Windows brings along, which knows C# up to version 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Web.WebView2.Core;

[assembly: AssemblyTitle(Game.Name)]
[assembly: AssemblyProduct(Game.Name)]
[assembly: AssemblyDescription("The preview on the Live page of TikNova")]
[assembly: AssemblyCompany("TikNova")]
[assembly: AssemblyVersion(Game.Version)]
[assembly: AssemblyFileVersion(Game.Version)]

static class PreviewWindow
{
    public static readonly Color Night = Color.FromArgb(255, 5, 9, 23);   // like the pages, so nothing flashes
    static readonly Native.Procedure procedure = Answer;                 // kept, or it would be tidied away while Windows still calls it
    static readonly Native.Happened follow = Followed;
    static readonly Turns turns = new Turns();
    static readonly object speaking = new object();
    static readonly Dictionary<string, string> noted = new Dictionary<string, string>();
    static StreamWriter output;
    static IntPtr hook;
    static int code;
    public static volatile bool Gone;
    public static volatile IntPtr TikNova;                               // its window
    public static volatile uint Process;                                 // and its process

    [STAThread]
    static int Main(string[] given)
    {
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.AutoFlush = true;
        try
        {
            Native.SetProcessDPIAware();                                  // like TikNova, so both count in the same dots
            if (given.Length < 3) throw new ArgumentException("TikNova starts this program and says which window it belongs to");
            IntPtr window = new IntPtr(long.Parse(given[0], CultureInfo.InvariantCulture));
            uint process;
            uint thread = Native.GetWindowThreadProcessId(window, out process);
            if (thread == 0) throw new ArgumentException("the window it belongs to is not there");
            TikNova = window;
            Process = process;
            SynchronizationContext.SetSynchronizationContext(turns);      // what is awaited goes on in the thread of the windows
            Page.Folder = given[1];
            Page.Origin = new Uri(given[2]);
            Register();
            Surface.Open();
            hook = Native.SetWinEventHook(0x800B, 0x800B, IntPtr.Zero, follow, process, thread, 0);      // EVENT_OBJECT_LOCATIONCHANGE, told to this thread
            if (hook == IntPtr.Zero) Fault("hook", "TikNova's window cannot be followed by event, only four times a second");
            if (Native.SetTimer(Surface.Card, new IntPtr(1), 250, IntPtr.Zero) == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
            Computer.Tell();
            Start(Listen);
            Start(Watch);
            Native.Message message;
            while (Native.GetMessageW(out message, IntPtr.Zero, 0, 0) > 0)
            {
                Native.TranslateMessage(ref message);
                Native.DispatchMessageW(ref message);
            }
        }
        catch (Exception error)
        {
            code = 3;
            Say("failed " + InOneLine(error));
        }
        Gone = true;
        return code;
    }

    static Thread Start(ThreadStart work)
    {
        Thread thread = new Thread(work);
        thread.IsBackground = true;
        thread.Start();
        return thread;
    }

    // ── What is said ────────────────────────────────────────────────────────

    public static void Say(string line)
    {
        lock (speaking)
        {
            try { output.WriteLine(line); }
            catch (IOException) { }                                       // TikNova has ended
            catch (ObjectDisposedException) { }
        }
    }

    /// For TikNova's log, only if it is something else than the last time about this.
    public static void Log(string about, string text)
    {
        if (IsNew(about, text)) Say("log " + text);
    }

    public static void Fault(string about, string text)
    {
        if (IsNew(about, text)) Say("fault " + text);
    }

    static bool IsNew(string about, string text)
    {
        lock (noted)
        {
            string before;
            if (noted.TryGetValue(about, out before) && before == text) return false;
            noted[about] = text;
            return true;
        }
    }

    public static string InOneLine(Exception error)
    {
        return (error.GetType().Name + ": " + error.Message).Replace('\r', ' ').Replace('\n', ' ');
    }

    public static string Code(int result)
    {
        return "0x" + result.ToString("X8", CultureInfo.InvariantCulture);
    }

    // ── The windows ─────────────────────────────────────────────────────────

    static void Register()
    {
        IntPtr program = Native.GetModuleHandleW(null);
        Native.Kind kind = new Native.Kind();
        kind.Size = (uint)Marshal.SizeOf(typeof(Native.Kind));
        kind.Style = 3;                                                   // CS_HREDRAW, CS_VREDRAW: the text in the middle is drawn anew when the size changes
        kind.Procedure = procedure;
        kind.Program = program;
        kind.Icon = Native.LoadIconW(program, new IntPtr(32512));        // the number the compiler gives to the program's own
        kind.Cursor = Native.LoadCursorW(IntPtr.Zero, new IntPtr(32512));
        kind.Background = Native.CreateSolidBrush(ColorTranslator.ToWin32(Night));
        kind.Name = Game.Program;
        if (Native.RegisterClassExW(ref kind) == 0) throw new System.ComponentModel.Win32Exception();
    }

    public static IntPtr Make(int more, int style, IntPtr owner)
    {
        IntPtr made = Native.CreateWindowExW(more, Game.Program, Game.Name, style, 0, 0, 10, 10, owner, IntPtr.Zero, Native.GetModuleHandleW(null), IntPtr.Zero);
        if (made == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
        return made;
    }

    static void Followed(IntPtr which, uint what, IntPtr window, int part, int child, uint thread, uint time)
    {
        if (window != TikNova || part != 0 || Gone) return;
        try
        {
            Surface.Settle();
            Beside.Settle();
        }
        catch (Exception error) { Fault("follow", InOneLine(error)); }    // must not reach Windows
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
                case Native.Clock:
                    Surface.Settle();
                    Beside.Settle();
                    Away.Look();
                    return IntPtr.Zero;
                case Native.Screens:                                      // another screen, or another size: for the log
                    Computer.Tell();
                    break;
                case Native.Hotkey:
                    Away.Back();
                    return IntPtr.Zero;
                case Native.Pressed:                                      // a key in the window of its own: the keyboard is there and not in the page
                    if ((second.ToInt64() & 0x40000000) != 0) break;      // it is only still held
                    if (first.ToInt64() == 0x78) Away.InOurs();
                    else if (first.ToInt64() == 0x77 && Beside.Hears) Beside.Press();
                    break;
                case Native.Clicked:                                      // WM_MOUSEACTIVATE: a click on a picture of another program leaves the keyboard where it is
                    if (window == Surface.Card && (Veil.On || Surface.Content != "page") || Beside.Is(window)) return new IntPtr(3);
                    break;
                case Native.Pointer:
                    if (!Beside.Is(window)) break;
                    Native.SetCursor(Native.LoadCursorW(IntPtr.Zero, new IntPtr(32649)));      // the hand: a click leads back to the game
                    return new IntPtr(1);
                case Native.LeftUp:
                    if (Way.Is(window)) Away.Back();
                    else if (Beside.Is(window)) Beside.Press();
                    break;
                case Native.Paint:
                    if (Beside.Is(window)) Beside.Write(window);
                    else if (window == Surface.Own) Surface.Write();
                    else break;
                    return IntPtr.Zero;
                case Native.Focus:
                    if (window == Surface.Now) Page.TakeKeys();
                    break;
                case Native.Limits:
                    if (window != Surface.Own) break;
                    IntPtr answer = Native.DefWindowProcW(window, message, first, second);
                    Marshal.WriteInt32(second, 24, 240);                  // ptMinTrackSize, the fourth of five points
                    Marshal.WriteInt32(second, 28, 240);
                    return answer;
                case Native.MoveBegins:
                    Surface.Moving = true;
                    break;
                case Native.MoveEnds:
                    Surface.Moving = false;
                    Surface.Tell();
                    break;
                case Native.Changed:
                    IntPtr done = Native.DefWindowProcW(window, message, first, second);
                    if (window == Surface.Now) Surface.Fit();
                    return done;
                case Native.Closing:                                      // the cross, or Alt and F4
                    if (window == Surface.Own && Surface.Outside)
                    {
                        Surface.In();
                        Say("closed");
                    }
                    else if (window == Surface.Card) Native.PostMessageW(TikNova, Native.Closing, IntPtr.Zero, IntPtr.Zero);
                    return IntPtr.Zero;
                case Native.Destroyed:
                    if (window == Surface.Card)                           // TikNova's window is gone and has taken this one along, or this is the end
                    {
                        Gone = true;
                        EndSoon();
                        Native.PostQuitMessage(0);
                    }
                    return IntPtr.Zero;
            }
        }
        catch (Exception error)                                           // must not reach Windows
        {
            Fault("window " + message.ToString(CultureInfo.InvariantCulture), InOneLine(error));
        }
        return Native.DefWindowProcW(window, message, first, second);
    }

    static void Close()
    {
        if (Gone) return;
        Gone = true;
        EndSoon();                                                        // first: an engine that hangs while it is closed must not keep the program
        if (hook != IntPtr.Zero) Native.UnhookWinEvent(hook);
        Away.End();
        Cover.TakeBackSoon().Join(500);                                   // it waits for TikNova, which may be waiting for this program
        Picture.Drop();
        Page.Close();
        Native.DestroyWindow(Surface.Card);
    }

    // ── What TikNova says ───────────────────────────────────────────────────

    static void Listen()
    {
        StreamReader input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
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
        Start(delegate { Thread.Sleep(5000); Environment.Exit(code); });
    }

    static void Obey(object said)
    {
        string line = (string)said;
        string[] words = line.Split(' ');
        if (Gone) return;
        try
        {
            if (words[0] == "close") Close();
            else if (words[0] == "ping") Say("pong " + words[1]);
            else if (words[0] == "show") Surface.Show(words[1], words.Length > 2 ? words[2] : "");
            else if (words[0] == "place") Surface.Place = Numbers(words);
            else if (words[0] == "hide") Surface.Place = null;
            else if (words[0] == "out") Surface.Out(words.Length > 4 ? Numbers(words) : null);
            else if (words[0] == "in") Surface.In();
            else if (words[0] == "next") Programs.Next();
            else if (words[0] == "keep") Programs.Keep();
            else if (words[0] == "zoom") Page.Zoom = Numbers(words)[0];
            else if (words[0] == "word" && words[1] == "back") Way.Word = line.Substring(10);
            else if (words[0] == "word" && words[1] == "note") Surface.Note = line.Length > 10 ? line.Substring(10) : "";
            else if (words[0] == "word" && words[1] == "drives") Beside.Drives = line.Substring(12);
            else if (words[0] == "word" && words[1] == "play") Beside.Play = line.Substring(10);
            else if (words[0] == "word" && words[1] == "panel") Beside.Key = line.Length > 11 ? line.Substring(11) : "";
            else if (words[0] == "key") Away.KeyAllowed = words[1] == "1";
            else if (words[0] == "veil") Veil.Set(words[1] == "1");
            else if (words[0] == "game") Beside.Show(words);
            else if (words[0] == "home") Away.Home = new IntPtr(long.Parse(words[1], CultureInfo.InvariantCulture));
            else if (words[0] == "go") Away.Go(words[1]);
            else if (words[0] == "back") Away.Back();
            else Fault("line", "TikNova said something unknown: " + words[0]);
        }
        catch (Exception error)
        {
            Fault("line " + words[0], words[0] + ": " + InOneLine(error));
        }
    }

    static double[] Numbers(string[] words)
    {
        double[] numbers = new double[words.Length - 1];
        for (int number = 0; number < numbers.Length; number++) numbers[number] = double.Parse(words[number + 1], CultureInfo.InvariantCulture);
        return numbers;
    }

    // ── The thread that looks around ────────────────────────────────────────

    static readonly AutoResetEvent soon = new AutoResetEvent(false);

    public static void LookSoon()
    {
        soon.Set();
    }

    static void Watch()
    {
        for (int turn = 0; !Gone; turn++)
        {
            try
            {
                if (turn % 5 == 0 || Programs.Wanted) Programs.Look();
            }
            catch (Exception error) { Fault("programs", "looking for LIVE Studio and OBS: " + InOneLine(error)); }
            if (turn == 0) Say("ready");                                  // so TikNova knows what runs before it knows anything else
            try { Eyes.Look(); }
            catch (Exception error) { Fault("eyes", "looking whether the picture moves: " + InOneLine(error)); }
            soon.WaitOne(1000);
        }
    }

    /// Hand something to the thread of the windows.
    public static void Later(SendOrPostCallback work, object with)
    {
        turns.Post(work, with);
    }

    // ── The surface ─────────────────────────────────────────────────────────

    /// What the picture is in: a window without a frame that lies exactly over the card, or one of its own. The one over the card belongs to
    /// TikNova's window ("owner"). So Windows itself keeps it above TikNova and below everything that covers TikNova, and hides it when TikNova is minimised.
    static class Surface
    {
        const int Popup = unchecked((int)0x80000000), ClipChildren = 0x02000000, Overlapped = 0x00CF0000, Tool = 0x80;
        public static volatile IntPtr Card, Own;
        public static volatile bool Outside, Shown;
        public static bool Moving;
        public static volatile string Content = "none";
        static double[] place;
        static string note = "", told = "";
        static Rectangle lies;

        public static IntPtr Now { get { return Outside ? Own : Card; } }

        public static void Open()
        {
            Card = Make(Tool, Popup | ClipChildren, TikNova);
            int small = 3, none = unchecked((int)0xFFFFFFFE);             // DWMWCP_ROUNDSMALL, DWMWA_COLOR_NONE; Windows 10 knows neither, which is no fault
            Native.DwmSetWindowAttribute(Card, 33, ref small, 4);
            Native.DwmSetWindowAttribute(Card, 34, ref none, 4);
        }

        public static double[] Place
        {
            set
            {
                place = value != null && value.Length == 4 ? value : null;
                Settle();
            }
        }

        public static string Note
        {
            set
            {
                note = value;
                if (Own != IntPtr.Zero) Native.InvalidateRect(Own, IntPtr.Zero, true);
            }
        }

        public static void Show(string what, string address)
        {
            if (what != "studio")
            {
                Picture.Drop();
                if (Content == "studio") Cover.TakeBackSoon();
            }
            if (what != "page") Page.Leave();
            Content = what;
            Eyes.Anew();
            if (what == "page") Page.Go(address);
            if (what == "studio") Programs.Anew();
            Settle();
        }

        /// Put it where it belongs. Four times a second, and at every step of TikNova's window.
        public static void Settle()
        {
            if (Gone || Card == IntPtr.Zero) return;
            bool there = Content == "studio" ? Picture.There : Content == "page" && Page.Painted;
            Rectangle belongs = Rectangle.Empty;
            if (Outside || !there || Veil.Refused(Card) || !Spot(place, out belongs))
            {
                if (Native.IsWindowVisible(Card)) Native.ShowWindow(Card, 0);      // what Eyes has found out stands meanwhile: a dialog changes nothing about the picture
                if (!Outside) Shown = false;
            }
            else
            {
                bool seen = Native.IsWindowVisible(Card);
                if (belongs != lies || !seen)
                {
                    lies = belongs;
                    if (!Native.SetWindowPos(Card, IntPtr.Zero, lies.X, lies.Y, lies.Width, lies.Height, Native.SameOrder | Native.Asleep | Native.Shown))
                        Fault("place", "the picture could not be put in its place: " + Marshal.GetLastWin32Error());
                }
                Shown = true;
            }
            Picture.Fit();
        }

        /// Where a part of the inside of TikNova's window is on the screen, given in shares of it. False while there is nothing to lie over.
        public static bool Spot(double[] shares, out Rectangle belongs)
        {
            Native.Box inside;
            belongs = Rectangle.Empty;
            if (shares == null || Native.IsIconic(TikNova) || !Native.IsWindowVisible(TikNova) || !Native.GetClientRect(TikNova, out inside)) return false;
            Point corner = new Point(0, 0);
            Native.ClientToScreen(TikNova, ref corner);
            double wide = inside.Right, high = inside.Bottom;             // rounded inwards: rather a dot of the page than one of the picture beside its place
            int left = (int)Math.Ceiling(shares[0] * wide - .01), top = (int)Math.Ceiling(shares[1] * high - .01);
            belongs = Rectangle.FromLTRB(left, top, Math.Max(left + 1, (int)Math.Floor((shares[0] + shares[2]) * wide + .01)), Math.Max(top + 1, (int)Math.Floor((shares[1] + shares[3]) * high + .01)));
            belongs.Offset(corner);
            return true;
        }

        /// The control panel has opened or closed. Where Windows does not hide the window of its own from recordings, it is away for as long.
        public static void Veiled()
        {
            Veil.Over(Card);
            Veil.Over(Own);
            if (Outside && Native.IsWindowVisible(Own) == Veil.Refused(Own)) Native.ShowWindow(Own, Veil.Refused(Own) ? 0 : 8);
            Settle();
        }

        /// The size has changed, or the place: the picture and the page follow.
        public static void Fit()
        {
            Page.Fit();
            Picture.Fit();
            Tell();
        }

        // The window of its own

        public static void Out(double[] at)
        {
            if (Outside) return;
            if (Own == IntPtr.Zero)
            {
                Own = Make(0, Overlapped | ClipChildren, IntPtr.Zero);
                int dark = 1;
                Native.DwmSetWindowAttribute(Own, 20, ref dark, 4);       // a dark title bar; an older Windows does not know it
                Veil.Over(Own);
            }
            Native.Box free = Native.ScreenOf(Native.MonitorFromWindow(TikNova, 2)).Free;
            int high = (free.Bottom - free.Top) * 7 / 10, wide = high * 9 / 16 + 16;
            Rectangle box = new Rectangle(free.Right - wide - 24, free.Top + 24, wide, high);
            if (at != null && at[2] >= 240 && at[3] >= 240)
            {
                Native.Box before = new Native.Box();
                before.Left = (int)at[0];
                before.Top = (int)at[1];
                before.Right = before.Left + (int)at[2];
                before.Bottom = before.Top + 60;                          // its title bar has to be on a screen that is there, or nobody could move it
                if (Native.MonitorFromRect(ref before, 0) != IntPtr.Zero) box = new Rectangle(before.Left, before.Top, (int)at[2], (int)at[3]);
            }
            Moving = true;                                                // not told while it is on its way
            Native.SetWindowPos(Own, IntPtr.Zero, box.X, box.Y, box.Width, box.Height, Native.SameOrder | Native.Asleep);
            Outside = Shown = true;
            Settle();
            Move();
            if (!Veil.Refused(Own))
            {
                Native.ShowWindow(Own, 1);
                Native.SetForegroundWindow(Own);
            }
            Moving = false;
            Tell();
        }

        public static void In()
        {
            if (!Outside) return;
            Tell();
            Outside = Shown = false;
            Move();
            Native.ShowWindow(Own, 0);
            Settle();
        }

        /// The picture moves over to the other window.
        static void Move()
        {
            Picture.Attach();
            Page.MoveTo(Now);
            Fit();
        }

        public static void Tell()
        {
            Native.Box box;
            if (!Outside || Moving || Native.IsIconic(Own) || Native.IsZoomed(Own) || !Native.IsWindowVisible(Own) || !Native.GetWindowRect(Own, out box)) return;
            string line = string.Format(CultureInfo.InvariantCulture, "{0} {1} {2} {3}", box.Left, box.Top, box.Right - box.Left, box.Bottom - box.Top);
            if (line == told) return;
            told = line;
            Say("box " + line);
        }

        /// What stands in the window of its own while it has no picture.
        public static void Write()
        {
            Native.Painting painting;
            IntPtr paper = Native.BeginPaint(Own, out painting);
            try
            {
                Native.Box box;
                if (note == "" || !Native.GetClientRect(Own, out box)) return;
                float scale = Computer.Scale;
                using (Graphics graphics = Graphics.FromHdc(paper))
                using (Font font = new Font("Segoe UI", 15 * scale, GraphicsUnit.Pixel))
                using (Brush ink = new SolidBrush(Color.FromArgb(190, 203, 224)))
                using (StringFormat middle = new StringFormat())
                {
                    middle.Alignment = middle.LineAlignment = StringAlignment.Center;
                    graphics.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                    graphics.DrawString(note, font, ink, new RectangleF(24 * scale, 0, Math.Max(1, box.Right - 48 * scale), box.Bottom), middle);
                }
            }
            finally { Native.EndPaint(Own, ref painting); }
        }
    }

    // ── The picture of another window ───────────────────────────────────────

    /// The phone preview of LIVE Studio, shown by Windows itself (a "thumbnail" of the desktop window manager): nothing is copied here.
    static class Picture
    {
        static IntPtr number, inside;                                     // of the thumbnail, and the window it is shown in
        static volatile IntPtr source;
        static Size shape;
        static Size room;
        static string said = "";
        static volatile Programs.Choice known;
        public static volatile bool There;
        static readonly object area = new object();
        static Rectangle lies;

        public static IntPtr Source { get { return source; } }

        /// Where in the surface it is.
        public static Rectangle Area
        {
            get { lock (area) return lies; }
            private set { lock (area) lies = value; }
        }

        /// The other thread has looked: this is the window, or there is none.
        public static void Found(object with)
        {
            Programs.Choice choice = (Programs.Choice)with;
            if (Gone || Surface.Content != "studio") return;
            known = choice;
            if (choice.Window == IntPtr.Zero)
            {
                Drop();
                State("source missing " + choice.Left);
            }
            else
            {
                if (choice.Window != source || number == IntPtr.Zero)
                {
                    if (choice.Window != source) Eyes.Anew();
                    source = choice.Window;
                    Attach();
                }
                if (number != IntPtr.Zero) State(choice.Minimised ? "source minimized" : "source on " + choice.Among + (choice.Sure ? " 1" : " 0"));
            }
            Surface.Settle();
        }

        static void State(string line)
        {
            if (line != said) Say(said = line);
        }

        public static void Anew()
        {
            said = "";
        }

        /// Show it in the window that is in use now.
        public static void Attach()
        {
            Free();
            if (source == IntPtr.Zero) return;
            inside = Surface.Now;
            IntPtr made;
            int result = Native.DwmRegisterThumbnail(inside, source, out made);
            Log("thumbnail", "DwmRegisterThumbnail: " + Code(result));
            if (result != 0)
            {
                State("source failed " + Code(result));
                return;
            }
            number = made;
            There = true;
            room = Size.Empty;                                            // measured anew
            Fit();
        }

        /// In the middle, in its own shape: never cut and never stretched.
        public static void Fit()
        {
            if (number == IntPtr.Zero) return;
            if (!Native.IsWindow(source))
            {
                Drop();
                State("source missing 0");
                LookSoon();
                return;
            }
            Native.Box from, into;
            if (!Native.GetClientRect(inside, out into) || into.Right < 1 || into.Bottom < 1) return;
            Size have = new Size(into.Right, into.Bottom), wanted = shape;
            if (Native.IsIconic(source)) wanted = shape;                  // it has no inside now: as it was
            else if (Native.GetClientRect(source, out from) && from.Right > 0 && from.Bottom > 0) wanted = new Size(from.Right, from.Bottom);
            if (wanted.IsEmpty)
            {
                Native.Extent whole;
                if (Native.DwmQueryThumbnailSourceSize(number, out whole) != 0 || whole.Wide < 1 || whole.High < 1) return;
                wanted = new Size(whole.Wide, whole.High);
            }
            if (have == room && wanted == shape) return;
            room = have;
            shape = wanted;
            double scale = Math.Min((double)have.Width / wanted.Width, (double)have.Height / wanted.Height);
            int wide = Math.Max(1, (int)Math.Round(wanted.Width * scale)), high = Math.Max(1, (int)Math.Round(wanted.Height * scale));
            Rectangle place = new Rectangle((have.Width - wide) / 2, (have.Height - high) / 2, wide, high);
            Native.Look look = new Native.Look();
            look.Which = 1 | 4 | 8 | 16;                                  // where, how strong, whether it is seen, only the inside without the title bar of Windows
            look.Into.Left = place.Left;
            look.Into.Top = place.Top;
            look.Into.Right = place.Right;
            look.Into.Bottom = place.Bottom;
            look.Strength = 255;
            look.Visible = 1;
            look.OnlyInside = 1;
            int result = Native.DwmUpdateThumbnailProperties(number, ref look);
            Log("properties", "DwmUpdateThumbnailProperties: " + Code(result));
            Area = place;
            if (result == 0) return;
            Free();
            State("source failed " + Code(result));
        }

        static void Free()
        {
            There = false;
            if (number == IntPtr.Zero) return;
            Native.DwmUnregisterThumbnail(number);                        // fails when the source is gone already, which is no fault
            number = IntPtr.Zero;
        }

        public static void Drop()
        {
            Free();
            source = IntPtr.Zero;
            shape = Size.Empty;
            known = null;
        }

        /// One more window came or went, and the picture stays: only the number is told.
        public static bool Knows(Programs.Choice choice)
        {
            Programs.Choice have = known;
            return have != null && have.Window == choice.Window && have.Among == choice.Among && have.Left == choice.Left && have.Sure == choice.Sure && have.Minimised == choice.Minimised;
        }
    }

    // ── TikTok's page ───────────────────────────────────────────────────────

    /// What viewers see, in a browser of its own that is silent, may go nowhere else and forgets everything when the program ends. TikNova
    /// looks at nothing in it: no scripts, no messages, no cookies, not even the address.
    static class Page
    {
        public static string Folder;
        public static Uri Origin;
        public static volatile bool Painted;
        static CoreWebView2Controller browser;
        static string wanted = "";                                        // "": it is empty
        static bool making;
        static ulong under;                                               // the way to a page that counts
        static bool arrived;
        static double factor = 1, given;                                    // what the streamer made of the size that fits, and what was set last

        public static double Zoom
        {
            set
            {
                if (value < .1 || value > 4) return;
                factor = value;
                Fit();
            }
        }

        public static void Go(string address)
        {
            wanted = address;
            arrived = Painted = false;
            Say("page loading");
            if (browser != null) Navigate();
            else if (!making) Begin();
        }

        static async void Begin()
        {
            making = true;
            try
            {
                Stopwatch time = Stopwatch.StartNew();
                // It goes on while other windows cover it, like the games (GameWindow.cs).
                CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions("--disable-features=ElasticOverscroll,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding");
                CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, Folder, options);
                CoreWebView2ControllerOptions how = environment.CreateCoreWebView2ControllerOptions();
                how.IsInPrivateModeEnabled = true;                        // whoever signs in there is signed out when TikNova ends
                CoreWebView2Controller made = await environment.CreateCoreWebView2ControllerAsync(Surface.Now, how);
                making = false;
                if (Gone)
                {
                    made.Close();
                    return;
                }
                browser = made;
                MoveTo(Surface.Now);                                      // it may have gone into its own window meanwhile
                Prepare();
                Log("engine", "browser engine " + environment.BrowserVersionString + " ready after " + time.ElapsedMilliseconds + " ms, sound off: " + browser.CoreWebView2.IsMuted);
                if (wanted != "") Navigate();
            }
            catch (Exception error)
            {
                making = false;
                if (Gone) return;
                Fault("engine", "the browser engine for TikTok's page: " + InOneLine(error));
                Failed(Code(error.HResult));
            }
        }

        static void Prepare()
        {
            CoreWebView2 page = browser.CoreWebView2;
            page.IsMuted = true;                                          // before anything can be heard
            page.IsMutedChanged += delegate
            {
                if (!page.IsMuted) page.IsMuted = true;
            };
            browser.DefaultBackgroundColor = Night;
            CoreWebView2Settings settings = page.Settings;
            settings.IsWebMessageEnabled = false;
            settings.AreHostObjectsAllowed = false;
            settings.AreDevToolsEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreDefaultScriptDialogsEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsPasswordAutosaveEnabled = false;
            settings.IsGeneralAutofillEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            page.NavigationStarting += Starts;
            page.FrameNavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs way)
            {
                if (!IsWeb(way.Uri) && !way.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase) && !way.Uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase) && !way.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) way.Cancel = true;      // a call for TikTok's app
            };
            page.ContentLoading += delegate(object sender, CoreWebView2ContentLoadingEventArgs way)
            {
                if (wanted == "" || way.NavigationId != under || way.IsErrorPage) return;
                Painted = true;
                Surface.Settle();
            };
            page.NavigationCompleted += Arrived;
            page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs link)
            {
                link.Handled = true;
                if (link.IsUserInitiated) Elsewhere(link.Uri);
            };
            page.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs wish)
            {
                wish.State = CoreWebView2PermissionState.Deny;
            };
            page.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs file)
            {
                file.Cancel = true;
                file.Handled = true;
            };
            page.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs what)
            {
                Fault("engine fails", "a part of the browser engine has ended: " + what.ProcessFailedKind);
                if (what.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Later(Lost, null);      // not in here: it is being taken apart
                else if (what.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Failed("the page has ended");
            };
            browser.AcceleratorKeyPressed += delegate(object sender, CoreWebView2AcceleratorKeyPressedEventArgs key)
            {
                if (key.KeyEventKind == CoreWebView2KeyEventKind.SystemKeyDown && key.VirtualKey == 0x73)      // Alt and F4
                {
                    key.Handled = true;
                    Native.PostMessageW(Surface.Now, Native.Closing, IntPtr.Zero, IntPtr.Zero);
                }
                bool there = key.VirtualKey == 0x78, panel = key.VirtualKey == 0x77 && Beside.Hears;
                if (key.KeyEventKind != CoreWebView2KeyEventKind.KeyDown || !there && !panel || Native.GetKeyState(0x10) < 0 || Native.GetKeyState(0x11) < 0) return;      // F9 or F8 without Shift or Ctrl
                key.Handled = true;
                if ((key.KeyEventLParam & 0x40000000) != 0) return;       // it is only still held
                if (there) Away.InOurs();
                else Beside.Press();
            };
            browser.ZoomFactorChanged += delegate
            {
                double now = browser == null ? given : browser.ZoomFactor;
                if (Math.Abs(now - given) < .005) return;
                factor = Math.Min(4, Math.Max(.1, now / Fits()));
                Say("zoomed " + factor.ToString("0.###", CultureInfo.InvariantCulture));
                Fit();                                                    // set by hand it counts for one page only, set by us for all
            };
            Fit();
            Still();
        }

        /// The engine opens small windows of its own for the hints of a page, and those are in every recording. So while the control panel is open the
        /// mouse does not reach TikTok's page.
        public static void Still()
        {
            if (browser == null) return;
            for (IntPtr inside = Native.GetWindow(Surface.Now, 5); inside != IntPtr.Zero; inside = Native.GetWindow(inside, 2)) Native.EnableWindow(inside, !Veil.On);
        }

        static void Navigate()
        {
            browser.IsVisible = true;
            Fit();
            browser.CoreWebView2.Navigate(wanted);
        }

        static bool IsWeb(string address)
        {
            return address.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || address.StartsWith("https://", StringComparison.OrdinalIgnoreCase);
        }

        /// The place that was named at the start, and for TikTok its other names.
        static bool MayGo(string address)
        {
            Uri there;
            if (!Uri.TryCreate(address, UriKind.Absolute, out there) || there.Scheme != Origin.Scheme || there.Port != Origin.Port) return false;
            if (string.Equals(there.Host, Origin.Host, StringComparison.OrdinalIgnoreCase)) return true;
            return Origin.Host == "www.tiktok.com" && there.Host.EndsWith(".tiktok.com", StringComparison.OrdinalIgnoreCase);
        }

        static void Starts(object sender, CoreWebView2NavigationStartingEventArgs way)
        {
            if (wanted == "" || way.Uri == "about:blank") return;          // on the way to an empty page
            if (MayGo(way.Uri))
            {
                under = way.NavigationId;
                return;
            }
            way.Cancel = true;
            bool clicked = way.IsUserInitiated && !way.IsRedirected;
            Log("elsewhere", clicked ? "a link on TikTok's page leads to another place: opened in the browser" : "TikTok's page wanted to go to another place, which is not allowed");
            if (clicked) Elsewhere(way.Uri);
            else if (!arrived) Failed("led to another place");
        }

        static void Elsewhere(string address)
        {
            if (!IsWeb(address)) return;
            try { System.Diagnostics.Process.Start(address); }
            catch (Exception error) { Fault("browser", "a link could not be opened: " + error.GetType().Name); }
        }

        static void Arrived(object sender, CoreWebView2NavigationCompletedEventArgs way)
        {
            if (wanted == "" || way.NavigationId != under) return;
            if (way.IsSuccess)
            {
                arrived = Painted = true;
                Say("page on");
                Surface.Settle();
                if (Native.GetForegroundWindow() == Surface.Now) TakeKeys();
            }
            else if (way.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) Failed(way.WebErrorStatus.ToString());
        }

        static void Failed(string why)
        {
            if (wanted == "") return;
            Painted = false;
            Fault("page", "TikTok's page could not be loaded: " + why);
            Say("page failed " + why);
            Surface.Settle();
        }

        /// The engine itself is gone. The next time there is a new one.
        static void Lost(object nothing)
        {
            CoreWebView2Controller old = browser;
            browser = null;
            try { if (old != null) old.Close(); }
            catch (Exception error) { Debug.WriteLine(error); }
            Failed("the browser engine has ended");
        }

        /// Nobody looks: the picture is let go, but not who has signed in there.
        public static void Leave()
        {
            Painted = false;
            if (wanted == "") return;
            wanted = "";
            under = 0;
            if (browser == null) return;
            browser.CoreWebView2.Navigate("about:blank");
            browser.IsVisible = false;
        }

        public static void Close()
        {
            CoreWebView2Controller old = browser;
            browser = null;
            wanted = "";
            try { if (old != null) old.Close(); }
            catch (Exception error) { Debug.WriteLine(error); }           // the engine may have ended before
        }

        /// TikTok's page is made for windows that are wider than a card.
        static double Fits()
        {
            Native.Box box;
            return Native.GetClientRect(Surface.Now, out box) && box.Right > 0 ? Math.Min(1, Math.Max(.4, box.Right / Computer.Scale / 480)) : 1;
        }

        public static void Fit()
        {
            Native.Box box;
            IntPtr window = Surface.Now;
            if (browser == null || Native.IsIconic(window) || !Native.GetClientRect(window, out box) || box.Right < 1) return;
            Rectangle size = new Rectangle(0, 0, box.Right, box.Bottom);
            if (browser.Bounds != size) browser.Bounds = size;
            double zoom = Math.Min(4, Math.Max(.25, Fits() * factor));
            if (Math.Abs(zoom - given) >= .005) browser.ZoomFactor = given = zoom;
            browser.NotifyParentWindowPositionChanged();
        }

        public static void MoveTo(IntPtr window)
        {
            if (browser != null && browser.ParentWindow != window) browser.ParentWindow = window;
        }

        public static void TakeKeys()
        {
            if (browser != null && Surface.Content == "page" && !Veil.On) browser.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }
    }

    // ── LIVE Studio and OBS ─────────────────────────────────────────────────

    /// Which of the two runs, and which of LIVE Studio's windows is the phone preview. By the name of the program and never by a title alone.
    static class Programs
    {
        public sealed class Choice
        {
            public IntPtr Window;
            public int Among, Left;                                       // how many windows it may be, and how many the streamer has refused
            public bool Minimised, Sure;                                  // sure: the streamer said that it is this one
        }

        public sealed class Found
        {
            public IntPtr Window;                                         // the main one
            public uint Process;
            public string Path = "";
            public bool Hidden;
            public int Main = -1;                                         // its place in the lists
            public readonly List<IntPtr> All = new List<IntPtr>();
            public readonly List<Judge.Window> Measures = new List<Judge.Window>();
        }

        static readonly object looking = new object();
        static readonly Dictionary<string, int> told = new Dictionary<string, int>();
        static readonly Dictionary<string, long> mains = new Dictionary<string, long>();      // the main window of each, as it was the last time
        static readonly Dictionary<long, double> since = new Dictionary<long, double>();      // since when each window of LIVE Studio is there
        static readonly Dictionary<long, string> listed = new Dictionary<long, string>();     // what the log knows of each
        static readonly Stopwatch clock = Stopwatch.StartNew();
        static readonly Judge.Choice choice = new Judge.Choice();
        static volatile bool skip, keep, fresh;
        static readonly List<string> elsewhere = new List<string>();
        static int small, lines;

        public static bool Wanted { get { return Surface.Content == "studio" || Away.Program != ""; } }

        public static void Anew()
        {
            Picture.Anew();
            fresh = true;
            LookSoon();
        }

        /// It is not this one.
        public static void Next()
        {
            skip = true;
            LookSoon();
        }

        /// It is this one, whatever else opens.
        public static void Keep()
        {
            keep = true;
            LookSoon();
        }

        /// Which program a window belongs to.
        public static string PathOf(uint process)
        {
            IntPtr open = Native.OpenProcess(0x1000, false, process);     // PROCESS_QUERY_LIMITED_INFORMATION: works for one that runs as administrator, too
            if (open == IntPtr.Zero) return "";
            try
            {
                StringBuilder path = new StringBuilder(1024);
                uint size = (uint)path.Capacity;
                return Native.QueryFullProcessImageNameW(open, 0, path, ref size) ? path.ToString() : "";
            }
            finally { Native.CloseHandle(open); }
        }

        public static string NameOf(IntPtr window)
        {
            uint process;
            Native.GetWindowThreadProcessId(window, out process);
            string path = PathOf(process);
            return path == "" ? "an unknown program" : System.IO.Path.GetFileName(path);
        }

        /// "studio", "obs" or "". A program with another name in the folder of LIVE Studio counts as well, because nobody has seen yet which of them
        /// the phone preview belongs to: "stranger", for the log and so that it is never preferred.
        static string Which(string path, out bool stranger)
        {
            string name = path == "" ? "" : System.IO.Path.GetFileName(path).ToLowerInvariant();
            stranger = false;
            if (name == "tiktok live studio.exe") return "studio";
            if (name == "obs64.exe" || name == "obs32.exe") return "obs";
            stranger = path.ToLowerInvariant().Contains("\\tiktok live studio\\");
            return stranger ? "studio" : "";
        }

        public static string TitleOf(IntPtr window)
        {
            StringBuilder title = new StringBuilder(300);
            Native.GetWindowTextW(window, title, title.Capacity);
            return title.ToString();
        }

        /// How big it is, also while it is minimised.
        public static Size SizeOf(IntPtr window)
        {
            Native.Placement placement = new Native.Placement();
            placement.Size = (uint)Marshal.SizeOf(typeof(Native.Placement));
            Native.Box box;
            if (Native.IsIconic(window) && Native.GetWindowPlacement(window, ref placement)) box = placement.Normal;
            else if (!Native.GetWindowRect(window, out box)) return Size.Empty;
            return new Size(box.Right - box.Left, box.Bottom - box.Top);
        }

        static Judge.Window Measure(IntPtr window, string which, bool stranger, bool visible)
        {
            Judge.Window one = new Judge.Window();
            Size size = SizeOf(window);
            long style = Native.GetWindowLongPtrW(window, -16).ToInt64(), more = Native.GetWindowLongPtrW(window, -20).ToInt64();
            int cloaked;
            one.Number = window.ToInt64();
            one.Wide = size.Width;
            one.High = size.Height;
            one.Aside = Native.GetWindow(window, 4) != IntPtr.Zero || which == "obs" && !TitleOf(window).StartsWith("OBS", StringComparison.Ordinal);      // it belongs to another window, or is a projector
            one.Stranger = stranger;
            one.Unseen = !visible;
            one.Cloaked = Native.DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0;      // there, but Windows shows it nowhere, or on another desktop
            one.Through = (more & 0x20) != 0;                             // WS_EX_TRANSPARENT: something that only lies over others
            one.Bare = (more & 0x80) != 0 || (style & 0x00C00000) != 0x00C00000;      // WS_EX_TOOLWINDOW, or without WS_CAPTION: a list or a menu, for example
            one.Minimised = Native.IsIconic(window);
            return one;
        }

        /// Every window of the two programs. May be called from every thread.
        public static Dictionary<string, Found> Find()
        {
            Dictionary<string, Found> found = new Dictionary<string, Found>();
            Dictionary<uint, string> paths = new Dictionary<uint, string>();
            Native.Each each = delegate(IntPtr window, IntPtr nothing)
            {
                uint process;
                if (Native.GetWindowThreadProcessId(window, out process) == 0) return true;
                string path;
                if (!paths.TryGetValue(process, out path)) paths[process] = path = PathOf(process);
                bool visible = Native.IsWindowVisible(window), stranger;
                string which = Which(path, out stranger);
                if (which == "")
                {
                    if (visible && TitleOf(window).Contains("LIVE Studio")) Elsewhere(window, path);
                    return true;
                }
                if (!visible && (which != "obs" || !TitleOf(window).StartsWith("OBS ", StringComparison.Ordinal))) return true;      // an OBS that has gone into the notification area
                Found one;
                if (!found.TryGetValue(which, out one)) found[which] = one = new Found();
                one.All.Add(window);
                one.Measures.Add(Measure(window, which, stranger, visible));
                return true;
            };
            if (!Native.EnumWindows(each, IntPtr.Zero)) Fault("enum", "EnumWindows: " + Marshal.GetLastWin32Error());
            GC.KeepAlive(each);
            foreach (KeyValuePair<string, Found> pair in found)
            {
                Found program = pair.Value;
                lock (mains)
                {
                    long before;
                    mains.TryGetValue(pair.Key, out before);
                    program.Main = Judge.MainOf(program.Measures.ToArray(), before);
                    if (program.Main < 0) continue;
                    mains[pair.Key] = program.Measures[program.Main].Number;
                }
                uint owner;
                program.Window = program.All[program.Main];
                program.Hidden = program.Measures[program.Main].Unseen;
                Native.GetWindowThreadProcessId(program.Window, out owner);
                program.Process = owner;
                program.Path = PathOf(owner);
            }
            return found;
        }

        /// A window that says LIVE Studio in its title and is of none of the programs known here: a browser, or LIVE Studio under a new name.
        static void Elsewhere(IntPtr window, string path)
        {
            string file = path == "" ? "a program that does not tell its name" : System.IO.Path.GetFileName(path), kind = ClassOf(window);
            lock (elsewhere)
            {
                if (elsewhere.Contains(file + " " + kind)) return;
                elsewhere.Add(file + " " + kind);
            }
            Size size = SizeOf(window);
            Say("log a window with LIVE Studio in its title belongs to " + file + " and does not count: class " + kind + ", " + size.Width + " x " + size.Height);
        }

        public static string ClassOf(IntPtr window)
        {
            StringBuilder kind = new StringBuilder(260);
            Native.GetClassNameW(window, kind, kind.Capacity);
            return kind.ToString();
        }

        public static void Look()
        {
            lock (looking)
            {
                Dictionary<string, Found> found = Find();
                foreach (string name in new[] { "studio", "obs" })
                {
                    Found one;
                    int how = !found.TryGetValue(name, out one) || one.Main < 0 ? 0 : one.Hidden || Native.IsIconic(one.Window) ? 2 : 1;
                    int before;
                    if (!told.TryGetValue(name, out before)) before = -1;
                    if (how == before) continue;
                    told[name] = how;
                    Say("program " + name + " " + how.ToString(CultureInfo.InvariantCulture));
                    string called = name == "studio" ? "LIVE Studio" : "OBS";
                    if (how == 0) Log(name, called + (before < 1 ? " is not running" : " has been closed"));
                    else if (before < 1) Log(name, called + " is running: " + System.IO.Path.GetFileName(one.Path) + ", version " + Version(one.Path) + ", runs as administrator: " + Rights(one.Process) + ", main window: " + Computer.Describe(one.Window) + (how == 2 ? ", minimised" : ""));
                    else Log(name, called + (how == 2 ? " has been minimised" : " is open again"));
                }
                Found studio;
                if (!found.TryGetValue("studio", out studio)) studio = new Found();
                double now = clock.Elapsed.TotalSeconds;
                foreach (Judge.Window one in studio.Measures)
                {
                    double first;
                    if (!since.TryGetValue(one.Number, out first)) since[one.Number] = first = now;
                    one.Since = now - first;
                }
                Judge.Window[] all = studio.Measures.ToArray();
                bool wanted = Surface.Content == "studio";
                int taken = wanted ? Choose(studio, all) : new Judge.Choice().Take(all, studio.Main, false, false);      // nobody wants to see it yet: only for the log
                Note(studio, all, taken);
            }
        }

        /// For the log: each window of LIVE Studio, what it is taken for and why it is not the phone preview. Again only when that has changed, and not at
        /// every step while somebody makes one larger.
        static void Note(Found studio, Judge.Window[] all, int taken)
        {
            List<long> there = new List<long>();
            for (int at = 0; at < all.Length; at++)
            {
                Judge.Window one = all[at];
                there.Add(one.Number);
                string what = at == taken ? "taken for the phone preview" : one.Why == "" ? "may be the phone preview, another one is more like it" : one.Why;
                string now = what + (one.Minimised ? ", minimised" : ""), before;
                if (listed.TryGetValue(one.Number, out before) && before == now) continue;
                listed[one.Number] = now;
                if (one.Why == Judge.TooSmall && ++small > 40 || ++lines > 400) continue;      // every little list that drops down is one
                uint process;
                Native.GetWindowThreadProcessId(studio.All[at], out process);
                Say("log window " + (at + 1) + " of " + all.Length + " of LIVE Studio: " + Computer.Describe(studio.All[at]) + ", style 0x" + Native.GetWindowLongPtrW(studio.All[at], -16).ToInt64().ToString("X8", CultureInfo.InvariantCulture)
                    + " and 0x" + Native.GetWindowLongPtrW(studio.All[at], -20).ToInt64().ToString("X8", CultureInfo.InvariantCulture) + (one.Aside ? ", belongs to another window" : "") + (one.Stranger ? ", program " + System.IO.Path.GetFileName(PathOf(process)) : "") + ": " + now);
            }
            foreach (long number in new List<long>(since.Keys))
            {
                if (there.Contains(number)) continue;
                string before;
                if (listed.TryGetValue(number, out before) && !before.StartsWith(Judge.TooSmall, StringComparison.Ordinal) && ++lines <= 400) Say("log a window of LIVE Studio is closed, it was " + before);
                since.Remove(number);
                listed.Remove(number);
            }
        }

        static string Version(string path)
        {
            try { return FileVersionInfo.GetVersionInfo(path).FileVersion ?? "unknown"; }
            catch (Exception) { return "unknown"; }                       // it lies where we may not read
        }

        static string Rights(uint process)
        {
            IntPtr open = Native.OpenProcess(0x1000, false, process), token = IntPtr.Zero;
            if (open == IntPtr.Zero) return "probably (" + Marshal.GetLastWin32Error() + ")";
            try
            {
                if (!Native.OpenProcessToken(open, 8, out token))         // TOKEN_QUERY
                {
                    int why = Marshal.GetLastWin32Error();
                    return why == 5 ? "probably (access denied)" : "unknown (" + why + ")";
                }
                int raised, size;
                return Native.GetTokenInformation(token, 20, out raised, 4, out size) ? raised != 0 ? "yes" : "no" : "unknown (" + Marshal.GetLastWin32Error() + ")";      // TokenElevation
            }
            finally
            {
                if (token != IntPtr.Zero) Native.CloseHandle(token);
                Native.CloseHandle(open);
            }
        }

        /// Which one is the phone preview is decided in Judge.Choice. Returns its place in the list, -1 for none.
        static int Choose(Found studio, Judge.Window[] all)
        {
            bool next = skip, right = keep;
            skip = keep = false;
            if (fresh) choice.Refused.Clear();
            int at = choice.Take(all, studio.Main, next, right);
            Choice now = new Choice();
            now.Among = choice.Among;
            now.Left = choice.Left;
            if (at >= 0)
            {
                now.Window = studio.All[at];
                now.Minimised = all[at].Minimised;
                now.Sure = choice.Sure == choice.Chosen;
            }
            if (!fresh && Picture.Knows(now)) return at;
            fresh = false;
            if (at < 0) Log("phone preview", "no phone preview among the " + all.Length + " windows of LIVE Studio" + (now.Left > 0 ? ", " + now.Left + " refused by the streamer" : ""));
            else
            {
                uint hidden;
                string shy = Native.GetWindowDisplayAffinity(now.Window, out hidden) ? hidden == 0 ? "" : ", hidden from capture (" + hidden + ")" : ", display affinity unknown (" + Marshal.GetLastWin32Error() + ")";
                Log("phone preview", "phone preview found: " + Computer.Describe(now.Window) + ", one of " + now.Among + " it may be" + (now.Left > 0 ? ", " + now.Left + " refused by the streamer" : "") + (now.Minimised ? ", minimised" : "") + shy + (now.Sure ? ", the streamer says that it is the right one" : ""));
            }
            Later(Picture.Found, now);
            return at;
        }
    }

    // ── What numbers alone decide ───────────────────────────────────────────

    /// Everything that is decided about windows and pictures without asking Windows for anything. It keeps to the plainest words of the language,
    /// because there is no compiler for it outside Windows: tests/judge_check.mjs turns exactly these lines into JavaScript and tries them.
    static class Judge
    {
        public const string TooSmall = "too small";

        /// A window of LIVE Studio or OBS, as far as it matters here.
        public sealed class Window
        {
            public long Number = 0;
            public int Wide = 0, High = 0;
            public bool Aside = false, Stranger = false, Unseen = false, Cloaked = false, Through = false, Bare = false, Minimised = false;
            public double Since = 0;                                      // for how many seconds it is there
            public string Why = "";                                       // why it is not the phone preview, "" if it may be
        }

        /// Where a window can be seen on its screen: left, top, right, bottom. Windows counts an invisible edge to every window, at which it can be made
        /// larger, and a maximised one reaches over all four sides of its screen.
        public static int[] Visible(int left, int top, int right, int bottom, int edge, int screenLeft, int screenTop, int screenRight, int screenBottom)
        {
            return new int[] { Math.Max(left + edge, screenLeft), Math.Max(top + edge, screenTop), Math.Min(right - edge, screenRight), Math.Min(bottom - edge, screenBottom) };
        }

        /// Nine points of an area, or five without the middles of its sides: across, down, across, down and so on.
        public static int[] Points(int left, int top, int right, int bottom, bool five)
        {
            int[] points = new int[five ? 10 : 18];
            int at = 0;
            for (int point = 0; point < 9; point++)
            {
                if (five && point % 2 == 1) continue;
                points[at] = left + 3 + ((right - left - 7) * (point % 3) >> 1);
                points[at + 1] = top + 3 + ((bottom - top - 7) * ((point - point % 3) / 3) >> 1);
                at += 2;
            }
            return points;
        }

        /// One nobody can see and one of another program from the same folder, a launcher for example, are never better than the real one.
        static int Rank(Window one)
        {
            return (one.Unseen ? 0 : 2) + (one.Stranger ? 0 : 1);
        }

        static bool IsMainBefore(Window one, Window two)
        {
            if (Rank(one) != Rank(two)) return Rank(one) > Rank(two);
            if (one.Cloaked != two.Cloaked) return two.Cloaked;
            if (one.Wide >= one.High != two.Wide >= two.High) return one.Wide >= one.High;
            return Area(one) > Area(two);
        }

        static int Area(Window one)
        {
            return one.Wide * one.High;
        }

        /// The main window of a program as its place in the list, -1 for none: one that lies on its side rather than one that stands upright, then the
        /// largest. The one it was stays it, because the phone preview can be made larger than LIVE Studio itself. Only one that lies on its side and is
        /// twice as large takes over: the first one seen may have been a small one from before the program was ready.
        public static int MainOf(Window[] all, long before)
        {
            int best = -1, kept = -1;
            for (int at = 0; at < all.Length; at++)
            {
                Window one = all[at];
                if (one.Aside || one.Through || one.Wide < 300 || one.High < 200) continue;
                if (one.Number == before) kept = at;
                if (best < 0 || IsMainBefore(one, all[best])) best = at;
            }
            if (kept < 0 || Rank(all[best]) > Rank(all[kept])) return best;
            return !all[best].Cloaked && all[best].Wide >= all[best].High && Area(all[best]) >= 2 * Area(all[kept]) ? best : kept;
        }

        /// What is seen of a picture in its place. It is as high as the place; if it is then wider, its middle is shown, else all of it, in the middle.
        /// Returns the left and the right side of the part that is shown, and the left and the right side it has in the place.
        public static int[] Cut(int wide, int high, int across, int down)
        {
            int seen = Math.Max(1, Math.Min(wide, (int)Math.Floor((double)across * high / down + .5)));
            int shown = seen < wide ? across : Math.Max(1, Math.Min(across, (int)Math.Floor((double)wide * down / high + .5)));
            int from = (int)Math.Floor((wide - seen) / 2.0), left = (int)Math.Floor((across - shown) / 2.0);
            return new int[] { from, from + seen, left, left + shown };
        }

        static string WhyNot(Window one)
        {
            if (one.Through) return "only lies over others";
            if (one.Cloaked) return "Windows does not show it on this desktop";
            if (Math.Min(one.Wide, one.High) < 150 || Math.Max(one.Wide, one.High) < 260) return TooSmall;
            return "";
        }

        /// Upright and with a title bar comes first. A list that drops down has none.
        static int Kind(Window one)
        {
            return (one.High > one.Wide ? 2 : 0) + (one.Bare ? 0 : 1);
        }

        /// How far its shape is from 9 to 16.
        static double Off(Window one)
        {
            return Math.Abs((double)one.Wide / one.High - .5625);
        }

        static bool IsBefore(Window one, Window two)
        {
            if (Kind(one) != Kind(two)) return Kind(one) > Kind(two);
            if (Off(one) != Off(two)) return Off(one) < Off(two);
            if (Area(one) != Area(two)) return Area(one) > Area(two);
            return one.Number < two.Number;
        }

        /// Which window of LIVE Studio is its phone preview. All of them have the same title, and nowhere is written how it can be told from the chat or
        /// the others. So the likeliest one is taken, the streamer is asked, and what he says counts until that window closes. Until he has said so a
        /// likelier one takes over, but not before it has been there for three seconds: a list that drops down does not take the picture away.
        public sealed class Choice
        {
            public long Chosen = 0, Sure = 0;                             // the one that is shown, and the one of which he said that it is right
            public int Among = 0, Left = 0;                               // how many it may be, and how many he has refused
            public readonly List<long> Refused = new List<long>();

            /// Returns its place in the list, -1 for none. next: it is not the one that is shown; right: it is.
            public int Take(Window[] all, int main, bool next, bool right)
            {
                int best = -1, held = -1;
                if (right) Sure = Chosen;
                if (next && Chosen != 0)
                {
                    Refused.Add(Chosen);
                    Sure = 0;
                }
                Among = 0;
                Left = 0;
                for (int at = 0; at < all.Length; at++)
                {
                    Window one = all[at];
                    one.Why = at == main ? "the main window" : WhyNot(one);
                    if (one.Why != "") continue;
                    if (Refused.Contains(one.Number))
                    {
                        Left += 1;
                        one.Why = "not the phone preview, says the streamer";
                        continue;
                    }
                    Among += 1;
                    if (one.Number == Sure || held < 0 && one.Number == Chosen) held = at;
                    if (best < 0 || IsBefore(one, all[best])) best = at;
                }
                if (held >= 0 && (all[held].Number == Sure || all[best].Since < 3)) best = held;
                Chosen = best < 0 ? 0 : all[best].Number;
                return best;
            }
        }

        /// What is said of a picture that is looked at every other second.
        public sealed class Verdict
        {
            public string Said = "";                                      // "moving", "still", "black", or "" as long as nothing can be said
            public bool Known = false;                                    // whether there is a look before this one to compare with
            public double Moved = 0, Lit = 0;                             // when it last moved, and when it was last not black

            /// Another picture: everything begins anew.
            public void Forget(double now)
            {
                Said = "";
                Rest(now);
            }

            /// Nobody can see it now, or it has another size. That time does not count, but what was said of it still stands afterwards: a picture that
            /// stood still does not move because a dialog lay over it for a moment.
            public void Rest(double now)
            {
                Known = false;
                Moved = now;
                Lit = now;
            }

            /// One look. other: it is not as it was at the last one; studio: only there black means that something is wrong.
            public string Look(bool studio, bool dark, bool other, double now)
            {
                bool moves = Known && other;
                Known = true;
                if (moves) Moved = now;
                if (!dark) Lit = now;
                if (studio && now - Lit >= 5) Said = "black";
                else if (now - Moved >= 20) Said = "still";
                else if (moves && !(studio && dark && Said == "black")) Said = "moving";
                else if (Said == "black" && !dark) Said = "moving";
                return Said;
            }
        }
    }

    // ── Whether it moves ────────────────────────────────────────────────────

    /// Looks every other second at the place of the screen the picture is in, made as small as 16 by 16 dots. Only a word comes out of here.
    static class Eyes
    {
        const int Few = 16;
        static readonly byte[] before = new byte[Few * Few * 4];
        static readonly Stopwatch clock = Stopwatch.StartNew();
        static readonly Judge.Verdict verdict = new Judge.Verdict();
        static volatile bool anew = true;
        static double looked = -9;
        static Size size;

        /// Another picture: what was seen up to now does not count. Not for one that was only hidden for a moment.
        public static void Anew()
        {
            anew = true;
        }

        public static void Look()
        {
            double now = clock.Elapsed.TotalSeconds;
            if (anew)
            {
                anew = false;
                if (verdict.Said != "") Say("seen anew");
                verdict.Forget(now);
            }
            IntPtr window = Surface.Now;
            string content = Surface.Content;
            if (now - looked < 1.8) return;
            looked = now;
            if (Veil.On)                                                  // what no recording shows cannot be taken from the screen either. What was said last still stands
            {
                verdict.Rest(now);
                return;
            }
            Rectangle area;
            if (!Surface.Shown || content == "none" || !Native.IsWindowVisible(window) || content == "studio" && !Picture.There || !OnTop(window, content, out area))
            {
                verdict.Rest(now);
                return;
            }
            if (area.Size != size)
            {
                size = area.Size;
                verdict.Rest(now);
            }
            byte[] dots = Take(area);
            if (dots == null)
            {
                Log("take", "the screen cannot be looked at now, so nobody knows whether the picture moves");
                return;
            }
            bool dark = true, other = false;
            for (int dot = 0; dot < dots.Length; dot++)
            {
                if (dot % 4 == 3) continue;                               // blue, green, red, and one that means nothing
                if (dots[dot] > 26) dark = false;
                if (Math.Abs(dots[dot] - before[dot]) > 2) other = true;
            }
            if (other || !verdict.Known) Array.Copy(dots, before, dots.Length);
            string last = verdict.Said, state = verdict.Look(content == "studio", dark, other, now);
            if (state != last && !anew)
            {
                Say("seen " + state);
                Log("seen", "the picture is " + (state == "moving" ? "moving" : state == "still" ? "standing still" : "black"));
                if (state != "moving") Cover.Look(state);
            }
            Cover.Follow(state, now);
        }

        /// Only where nothing lies over it. The mouse does not count: it is not part of what is taken.
        static bool OnTop(IntPtr window, string content, out Rectangle area)
        {
            Native.Box box;
            area = Rectangle.Empty;
            if (!Native.GetClientRect(window, out box) || box.Right < 8 || box.Bottom < 8) return false;
            area = content == "studio" ? Picture.Area : new Rectangle(0, 0, box.Right, box.Bottom);
            Point corner = new Point(0, 0);
            if (area.Width < 8 || area.Height < 8 || !Native.ClientToScreen(window, ref corner)) return false;
            area.Offset(corner);
            IntPtr over;
            bool free = Seen(window, area, 9, out over) == 9;
            Log("over", free ? "nothing lies over the picture" : "nobody looks whether the picture moves, because something lies over it: "
                + (over == TikNova ? "TikNova itself" : over == IntPtr.Zero ? "the edge of the screen" : Programs.NameOf(over)));
            return free;
        }

        /// At how many of nine points (or five, without the middles of the sides) of an area this window is what one sees.
        public static int Seen(IntPtr window, Rectangle area, int points)
        {
            IntPtr over;
            return Seen(window, area, points, out over);
        }

        /// over: the last window that one sees in its stead.
        static int Seen(IntPtr window, Rectangle area, int points, out IntPtr over)
        {
            int count = 0;
            over = IntPtr.Zero;
            int[] at = Judge.Points(area.Left, area.Top, area.Right, area.Bottom, points == 5);
            for (int point = 0; point < at.Length; point += 2)
            {
                IntPtr there = Native.GetAncestor(Native.WindowFromPoint(new Point(at[point], at[point + 1])), 2);
                if (there == window) count++;
                else over = there;
            }
            return count;
        }

        /// The part of a window that is on its screen, without the edge nobody sees. Empty if there is none. Not from DWMWA_EXTENDED_FRAME_BOUNDS:
        /// Windows does not convert that for a screen that is enlarged differently.
        public static Rectangle AreaOf(IntPtr window)
        {
            Native.Box box;
            if (!Native.GetWindowRect(window, out box)) return Rectangle.Empty;
            Native.Box all = Native.ScreenOf(Native.MonitorFromWindow(window, 2)).All;
            int[] area = Judge.Visible(box.Left, box.Top, box.Right, box.Bottom, (int)Math.Ceiling(8 * Computer.Scale), all.Left, all.Top, all.Right, all.Bottom);
            return area[2] - area[0] < 20 || area[3] - area[1] < 20 ? Rectangle.Empty : Rectangle.FromLTRB(area[0], area[1], area[2], area[3]);
        }

        static byte[] Take(Rectangle area)
        {
            IntPtr screen = Native.GetDC(IntPtr.Zero), paper = IntPtr.Zero, sheet = IntPtr.Zero, old = IntPtr.Zero;
            if (screen == IntPtr.Zero) return null;
            try
            {
                Native.Sheet how = new Native.Sheet();
                how.Size = 40;
                how.Width = Few;
                how.Height = -Few;
                how.Planes = 1;
                how.Bits = 32;
                IntPtr dots;
                paper = Native.CreateCompatibleDC(screen);
                sheet = Native.CreateDIBSection(screen, ref how, 0, out dots, IntPtr.Zero, 0);
                if (paper == IntPtr.Zero || sheet == IntPtr.Zero) return null;
                old = Native.SelectObject(paper, sheet);
                Native.SetStretchBltMode(paper, 4);                       // HALFTONE: every dot is the middle of all it stands for
                Native.SetBrushOrgEx(paper, 0, 0, IntPtr.Zero);
                if (!Native.StretchBlt(paper, 0, 0, Few, Few, screen, area.X, area.Y, area.Width, area.Height, 0x00CC0020)) return null;      // also while the screen is locked
                Native.GdiFlush();
                byte[] taken = new byte[Few * Few * 4];
                Marshal.Copy(dots, taken, 0, taken.Length);
                return taken;
            }
            finally
            {
                if (old != IntPtr.Zero) Native.SelectObject(paper, old);
                if (sheet != IntPtr.Zero) Native.DeleteObject(sheet);
                if (paper != IntPtr.Zero) Native.DeleteDC(paper);
                Native.ReleaseDC(IntPtr.Zero, screen);
            }
        }
    }

    // ── A window that is covered ────────────────────────────────────────────

    /// LIVE Studio is built on Chromium, which may stop drawing a window that is completely covered. It does not count windows with the style
    /// WS_POPUP as covering. So when the picture stands still and it is TikNova that covers it, TikNova's window gets that mark in addition, and
    /// loses it again with the picture. Nobody has tried yet whether this helps with LIVE Studio: the log says what came of it.
    static class Cover
    {
        const long Popup = 0x80000000L;
        static readonly object changing = new object();
        static bool marked, owed;
        static double due;
        static int step;

        /// The picture stands still or is black: is there something over the window it comes from?
        public static void Look(string state)
        {
            IntPtr source = Picture.Source;
            if (Surface.Content != "studio" || source == IntPtr.Zero || Native.IsIconic(source)) return;
            Rectangle area = Eyes.AreaOf(source);
            if (area.IsEmpty) return;
            Point middle = new Point(area.Left + area.Width / 2, area.Top + area.Height / 2);
            IntPtr over = Native.GetAncestor(Native.WindowFromPoint(middle), 2);
            if (Eyes.Seen(source, area, 5) > 0)
            {
                Log("covered", "the window it comes from is not covered, or only in part");
                return;
            }
            bool ours = over == TikNova || over == Surface.Card || over == Surface.Own || Beside.Is(over);
            Log("covered", "the window it comes from is covered by " + (ours ? "TikNova" : Programs.NameOf(over)));
            if (!ours || state != "still") return;
            lock (changing)
            {
                if (marked || Gone) return;
                marked = Mark(true);
                if (!marked) return;
                step = 1;
                due = 0;
            }
        }

        /// Ten seconds after each step it is looked at once whether the picture moves.
        public static void Follow(string state, double now)
        {
            if (step == 0) return;
            if (due == 0) due = now + 10;
            if (now < due) return;
            Log("helped", (step == 1 ? "ten seconds after the mark" : "ten seconds after the push") + " the picture is " + (state == "moving" ? "moving again" : "still standing still"));
            due = 0;
            step = step == 1 && state != "moving" ? 2 : 0;
            if (step == 2) Later(Push, null);                             // Chromium may look again only when some window does something
        }

        static bool Mark(bool on)
        {
            IntPtr window = TikNova;
            long style = Native.GetWindowLongPtrW(window, -16).ToInt64(), wanted = on ? style | Popup : style & ~Popup;
            if (style == 0) return false;
            Native.SetWindowLongPtrW(window, -16, new IntPtr(wanted));
            bool done = (Native.GetWindowLongPtrW(window, -16).ToInt64() & Popup) != 0 == on;
            bool told = Native.SetWindowPos(window, IntPtr.Zero, 0, 0, 0, 0, Native.NewFrame | Native.Asleep | Native.SamePlace | Native.SameSize | Native.SameOrder | Native.Unasked);
            Log("mark", "the mark WS_POPUP of TikNova's window " + (on ? "set" : "taken back") + ": " + (done ? "done" : "refused") + ", SetWindowPos: " + (told ? "done" : "refused"));
            return on && done;
        }

        static void Push(object nothing)
        {
            if (Gone) return;
            IntPtr small = Make(0x80 | 0x08000000, unchecked((int)0x80000000), IntPtr.Zero);
            Native.SetWindowPos(small, TikNova, 0, 0, 1, 1, Native.Asleep | Native.SamePlace | Native.Shown);
            Log("push", "a window of one dot was shown for a moment behind TikNova");
            Later(delegate { Native.DestroyWindow(small); }, null);
        }

        static void TakeBack()
        {
            lock (changing)
            {
                step = 0;
                if (!marked) return;
                owed = Veil.On && !Gone;                                  // the control panel needs the same mark. TikNova gives back only what it has set itself, so this waits
                if (owed) return;
                Mark(false);
                marked = false;
            }
        }

        /// The control panel has closed.
        public static void Go()
        {
            if (owed) TakeBackSoon();
        }

        /// Not in the thread of the windows: it waits for TikNova's.
        public static Thread TakeBackSoon()
        {
            return Start(TakeBack);
        }
    }

    // ── The switch ──────────────────────────────────────────────────────────

    /// To LIVE Studio or OBS and back. Nothing is ever minimised and nothing pressed there.
    static class Away
    {
        const int F9 = 0x78;
        static readonly object switching = new object();
        public static volatile string Program = "";                       // where the streamer is: "" with TikNova
        static volatile IntPtr target, home;                              // home: a game in which F9 was pressed. Then the way back leads there
        static volatile uint process;
        static volatile bool behind;                                      // Windows did not let it to the front, so TikNova stepped behind it
        static volatile bool allowed = true;
        static bool registered;
        static int elsewhere;
        static string key = "";
        static readonly uint own = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;

        public static bool KeyAllowed
        {
            set
            {
                allowed = value;
                if (!value) Key(false);
            }
        }

        public static IntPtr Home
        {
            set { home = value; }
        }

        /// The window the way back leads to. A game that has been closed meanwhile is none any more.
        static IntPtr From()
        {
            IntPtr game = home;
            return game != IntPtr.Zero && Native.IsWindow(game) ? game : TikNova;
        }

        static uint ProcessOf(IntPtr window)
        {
            uint found;
            Native.GetWindowThreadProcessId(window, out found);
            return found;
        }

        /// F9 while the keyboard is in one of our own windows.
        public static void InOurs()
        {
            if (allowed) Say("pressed");
        }

        public static void Go(string name)
        {
            Start(delegate
            {
                lock (switching)
                {
                    string went;
                    try { went = Bring(name); }
                    catch (Exception error)
                    {
                        Fault("switch", "the switch: " + InOneLine(error));
                        went = "refused";
                    }
                    Answered(went);
                }
            });
        }

        static void Answered(string went)
        {
            if (went == "front") Say("went front");
            else if (went == "behind") Say("went behind");
            else if (went == "gone") Say("went gone");
            else if (went == "minimized") Say("went minimized");
            else Say("went refused");
        }

        static bool Until(Func<bool> what, int milliseconds)
        {
            Stopwatch time = Stopwatch.StartNew();
            while (!what())
            {
                if (time.ElapsedMilliseconds >= milliseconds) return false;
                Thread.Sleep(20);
            }
            return true;
        }

        static uint InFront()
        {
            return ProcessOf(Native.GetForegroundWindow());
        }

        static bool CanBeSeen(IntPtr window)
        {
            Rectangle area = Eyes.AreaOf(window);
            return !area.IsEmpty && Eyes.Seen(window, area, 5) >= 3;
        }

        static string Bring(string name)
        {
            Stopwatch time = Stopwatch.StartNew();
            Programs.Found found;
            string called = name == "studio" ? "LIVE Studio" : "OBS";
            if (!Programs.Find().TryGetValue(name, out found) || found.Main < 0)
            {
                Say("log to " + called + ": it is not running");
                return "gone";
            }
            IntPtr window = found.Window;
            string steps = "";
            if (found.Hidden)                                             // only the program itself can open it again
            {
                Say("log to " + called + ": it has no window on the screen");
                return "minimized";
            }
            if (Native.IsIconic(window))
            {
                bool asked = Native.ShowWindowAsync(window, 9);           // SW_RESTORE
                int why = asked ? 0 : Marshal.GetLastWin32Error();
                bool opened = Until(delegate { return !Native.IsIconic(window); }, 1500);
                steps = "it was minimised, ShowWindowAsync: " + (asked ? "done" : "refused (" + why + ")") + (opened ? ", " : ", still minimised, ");
                if (!opened)
                {
                    Say("log to " + called + ": " + steps + time.ElapsedMilliseconds + " ms");
                    return "minimized";
                }
            }
            steps += "after " + time.ElapsedMilliseconds + " ms ";
            bool let = Native.SetForegroundWindow(window);
            bool front = Until(delegate { return InFront() == found.Process; }, 500);
            steps += "SetForegroundWindow: " + (let ? "done" : "refused") + (front ? ", in front" : ", not in front, but " + Programs.NameOf(Native.GetForegroundWindow()));
            string went = "front";
            if (!front)
            {
                IntPtr from = From();
                bool stepped = Native.SetWindowPos(from, window, 0, 0, 0, 0, Native.Asleep | Native.SamePlace | Native.SameSize | Native.Unasked);
                int why = stepped ? 0 : Marshal.GetLastWin32Error();
                bool visible = Until(delegate { return CanBeSeen(window); }, 500);
                steps += (from == TikNova ? ", TikNova" : ", the game") + " behind it: " + (stepped ? "asked" : "refused (" + why + ")") + (visible ? ", so it can be seen" : ", still not to be seen");
                went = visible ? "behind" : "refused";
                if (!visible) Native.SetWindowPos(from, IntPtr.Zero, 0, 0, 0, 0, Native.Asleep | Native.SamePlace | Native.SameSize | Native.Unasked);
            }
            Say("log to " + called + ": " + steps + ", " + time.ElapsedMilliseconds + " ms");
            if (went == "refused") return went;
            target = window;
            process = found.Process;
            behind = went == "behind";
            Program = name;
            Later(delegate { Look(); }, null);
            return went;
        }

        /// Four times a second, in the thread of the windows: where is the streamer now? F9 and the sign are only there while it is LIVE Studio or OBS.
        public static void Look()
        {
            if (Program == "") return;
            if (!Native.IsWindow(target))
            {
                Say("log the program TikNova has switched to is closed");
                Return();
                return;
            }
            IntPtr window = Native.GetForegroundWindow(), from = From();
            uint front = ProcessOf(window);
            bool ours = front == Process || front == own || front == ProcessOf(from);
            IntPtr back = from != TikNova && front == Process ? window : from;      // a game stepped behind it, and he has gone to TikNova himself: the game may stay where it is
            if (ours && (!behind || Above(back, target)))
            {
                Return();
                return;
            }
            bool there = front == process || behind && ours;
            if (front == process) behind = false;
            elsewhere = there ? 0 : elsewhere + 1;
            if (there)
            {
                Key(allowed);
                Way.Show(target, registered);
            }
            else if (elsewhere > 1)                                       // a game, say: F9 is its own again. Not at once, because between two windows there is a moment without any
            {
                Key(false);
                Way.Hide();
            }
        }

        static bool Above(IntPtr one, IntPtr other)
        {
            for (IntPtr window = Native.GetTopWindow(IntPtr.Zero); window != IntPtr.Zero; window = Native.GetWindow(window, 2))
            {
                if (window == one) return true;
                if (window == other) return false;
            }
            return false;
        }

        /// He is with TikNova again, or in his game.
        static void Return()
        {
            End();
            Say("went back");
        }

        public static void End()
        {
            Program = "";
            behind = false;
            elsewhere = 0;
            Key(false);
            Way.Hide();
        }

        static void Key(bool on)
        {
            if (on == registered) return;
            if (!on)
            {
                Native.UnregisterHotKey(Surface.Card, 1);
                registered = false;
                return;
            }
            registered = Native.RegisterHotKey(Surface.Card, 1, 0x4000, F9);      // MOD_NOREPEAT
            string now = registered ? "1" : "0 " + Marshal.GetLastWin32Error();
            if (now == key) return;
            key = now;
            Say("key " + now);
            Log("key", registered ? "F9 leads back to TikNova" : "F9 is taken by another program (" + now.Substring(2) + ")");      // 1409: ERROR_HOTKEY_ALREADY_REGISTERED
        }

        public static void Back()
        {
            Start(delegate
            {
                lock (switching)
                {
                    IntPtr window = From();
                    uint there = ProcessOf(window);
                    if (Native.IsIconic(window))
                    {
                        Native.ShowWindowAsync(window, 9);
                        Until(delegate { return !Native.IsIconic(window); }, 1000);
                    }
                    Native.SetWindowPos(window, IntPtr.Zero, 0, 0, 0, 0, Native.Asleep | Native.SamePlace | Native.SameSize | Native.Unasked);
                    bool let = Native.SetForegroundWindow(window);
                    bool front = Until(delegate { return InFront() == there; }, 500);
                    Say("log back to " + (window == TikNova ? "TikNova" : "the game") + ": SetForegroundWindow: " + (let ? "done" : "refused") + (front ? ", in front" : ", not in front, but " + Programs.NameOf(Native.GetForegroundWindow())));
                    if (front) Later(delegate { Return(); }, null);
                    else Say("went stayed");                              // the sign and F9 are the only ways back, so they stay
                }
            });
        }
    }

    // ── The signs ───────────────────────────────────────────────────────────

    /// A small sign of this program over something else. It never takes the keyboard, and no recording shows it, if Windows can do that with a window
    /// that is drawn like this.
    sealed class Pill
    {
        public IntPtr Window;
        public bool Hidden;                                               // from recordings
        string painted = "";

        /// more: how the window is beyond that, owner: the one it stays above.
        public void Open(int more, IntPtr owner)
        {
            if (Window != IntPtr.Zero) return;
            Window = Make(0x00080000 | 0x80 | 0x08000000 | more, unchecked((int)0x80000000), owner);      // layered, tool, never active
            Hidden = Veil.Hide(Window);
        }

        public void Hide()
        {
            if (Window != IntPtr.Zero && Native.IsWindowVisible(Window)) Native.ShowWindow(Window, 0);
        }

        /// Whether something else stands on it than what was painted last.
        public bool IsNew(string wanted)
        {
            if (wanted == painted) return false;
            painted = wanted;
            return true;
        }

        public void Lay(int left, int top, IntPtr behind, uint how)
        {
            Native.Box now;
            if (Native.IsWindowVisible(Window) && Native.GetWindowRect(Window, out now) && now.Left == left && now.Top == top) return;
            Native.SetWindowPos(Window, behind, left, top, 0, 0, Native.SameSize | Native.Asleep | Native.Shown | how);
        }

        public static GraphicsPath Round(RectangleF box, float corner)
        {
            GraphicsPath path = new GraphicsPath();
            float twice = corner * 2;
            path.AddArc(box.Left, box.Top, twice, twice, 180, 90);
            path.AddArc(box.Right - twice, box.Top, twice, twice, 270, 90);
            path.AddArc(box.Right - twice, box.Bottom - twice, twice, twice, 0, 90);
            path.AddArc(box.Left, box.Bottom - twice, twice, twice, 90, 90);
            path.CloseFigure();
            return path;
        }

        public void Put(Bitmap picture)
        {
            IntPtr screen = Native.GetDC(IntPtr.Zero), paper = Native.CreateCompatibleDC(screen), sheet = picture.GetHbitmap(Color.FromArgb(0)), old = Native.SelectObject(paper, sheet);
            try
            {
                Native.Extent whole = new Native.Extent();
                whole.Wide = picture.Width;
                whole.High = picture.Height;
                Point corner = new Point(0, 0);
                Native.Blend blend = new Native.Blend();
                blend.Strength = 255;
                blend.Alpha = 1;                                          // AC_SRC_ALPHA: every dot has its own
                if (!Native.UpdateLayeredWindow(Window, screen, IntPtr.Zero, ref whole, paper, ref corner, 0, ref blend, 2)) Fault("sign", "UpdateLayeredWindow: " + Marshal.GetLastWin32Error());
            }
            finally
            {
                Native.SelectObject(paper, old);
                Native.DeleteObject(sheet);
                Native.DeleteDC(paper);
                Native.ReleaseDC(IntPtr.Zero, screen);
            }
        }
    }

    /// The way back, at the top of the screen with LIVE Studio or OBS. It is shown even where Windows does not hide it from recordings: without it
    /// nobody would find back.
    static class Way
    {
        const int High = 50;
        static readonly Pill sign = new Pill();
        static string word = "Back";
        static int wide;

        public static string Word
        {
            set { if (value.Trim() != "") word = value.Trim(); }
        }

        public static bool Is(IntPtr window)
        {
            return window != IntPtr.Zero && window == sign.Window;
        }

        public static void Hide()
        {
            sign.Hide();
        }

        public static void Show(IntPtr over, bool withKey)
        {
            sign.Open(0x8, IntPtr.Zero);                                  // above everything
            if (sign.IsNew(word + "|" + withKey))
                using (Bitmap picture = Draw(withKey))
                {
                    wide = picture.Width;
                    sign.Put(picture);
                }
            Native.Box free = Native.ScreenOf(Native.MonitorFromWindow(over, 2)).Free;
            sign.Lay(free.Left + (free.Right - free.Left - wide) / 2, free.Top + (int)(8 * Computer.Scale), new IntPtr(-1), 0);
        }

        static Bitmap Draw(bool withKey)
        {
            float scale = Computer.Scale;
            using (Font bold = new Font("Segoe UI", 15 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font plain = new Font("Segoe UI", 14 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font small = new Font("Segoe UI", 11 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (StringFormat middle = new StringFormat(StringFormat.GenericTypographic))
            {
                middle.Alignment = middle.LineAlignment = StringAlignment.Center;
                middle.FormatFlags |= StringFormatFlags.NoWrap;
                float name, text, key;
                using (Bitmap nothing = new Bitmap(1, 1))
                using (Graphics measure = Graphics.FromImage(nothing))
                {
                    name = measure.MeasureString("TikNova", bold, 1000, middle).Width + 4 * scale;
                    text = measure.MeasureString(word, plain, 1000, middle).Width + 4 * scale;
                    key = withKey ? measure.MeasureString("F9", small, 1000, middle).Width + 12 * scale : 0;
                }
                float high = High * scale, sign = 26 * scale, button = 12 * scale + 16 * scale + text + (withKey ? key + 8 * scale : 0) + 12 * scale;
                Size size = new Size((int)Math.Ceiling(12 * scale + sign + 9 * scale + name + 14 * scale + button + 9 * scale), (int)Math.Ceiling(high));
                Bitmap picture = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppPArgb);
                using (Graphics graphics = Graphics.FromImage(picture))
                {
                    graphics.SmoothingMode = SmoothingMode.AntiAlias;
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;      // the finer kind needs a ground that is not see-through
                    using (GraphicsPath shape = Pill.Round(new RectangleF(1, 1, size.Width - 3, size.Height - 3), 14 * scale))
                    using (Brush ground = new SolidBrush(Color.FromArgb(246, 9, 16, 38)))
                    using (Pen edge = new Pen(Color.FromArgb(255, 47, 99, 190), Math.Max(1, scale)))
                    {
                        graphics.FillPath(ground, shape);
                        graphics.DrawPath(edge, shape);
                    }
                    float left = 12 * scale;
                    IntPtr own = Native.LoadImageW(Native.GetModuleHandleW(null), new IntPtr(32512), 1, (int)(32 * scale), (int)(32 * scale), 0);
                    if (own != IntPtr.Zero)
                    {
                        using (Icon icon = Icon.FromHandle(own))
                        using (Bitmap mark = icon.ToBitmap()) graphics.DrawImage(mark, left, (high - sign) / 2, sign, sign);
                        Native.DestroyIcon(own);
                    }
                    left += sign + 9 * scale;
                    graphics.DrawString("TikNova", bold, Brushes.White, new RectangleF(left, 0, name, high), middle);
                    left += name + 14 * scale;
                    RectangleF place = new RectangleF(left, 9 * scale, button, high - 19 * scale);
                    using (GraphicsPath shape = Pill.Round(place, 9 * scale))
                    using (Brush blue = new LinearGradientBrush(place, Color.FromArgb(255, 37, 99, 235), Color.FromArgb(255, 14, 165, 233), 0f)) graphics.FillPath(blue, shape);
                    float line = place.Top + place.Height / 2;
                    left += 12 * scale;
                    using (Pen arrow = new Pen(Color.White, 2 * scale))
                    {
                        arrow.StartCap = arrow.EndCap = LineCap.Round;
                        arrow.LineJoin = LineJoin.Round;
                        graphics.DrawLine(arrow, left, line, left + 10 * scale, line);
                        graphics.DrawLines(arrow, new[] { new PointF(left + 4 * scale, line - 4 * scale), new PointF(left, line), new PointF(left + 4 * scale, line + 4 * scale) });
                    }
                    left += 16 * scale;
                    graphics.DrawString(word, plain, Brushes.White, new RectangleF(left, place.Top, text, place.Height), middle);
                    if (withKey)
                    {
                        left += text + 8 * scale;
                        RectangleF around = new RectangleF(left, line - 9 * scale, key, 18 * scale);
                        using (GraphicsPath shape = Pill.Round(around, 4 * scale))
                        using (Pen edge = new Pen(Color.FromArgb(170, 255, 255, 255), Math.Max(1, scale))) graphics.DrawPath(edge, shape);
                        graphics.DrawString("F9", small, Brushes.White, around, middle);
                    }
                }
                return picture;
            }
        }
    }

    // ── The control panel beside a game ─────────────────────────────────────

    /// While TikNova's window is the control panel (tiknova/cockpit.py), it lies over a game that is streamed, and so do the windows of this program.
    /// Windows leaves them out of every recording then. One that it does not leave out is not shown.
    static class Veil
    {
        const uint Unseen = 0x11, LeastBuild = 19041;                     // WDA_EXCLUDEFROMCAPTURE, and the first Windows that knows it (Windows 10, version 2004)
        public static volatile bool On;
        static readonly List<IntPtr> refused = new List<IntPtr>();
#if TRIAL
        /// tests/real_cockpit.py builds this program once more for itself and takes the mark off: only then can it see what is shown, and only then is
        /// it proven that a copy of the screen would have it. The program people get has none of this.
        static readonly bool bare = Environment.GetEnvironmentVariable("TIKNOVA_TRIAL") == "bare";
#endif

        public static void Set(bool on)
        {
            On = on;
            if (on) Native.DisableProcessWindowsGhosting();               // should this program hang, Windows would lay a copy of its windows over them, and a copy has no mark
            refused.Clear();
            Surface.Veiled();
            Page.Still();
            Say(on ? "veiled 1" : "veiled 0");
            if (!on) Cover.Go();
        }

        /// A window that is there without the panel as well: hidden from recordings for as long as it is open.
        public static void Over(IntPtr window)
        {
            if (window == IntPtr.Zero) return;
            if (!On) Native.SetWindowDisplayAffinity(window, 0);
            else if (!Hide(window)) refused.Add(window);
        }

        public static bool Refused(IntPtr window)
        {
            return refused.Contains(window);
        }

        /// Hide a window from recordings for good. Only what Windows says of it afterwards counts. A Windows older than this mark takes it for another
        /// one, which paints the window as a black box into every recording. So there it is not even tried, and a mark that did not hold is taken off.
        public static bool Hide(IntPtr window)
        {
#if TRIAL
            if (bare) return true;
#endif
            if (Computer.Edition().Build < LeastBuild) return false;
            uint mark;
            bool set = Native.SetWindowDisplayAffinity(window, Unseen);
            int why = set ? 0 : Marshal.GetLastWin32Error();
            bool hidden = Native.GetWindowDisplayAffinity(window, out mark) && mark == Unseen;
            if (hidden) return true;
            Native.SetWindowDisplayAffinity(window, 0);
            Fault("mark " + window, "Windows does not hide a window of the preview from recordings: SetWindowDisplayAffinity " + (set ? "done" : "refused (" + why + ")") + ", it says " + mark);
            return false;
        }
    }

    /// The picture of the game in the control panel, shown by Windows itself like the phone preview of LIVE Studio, and the sign on it that says who is
    /// driving. A click on it leads back to the game.
    static class Beside
    {
        const int High = 52, Strip = 72;                                  // the sign, and the room below the picture where it cannot lie on it
        static readonly Pill sign = new Pill();
        static IntPtr window, source, number;                             // number: of the thumbnail
        static bool refused;
        static double[] place;
        static Rectangle lies;
        static Size room, shape, size;                                    // of the place, of the game, of the sign
        static Bitmap below;                                              // the sign, where Windows would not hide it: then it stands in the window of the picture
        static string drives = "", play = "", key = "", said = "";

        public static string Drives { set { drives = value; } }
        public static string Play { set { play = value; } }
        public static string Key { set { key = value.Trim(); } }

        /// Whether F8 in one of our windows means the control panel.
        public static bool Hears { get { return Veil.On && key != ""; } }

        public static bool Is(IntPtr one)
        {
            return one != IntPtr.Zero && (one == window || one == sign.Window);
        }

        /// TikNova brings the game to the front, and Windows lets it: the last click or key was here.
        public static void Press()
        {
            Native.AllowSetForegroundWindow(0xFFFFFFFF);                  // ASFW_ANY
            Say("pressed F8");
        }

        public static void Show(string[] words)
        {
            IntPtr wanted = IntPtr.Zero;
            place = null;
            if (words.Length > 5)
            {
                wanted = new IntPtr(long.Parse(words[1], CultureInfo.InvariantCulture));
                place = new double[4];
                for (int at = 0; at < 4; at++) place[at] = double.Parse(words[at + 2], CultureInfo.InvariantCulture);
            }
            if (wanted != source)
            {
                Free();
                source = wanted;
                said = "";
            }
            Settle();
        }

        static void State(string line)
        {
            if (line != said) Say(said = line);
        }

        /// Put it where it belongs. Four times a second, and at every step of TikNova's window.
        public static void Settle()
        {
            Rectangle belongs = Rectangle.Empty;
            if (Gone || source == IntPtr.Zero || !Surface.Spot(place, out belongs))
            {
                Hide();
                return;
            }
            if (!Native.IsWindow(source))
            {
                Hide();
                Free();
                State("game missing");
                return;
            }
            if (window == IntPtr.Zero)
            {
                window = Make(0x80 | 0x08000000, unchecked((int)0x80000000), TikNova);      // tool, never active
                int square = 1, none = unchecked((int)0xFFFFFFFE);        // DWMWCP_DONOTROUND, DWMWA_COLOR_NONE; Windows 10 knows neither, which is no fault
                Native.DwmSetWindowAttribute(window, 33, ref square, 4);
                Native.DwmSetWindowAttribute(window, 34, ref none, 4);
                refused = !Veil.Hide(window);
                sign.Open(0, window);
            }
            if (refused)
            {
                State("game failed not hidden from recordings");
                return;
            }
            bool moved = belongs != lies;
            lies = belongs;
            if (sign.IsNew(drives + "|" + play + "|" + key + "|" + lies.Width)) Paint();
            if (!Fit())
            {
                Hide();                                                   // the page says why there is no picture
                return;
            }
            if (moved || !Native.IsWindowVisible(window)) Native.SetWindowPos(window, IntPtr.Zero, lies.X, lies.Y, lies.Width, lies.Height, Native.SameOrder | Native.Asleep | Native.Shown);
            if (sign.Hidden) sign.Lay(lies.Left + (lies.Width - size.Width) / 2, lies.Bottom - size.Height - (int)(14 * Computer.Scale), IntPtr.Zero, Native.SameOrder);
            State("game on");
        }

        static void Hide()
        {
            sign.Hide();
            if (window != IntPtr.Zero && Native.IsWindowVisible(window)) Native.ShowWindow(window, 0);
        }

        static void Free()
        {
            room = shape = Size.Empty;
            if (number == IntPtr.Zero) return;
            Native.DwmUnregisterThumbnail(number);                        // fails when the game is gone already, which is no fault
            number = IntPtr.Zero;
        }

        /// As high as the place, with the middle of a wide game: so one sees who drives, and not the display in the corners. False if there is no picture.
        static bool Fit()
        {
            if (number == IntPtr.Zero)
            {
                IntPtr made;
                int registered = Native.DwmRegisterThumbnail(window, source, out made);
                Log("game", "the picture of the game, DwmRegisterThumbnail: " + Code(registered));
                if (registered != 0)
                {
                    State("game failed " + Code(registered));
                    return false;
                }
                number = made;
            }
            Size have = new Size(lies.Width, lies.Height - (below == null ? 0 : (int)(Strip * Computer.Scale))), wanted = Computer.Inside(source);
            if (wanted.Width < 1 || wanted.Height < 1) wanted = shape;    // minimised it has no inside: as it was
            if (wanted.IsEmpty || have.Width < 1 || have.Height < 1) return false;
            if (have == room && wanted == shape) return true;
            int[] cut = Judge.Cut(wanted.Width, wanted.Height, have.Width, have.Height);
            Native.Look look = new Native.Look();
            look.Which = 1 | 2 | 4 | 8 | 16;                              // where, which part, how strong, whether it is seen, only the inside without the title bar of Windows
            look.From.Left = cut[0];
            look.From.Top = 0;
            look.From.Right = cut[1];
            look.From.Bottom = wanted.Height;
            look.Into.Left = cut[2];
            look.Into.Top = 0;
            look.Into.Right = cut[3];
            look.Into.Bottom = have.Height;
            look.Strength = 255;
            look.Visible = 1;
            look.OnlyInside = 1;
            int result = Native.DwmUpdateThumbnailProperties(number, ref look);
            Log("part", "the picture of the game, DwmUpdateThumbnailProperties: " + Code(result) + ", of " + wanted.Width + " x " + wanted.Height + " the part from " + cut[0] + " to " + cut[1] + " in a place of " + have.Width + " x " + have.Height);
            if (result != 0)
            {
                Free();
                State("game failed " + Code(result));
                return false;
            }
            room = have;
            shape = wanted;
            return true;
        }

        // The sign

        static void Paint()
        {
            Bitmap picture = Draw();
            size = picture.Size;
            if (sign.Hidden)
            {
                using (picture) sign.Put(picture);
                return;
            }
            if (below != null) below.Dispose();
            below = picture;
            Native.InvalidateRect(window, IntPtr.Zero, true);
        }

        public static void Write(IntPtr which)
        {
            Native.Painting painting;
            IntPtr paper = Native.BeginPaint(which, out painting);
            try
            {
                if (which != window || below == null) return;
                using (Graphics graphics = Graphics.FromHdc(paper))
                    graphics.DrawImage(below, (lies.Width - below.Width) / 2, lies.Height - ((int)(Strip * Computer.Scale) + below.Height) / 2, below.Width, below.Height);
            }
            finally { Native.EndPaint(which, ref painting); }
        }

        /// Smaller where the place is narrow or the language long.
        static Bitmap Draw()
        {
            float scale = Computer.Scale, most = lies.Width - 24 * scale;
            Bitmap picture = Draw(scale);
            if (picture.Width <= most) return picture;
            float smaller = Math.Max(scale * .6f, scale * most / picture.Width);
            picture.Dispose();
            return Draw(smaller);
        }

        static Bitmap Draw(float scale)
        {
            using (Font bold = new Font("Segoe UI", 16 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font plain = new Font("Segoe UI", 15 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font small = new Font("Segoe UI", 12 * scale, FontStyle.Bold, GraphicsUnit.Pixel))
            using (StringFormat middle = new StringFormat(StringFormat.GenericTypographic))
            {
                middle.Alignment = middle.LineAlignment = StringAlignment.Center;
                middle.FormatFlags |= StringFormatFlags.NoWrap;
                float text, back, sign;
                using (Bitmap nothing = new Bitmap(1, 1))
                using (Graphics measure = Graphics.FromImage(nothing))
                {
                    text = measure.MeasureString(drives, bold, 2000, middle).Width + 4 * scale;
                    back = measure.MeasureString(play, plain, 2000, middle).Width + 4 * scale;
                    sign = key == "" ? 0 : measure.MeasureString(key, small, 1000, middle).Width + 14 * scale;
                }
                float high = High * scale, robot = 24 * scale, line = (high - 1) / 2, left = 20 * scale;
                Bitmap picture = new Bitmap((int)Math.Ceiling(left + robot + 10 * scale + text + 18 * scale + (sign > 0 ? sign + 8 * scale : 0) + back + 20 * scale), (int)Math.Ceiling(high), PixelFormat.Format32bppPArgb);
                using (Graphics graphics = Graphics.FromImage(picture))
                {
                    graphics.SmoothingMode = SmoothingMode.AntiAlias;
                    graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;      // the finer kind needs a ground that is not see-through
                    using (GraphicsPath shape = Pill.Round(new RectangleF(1, 1, picture.Width - 3, picture.Height - 3), (picture.Height - 3) / 2f))
                    using (Brush ground = new SolidBrush(Color.FromArgb(222, 30, 23, 27)))
                    using (Pen edge = new Pen(Color.FromArgb(70, 255, 222, 184), Math.Max(1, scale)))
                    {
                        graphics.FillPath(ground, shape);
                        graphics.DrawPath(edge, shape);
                    }
                    Robot(graphics, left, line - robot / 2, robot / 24);
                    left += robot + 10 * scale;
                    graphics.DrawString(drives, bold, Brushes.White, new RectangleF(left, 0, text, high), middle);
                    left += text + 18 * scale;
                    if (sign > 0)
                    {
                        RectangleF around = new RectangleF(left, line - 11 * scale, sign, 22 * scale);
                        using (GraphicsPath shape = Pill.Round(around, 5 * scale))
                        using (Pen edge = new Pen(Color.FromArgb(150, 255, 255, 255), Math.Max(1, scale))) graphics.DrawPath(edge, shape);
                        graphics.DrawString(key, small, Brushes.White, around, middle);
                        left += sign + 8 * scale;
                    }
                    using (Brush ink = new SolidBrush(Color.FromArgb(255, 236, 226, 220))) graphics.DrawString(play, plain, ink, new RectangleF(left, 0, back, high), middle);
                }
                return picture;
            }
        }

        /// A small head of a robot, 24 by 24 at a scale of 1.
        static void Robot(Graphics graphics, float left, float top, float scale)
        {
            using (Brush green = new SolidBrush(Color.FromArgb(255, 110, 231, 183)))
            using (Brush dark = new SolidBrush(Color.FromArgb(255, 30, 23, 27)))
            {
                using (GraphicsPath head = Pill.Round(new RectangleF(left + 4 * scale, top + 7 * scale, 16 * scale, 13 * scale), 3.5f * scale)) graphics.FillPath(green, head);
                graphics.FillRectangle(green, left + 11 * scale, top + 3 * scale, 2 * scale, 4 * scale);
                graphics.FillEllipse(green, left + 10 * scale, top + 1.5f * scale, 4 * scale, 4 * scale);
                graphics.FillRectangle(green, left + 1 * scale, top + 11 * scale, 2 * scale, 6 * scale);
                graphics.FillRectangle(green, left + 21 * scale, top + 11 * scale, 2 * scale, 6 * scale);
                graphics.FillEllipse(dark, left + 7.5f * scale, top + 10.5f * scale, 3.4f * scale, 3.4f * scale);
                graphics.FillEllipse(dark, left + 13.1f * scale, top + 10.5f * scale, 3.4f * scale, 3.4f * scale);
                graphics.FillRectangle(dark, left + 9 * scale, top + 16 * scale, 6 * scale, 1.6f * scale);
            }
        }
    }

    // ── The computer ────────────────────────────────────────────────────────

    static class Computer
    {
        static float scale;

        /// How much Windows enlarges, as this program counts: the same on every screen, Windows does the rest.
        public static float Scale
        {
            get
            {
                if (scale == 0)
                    using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero)) scale = Math.Max(1, screen.DpiX / 96);
                return scale;
            }
        }

        /// The inside of a window of another program in the dots it really has, also on a screen that is enlarged differently.
        public static Size Inside(IntPtr window)
        {
            Native.Box box;
            IntPtr before = IntPtr.Zero;
            try { before = Native.SetThreadDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { }                       // before Windows 10 1607
            try { return Native.GetClientRect(window, out box) ? new Size(box.Right, box.Bottom) : Size.Empty; }
            finally { if (before != IntPtr.Zero) Native.SetThreadDpiAwarenessContext(before); }
        }

        /// Which Windows this is. Nothing but zeros where it does not say.
        public static Native.Edition Edition()
        {
            Native.Edition edition = new Native.Edition();
            edition.Size = (uint)Marshal.SizeOf(typeof(Native.Edition));
            Native.RtlGetVersion(ref edition);
            return edition;
        }

        public static void Tell()
        {
            Native.Edition edition = Edition();
            Dictionary<IntPtr, string> screens = Screens();
            Log("computer", "Windows " + edition.Major + "." + edition.Minor + "." + edition.Build + ", screens: " + string.Join("; ", screens.Values) + ", this program counts with " + Math.Round(Scale * 100) + " %, TikNova's window: " + Describe(TikNova));
        }

        /// Every screen with its number, its size as this program counts and how much it is really enlarged.
        static Dictionary<IntPtr, string> Screens()
        {
            Dictionary<IntPtr, string> screens = new Dictionary<IntPtr, string>();
            Native.EachScreen each = delegate(IntPtr monitor, IntPtr paper, IntPtr box, IntPtr nothing)
            {
                Native.Box all = Native.ScreenOf(monitor).All;
                screens[monitor] = "screen " + (screens.Count + 1) + " " + (all.Right - all.Left) + " x " + (all.Bottom - all.Top) + " at " + all.Left + "," + all.Top + " with " + Enlarged(monitor);
                return true;
            };
            Native.EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, each, IntPtr.Zero);
            GC.KeepAlive(each);
            return screens;
        }

        /// This program is told every size as if all screens were enlarged like the first one. Asked once without that, the difference says how it is.
        static string Enlarged(IntPtr monitor)
        {
            try
            {
                Native.Box told = Native.ScreenOf(monitor).All, real;
                IntPtr before = Native.SetThreadDpiAwarenessContext(new IntPtr(-4));      // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, for this question only
                if (before == IntPtr.Zero) return "unknown size";
                try { real = Native.ScreenOf(monitor).All; }
                finally { Native.SetThreadDpiAwarenessContext(before); }
                return Math.Round(Scale * 100.0 * (real.Right - real.Left) / Math.Max(1, told.Right - told.Left)) + " %";
            }
            catch (EntryPointNotFoundException) { return "unknown size"; }                 // before Windows 10 1607
        }

        /// A window for the log. A title in full only if it is one of those this program looks for: others are nobody's business.
        public static string Describe(IntPtr window)
        {
            string title = Programs.TitleOf(window);
            bool ours = window == TikNova;
            foreach (string known in new[] { "LIVE Studio", "OBS", "Projector", "Preview" }) ours = ours || title.Contains(known);
            Native.Box box;
            Native.GetWindowRect(window, out box);
            Size size = Programs.SizeOf(window);
            string screen;
            if (!Screens().TryGetValue(Native.MonitorFromWindow(window, 2), out screen)) screen = "no screen";
            else screen = screen.Substring(0, screen.IndexOf(' ', 7)) + " with " + Enlarged(Native.MonitorFromWindow(window, 2));
            return "class " + Programs.ClassOf(window) + ", " + (ours ? "\"" + title + "\"" : "a title of " + title.Length + " letters") + ", " + size.Width + " x " + size.Height + " at " + box.Left + "," + box.Top + ", " + screen;
        }
    }

    /// Work for the thread of the windows, in the order it comes.
    sealed class Turns : SynchronizationContext
    {
        readonly Queue<KeyValuePair<SendOrPostCallback, object>> waiting = new Queue<KeyValuePair<SendOrPostCallback, object>>();

        public override void Post(SendOrPostCallback work, object with)
        {
            lock (waiting) waiting.Enqueue(new KeyValuePair<SendOrPostCallback, object>(work, with));
            Native.PostMessageW(Surface.Card, Native.Turn, IntPtr.Zero, IntPtr.Zero);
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
                try { next.Key(next.Value); }
                catch (Exception error) { Fault("turn", InOneLine(error)); }      // one that fails must not cost the others theirs
            }
        }
    }
}

/// What is needed of Windows. Not called Windows: a part of .NET is, and the compiler takes offence.
static class Native
{
    public const uint Destroyed = 0x0002, Focus = 0x0007, Paint = 0x000F, Closing = 0x0010, Pointer = 0x0020, Clicked = 0x0021, Limits = 0x0024, Changed = 0x0047, Screens = 0x007E, Pressed = 0x0100, Clock = 0x0113, LeftUp = 0x0202, MoveBegins = 0x0231, MoveEnds = 0x0232, Hotkey = 0x0312, Turn = 0x8000;
    public const uint SameSize = 0x0001, SamePlace = 0x0002, SameOrder = 0x0004, Asleep = 0x0010, NewFrame = 0x0020, Shown = 0x0040, Unasked = 0x4000;      // Unasked: SWP_ASYNCWINDOWPOS, nobody waits for the other program

    public delegate IntPtr Procedure(IntPtr window, uint message, IntPtr first, IntPtr second);
    public delegate void Happened(IntPtr hook, uint what, IntPtr window, int part, int child, uint thread, uint time);
    [return: MarshalAs(UnmanagedType.Bool)] public delegate bool Each(IntPtr window, IntPtr nothing);
    [return: MarshalAs(UnmanagedType.Bool)] public delegate bool EachScreen(IntPtr monitor, IntPtr paper, IntPtr box, IntPtr nothing);

    [StructLayout(LayoutKind.Sequential)]
    public struct Box { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct Extent { public int Wide, High; }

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

    /// PAINTSTRUCT, 72 bytes.
    [StructLayout(LayoutKind.Sequential)]
    public struct Painting
    {
        public IntPtr Paper;
        public int Erase;
        public Box Where;
        public int Restore, Update;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 32)] public byte[] Rest;
    }

    /// DWM_THUMBNAIL_PROPERTIES: dwmapi.h packs it without gaps, 45 bytes.
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    public struct Look
    {
        public uint Which;
        public Box Into, From;
        public byte Strength;
        public int Visible, OnlyInside;
    }

    /// BLENDFUNCTION
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    public struct Blend { public byte Way, Flags, Strength, Alpha; }

    /// BITMAPINFOHEADER and one colour, 44 bytes.
    [StructLayout(LayoutKind.Sequential)]
    public struct Sheet
    {
        public uint Size;
        public int Width, Height;
        public ushort Planes, Bits;
        public uint Compression, Whole;
        public int Across, Down;
        public uint Used, Important, Colour;
    }

    /// OSVERSIONINFOW, 276 bytes.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct Edition
    {
        public uint Size, Major, Minor, Build, Platform;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Pack;
    }

    public static Screen ScreenOf(IntPtr monitor)
    {
        Screen screen = new Screen();
        screen.Size = (uint)Marshal.SizeOf(typeof(Screen));
        GetMonitorInfoW(monitor, ref screen);
        return screen;
    }

    [DllImport("advapi32.dll", SetLastError = true)] public static extern bool GetTokenInformation(IntPtr token, int what, out int value, int size, out int needed);
    [DllImport("advapi32.dll", SetLastError = true)] public static extern bool OpenProcessToken(IntPtr process, uint rights, out IntPtr token);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr window, int what, out int value, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmQueryThumbnailSourceSize(IntPtr thumbnail, out Extent size);
    [DllImport("dwmapi.dll")] public static extern int DwmRegisterThumbnail(IntPtr into, IntPtr from, out IntPtr thumbnail);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmUnregisterThumbnail(IntPtr thumbnail);
    [DllImport("dwmapi.dll")] public static extern int DwmUpdateThumbnailProperties(IntPtr thumbnail, ref Look look);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr paper);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateDIBSection(IntPtr paper, ref Sheet how, uint colours, out IntPtr dots, IntPtr file, uint from);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateSolidBrush(int colour);
    [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr paper);
    [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr thing);
    [DllImport("gdi32.dll")] public static extern bool GdiFlush();
    [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr paper, IntPtr thing);
    [DllImport("gdi32.dll")] public static extern bool SetBrushOrgEx(IntPtr paper, int x, int y, IntPtr before);
    [DllImport("gdi32.dll")] public static extern int SetStretchBltMode(IntPtr paper, int how);
    [DllImport("gdi32.dll")] public static extern bool StretchBlt(IntPtr into, int x, int y, int width, int height, IntPtr from, int fromX, int fromY, int fromWidth, int fromHeight, uint how);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr thing);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string name);
    [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint rights, bool inherit, uint process);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool QueryFullProcessImageNameW(IntPtr process, uint how, StringBuilder path, ref uint size);
    [DllImport("ntdll.dll")] public static extern int RtlGetVersion(ref Edition edition);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(uint process);
    [DllImport("user32.dll")] public static extern IntPtr BeginPaint(IntPtr window, out Painting painting);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref Point place);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateWindowExW(int more, string kind, string title, int style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr program, IntPtr with);
    [DllImport("user32.dll")] public static extern IntPtr DefWindowProcW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr icon);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern void DisableProcessWindowsGhosting();
    [DllImport("user32.dll")] public static extern IntPtr DispatchMessageW(ref Message message);
    [DllImport("user32.dll")] public static extern bool EnableWindow(IntPtr window, bool on);
    [DllImport("user32.dll")] public static extern bool EndPaint(IntPtr window, ref Painting painting);
    [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr paper, IntPtr box, EachScreen each, IntPtr with);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool EnumWindows(Each each, IntPtr with);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint which);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window, out Box box);
    [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern short GetKeyState(int key);
    [DllImport("user32.dll")] public static extern int GetMessageW(out Message message, IntPtr window, uint from, uint to);
    [DllImport("user32.dll")] public static extern bool GetMonitorInfoW(IntPtr monitor, ref Screen screen);
    [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr window, uint which);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool GetWindowDisplayAffinity(IntPtr window, out uint affinity);
    [DllImport("user32.dll")] public static extern IntPtr GetWindowLongPtrW(IntPtr window, int what);
    [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr window, ref Placement placement);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Box box);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr window, StringBuilder title, int size);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] public static extern bool InvalidateRect(IntPtr window, IntPtr box, bool erase);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr LoadCursorW(IntPtr program, IntPtr number);
    [DllImport("user32.dll")] public static extern IntPtr LoadIconW(IntPtr program, IntPtr number);
    [DllImport("user32.dll")] public static extern IntPtr LoadImageW(IntPtr program, IntPtr number, uint kind, int width, int height, uint how);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromRect(ref Box box, uint otherwise);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr window, uint otherwise);
    [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern void PostQuitMessage(int code);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern ushort RegisterClassExW(ref Kind kind);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool RegisterHotKey(IntPtr window, int number, uint with, uint key);
    [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr window, IntPtr paper);
    [DllImport("user32.dll")] public static extern IntPtr SetCursor(IntPtr cursor);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr SetTimer(IntPtr window, IntPtr number, uint milliseconds, IntPtr procedure);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool SetWindowDisplayAffinity(IntPtr window, uint affinity);
    [DllImport("user32.dll")] public static extern IntPtr SetWindowLongPtrW(IntPtr window, int what, IntPtr value);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool SetWindowPos(IntPtr window, IntPtr behind, int x, int y, int width, int height, uint how);
    [DllImport("user32.dll")] public static extern IntPtr SetWinEventHook(uint from, uint to, IntPtr module, Happened happened, uint process, uint thread, uint how);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool ShowWindowAsync(IntPtr window, int how);
    [DllImport("user32.dll")] public static extern bool TranslateMessage(ref Message message);
    [DllImport("user32.dll")] public static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr window, int number);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool UpdateLayeredWindow(IntPtr window, IntPtr into, IntPtr place, ref Extent size, IntPtr from, ref Point corner, int colour, ref Blend blend, uint how);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point place);
}
