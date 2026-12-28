// TikTok's public page of a LIVE on Windows, opened where nobody sees it, as a program of its own.
//
// TikNova starts it (tiknova/livepage.py) and talks to it in lines:
//   TikNovaReader.exe <folder of the browser> <the only place its browser may go to>
//   it is told:  script <in base64>                                  what listens in the page (static/js/live_ear.js), said once and before the first address
//                go <address>                                        load this page, also anew
//                ping <number> | close                               (the end of the input means that TikNova has ended)
//   it says:     ready <version of the engine>                       the engine runs and the script is in it
//                page on | page failed <code>
//                note <line of the script>
//                pong <number> | log <text> | fault <text>
//                failed <why>                                        and it ends: not-started or crashed
//
// It has no window: the page lies in the part of Windows where there is nothing to be seen, so no program can offer it for a recording. It plays
// no sound, loads neither pictures nor video, never leaves the place it was given, and forgets everything when it ends.
//
// What it never does: press a key or a button in the page, sign in, answer a question of the page, show itself under another name.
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
[assembly: AssemblyDescription("Reads TikTok's public page of a LIVE and shows nothing")]
[assembly: AssemblyCompany("TikNova")]
[assembly: AssemblyVersion(Game.Version)]
[assembly: AssemblyFileVersion(Game.Version)]

static class LivePage
{
    const int Wide = 1100, High = 800;                                    // like a small window on a computer
    const int Longest = 1400000;                                          // letters in one line of the script. A message of 1 MB, the largest it passes on, has 1398104 in base64
    static readonly IntPtr Nowhere = new IntPtr(-3);                      // HWND_MESSAGE: what belongs to it is on no screen and in no list of windows
    static readonly Native.Procedure procedure = Answer;                 // kept, or it would be tidied away while Windows still calls it
    static readonly Turns turns = new Turns();
    static readonly object speaking = new object();
    static readonly Dictionary<string, string> noted = new Dictionary<string, string>();
    static StreamWriter output;
    static IntPtr handle;                                                 // a window that only takes messages
    static string folder, origin;
    static string script = "", wanted = "";                               // wanted: the address that has not been loaded yet
    static CoreWebView2Environment engine;
    static CoreWebView2Controller browser;
    static bool taught, ready, there, small, ended;                       // there: the page that was asked for has begun, and it is not the one before it that speaks
    static ulong under, shown;                                            // the way to the page that counts, and the one that has brought something last
    static volatile bool gone;
    static int code;

    [STAThread]
    static int Main(string[] given)
    {
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false), 65536);
        output.AutoFlush = true;
        output.NewLine = "\n";
        try
        {
            if (given.Length < 2) throw new ArgumentException("TikNova starts this program and says where it may go");
            Native.SetProcessDPIAware();
            folder = given[0];
            origin = new Uri(given[1]).GetLeftPart(UriPartial.Authority) + "/";
            Open();
            SynchronizationContext.SetSynchronizationContext(turns);      // what is awaited goes on in this thread
            Browse();
            Start(Listen);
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
            Say("failed not-started");
            Say("fault " + InOneLine(error));
        }
        return code;
    }

    static void Start(ThreadStart work)
    {
        Thread thread = new Thread(work);
        thread.IsBackground = true;
        thread.Start();
    }

    // ── What is said ────────────────────────────────────────────────────────

    static void Say(string line)
    {
        lock (speaking)
        {
            try { output.WriteLine(line); }
            catch (IOException) { }                                       // TikNova has ended
            catch (ObjectDisposedException) { }
        }
    }

    /// For TikNova's log, only if it is something else than the last time about this. Never an address: there is a name in it.
    static void Log(string about, string text)
    {
        if (IsNew(about, text)) Say("log " + text);
    }

    static void Fault(string about, string text)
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

    /// Without the folder of whoever uses this computer: her name is in it, and the log may be sent to somebody.
    static string InOneLine(Exception error)
    {
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), text = error.GetType().Name + ": " + error.Message;
        return (home == "" ? text : text.Replace(home, "~")).Replace('\r', ' ').Replace('\n', ' ');
    }

    /// It cannot go on. TikNova reads the LIVE the way it was before.
    static void Fail(string why, string more)
    {
        if (gone) return;
        gone = true;
        code = 3;
        Say("fault " + more);
        Say("failed " + why);
        turns.Post(End, null);                                            // not in here: an engine that has crashed is just being taken apart
    }

    // ── The window nobody sees ──────────────────────────────────────────────

    static void Open()
    {
        IntPtr program = Native.GetModuleHandleW(null);
        Native.Kind kind = new Native.Kind();
        kind.Size = (uint)Marshal.SizeOf(typeof(Native.Kind));
        kind.Procedure = procedure;
        kind.Program = program;
        kind.Name = Game.Program;
        if (Native.RegisterClassExW(ref kind) == 0) throw new System.ComponentModel.Win32Exception();
        handle = Native.CreateWindowExW(0, Game.Program, Game.Name, 0, 0, 0, 0, 0, Nowhere, IntPtr.Zero, program, IntPtr.Zero);
        if (handle == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
    }

    /// Where the page lies. Nowhere, which the engine allows for a page that shall never be seen.
    static IntPtr Under()
    {
#if TRIAL
        // tests/real_livepage.py builds this program once more for itself, to try the other way: a real window far beside every screen, for the case that
        // an engine without one takes its page for hidden. The program people get has none of this.
        if (Environment.GetEnvironmentVariable("TIKNOVA_TRIAL") == "aside")
        {
            IntPtr aside = Native.CreateWindowExW(0x80 | 0x08000000, Game.Program, Game.Name, unchecked((int)0x80000000), -32000, -32000, Wide, High, IntPtr.Zero, IntPtr.Zero, Native.GetModuleHandleW(null), IntPtr.Zero);      // tool, never active, without a frame
            Native.ShowWindow(aside, 8);                                  // SW_SHOWNA
            return aside;
        }
#endif
        return Nowhere;
    }

    static IntPtr Answer(IntPtr window, uint message, IntPtr first, IntPtr second)
    {
        try
        {
            if (message == Native.Turn)
            {
                turns.Run();
                return IntPtr.Zero;
            }
            if (message == Native.Destroyed && window == handle)
            {
                Native.PostQuitMessage(0);
                return IntPtr.Zero;
            }
        }
        catch (Exception error)                                           // must not reach Windows
        {
            Fault("window", InOneLine(error));
        }
        return Native.DefWindowProcW(window, message, first, second);
    }

    static void End(object nothing)
    {
        if (ended) return;
        ended = gone = true;
        EndSoon();                                                        // first: an engine that hangs while it is closed must not keep the program
        CoreWebView2Controller old = browser;
        browser = null;
        try { if (old != null) old.Close(); }
        catch (Exception error) { Debug.WriteLine(error); }               // the engine may have ended before
        finally { Native.DestroyWindow(handle); }
    }

    /// The program ends by itself as soon as its window is gone. This is for an engine that does not come back from closing.
    static void EndSoon()
    {
        Start(delegate { Thread.Sleep(4000); Environment.Exit(code); });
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
        turns.Post(End, null);
        EndSoon();
    }

    static void Obey(object said)
    {
        string[] words = ((string)said).Split(' ');
        if (gone) return;
        try
        {
            if (words[0] == "ping") Say("pong " + words[1]);              // from here, so it also says that this thread does not hang
            else if (words[0] == "script")
            {
                script = Encoding.UTF8.GetString(Convert.FromBase64String(words[1]));
                Teach();
            }
            else if (words[0] == "go") Go(words[1]);
            else if (words[0] == "close") End(null);
            else Fault("line", "TikNova said something unknown: " + words[0]);
        }
        catch (Exception error)
        {
            Fault("line " + words[0], words[0] + ": " + InOneLine(error));
        }
    }

    // ── The page ────────────────────────────────────────────────────────────

    /// The place that was named at the start, and no other.
    static bool IsInside(string address)
    {
        return address.StartsWith(origin, StringComparison.OrdinalIgnoreCase);
    }

    static async void Browse()
    {
        try
        {
            Stopwatch time = Stopwatch.StartNew();
            // Nobody sees the page, and it must not notice: the engine slows down what is covered, and a socket that cannot say in time that it is there is closed.
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions("--disable-features=ElasticOverscroll,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling");
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, folder, options);
            if (gone) return;
            CoreWebView2ControllerOptions how = environment.CreateCoreWebView2ControllerOptions();
            how.IsInPrivateModeEnabled = true;                            // nothing of the page is left when this program has ended
            CoreWebView2Controller made = await environment.CreateCoreWebView2ControllerAsync(Under(), how);
            if (gone)                                                     // closed again meanwhile
            {
                made.Close();
                return;
            }
            engine = environment;
            browser = made;
            Prepare();
            Log("engine", "browser engine " + environment.BrowserVersionString + " ready after " + time.ElapsedMilliseconds + " ms, sound off: " + browser.CoreWebView2.IsMuted);
            Teach();
        }
        catch (Exception error)
        {
            Fail("not-started", "the browser engine for TikTok's page: " + InOneLine(error));
        }
    }

    static void Prepare()
    {
        CoreWebView2 page = browser.CoreWebView2;
        page.IsMuted = true;                                              // before anything can be heard: this sound would be on the stream. An engine that does not know this throws, and TikNova does without the page
        page.IsMutedChanged += delegate
        {
            if (!page.IsMuted) page.IsMuted = true;
        };
        browser.ShouldDetectMonitorScaleChanges = false;                  // else the page is only half as wide on a screen that is enlarged twice, and shows itself as on a phone
        browser.RasterizationScale = 1;
        browser.Bounds = new Rectangle(0, 0, Wide, High);
        browser.IsVisible = false;                                        // the engine has to be told that its page can be seen, and it only listens to a change (Seen in GameWindow.cs)
        browser.IsVisible = true;
        CoreWebView2Settings settings = page.Settings;
        settings.AreHostObjectsAllowed = false;
        settings.AreDevToolsEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.AreDefaultScriptDialogsEnabled = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.IsBuiltInErrorPageEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        page.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.Image);
        page.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.Media);
        page.AddWebResourceRequestedFilter("*://pull-*", CoreWebView2WebResourceContext.All);      // the video itself, which TikTok's player loads in pieces
        page.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs wish)
        {
            wish.Response = engine.CreateWebResourceResponse(null, 403, "Not here", "");
        };
        page.WebMessageReceived += Heard;
        page.NavigationStarting += Starts;
        page.FrameNavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs way)
        {
            if (!IsWeb(way.Uri)) way.Cancel = true;                       // a call for TikTok's app
        };
        page.ContentLoading += delegate(object sender, CoreWebView2ContentLoadingEventArgs way)
        {
            shown = way.NavigationId;
            if (shown == under && !way.IsErrorPage) there = true;         // said before the first script of the new page runs
        };
        page.NavigationCompleted += Arrived;
        page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs link) { link.Handled = true; };
        page.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs wish) { wish.State = CoreWebView2PermissionState.Deny; };
        page.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs what)
        {
            if (gone) return;
            string part = "a part of the browser engine has ended or hangs: " + what.ProcessFailedKind;
            if (what.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited || what.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Fail("crashed", part);
            else Fault("engine", part);                                   // the engine starts the others again by itself
        };
        // The newer ones. An engine that does not know one of them does not make TikNova do without the page.
        Perhaps("downloads", delegate
        {
            page.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs file)
            {
                file.Cancel = true;
                file.Handled = true;
                if (!there) Say("page failed download");
            };
        });
        Perhaps("calls for other programs", delegate
        {
            page.LaunchingExternalUriScheme += delegate(object sender, CoreWebView2LaunchingExternalUriSchemeEventArgs call) { call.Cancel = true; };
        });
        Perhaps("questions for a password", delegate                      // the engine would open a window for them
        {
            page.BasicAuthenticationRequested += delegate(object sender, CoreWebView2BasicAuthenticationRequestedEventArgs question) { question.Cancel = true; };
        });
        Perhaps("questions for a certificate", delegate
        {
            page.ClientCertificateRequested += delegate(object sender, CoreWebView2ClientCertificateRequestedEventArgs question)
            {
                question.Cancel = true;
                question.Handled = true;
            };
        });
    }

    static void Perhaps(string what, Action work)
    {
        try { work(); }
        catch (Exception error) { Log(what, "this browser engine cannot be asked about " + what + ": " + error.GetType().Name); }
    }

    static bool IsWeb(string address)
    {
        foreach (string kind in new[] { "http:", "https:", "about:", "blob:", "data:" })
            if (address.StartsWith(kind, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    /// The script goes into every page from the first one on. No page is loaded before that.
    static async void Teach()
    {
        if (browser == null || script == "" || taught) return;
        taught = true;
        try
        {
            await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(script);
            if (gone) return;
            ready = true;
            Say("ready " + engine.BrowserVersionString);
            Load();
        }
        catch (Exception error)
        {
            Fail("not-started", "the script for TikTok's page: " + InOneLine(error));
        }
    }

    static void Go(string address)
    {
        there = false;                                                    // what the page before still says does not count for this one
        under = 0;
        if (IsInside(address))
        {
            wanted = address;
            Load();
        }
        else Say("page failed elsewhere");
    }

    /// The address that is wanted, as soon as it is ready.
    static void Load()
    {
        if (!ready || wanted == "") return;
        string address = wanted;
        wanted = "";
        try
        {
            Save(false);
            browser.CoreWebView2.Navigate(address);
        }
        catch (Exception error)
        {
            Fault("load", "TikTok's page could not be loaded: " + InOneLine(error));
            Say("page failed not-loaded");
        }
    }

    static void Starts(object sender, CoreWebView2NavigationStartingEventArgs way)
    {
        if (IsInside(way.Uri))
        {
            under = way.NavigationId;
            return;
        }
        way.Cancel = true;
        Log("elsewhere", "TikTok's page wanted to go to another place, which is not allowed");
        if (!there) Say("page failed elsewhere");
    }

    static void Arrived(object sender, CoreWebView2NavigationCompletedEventArgs way)
    {
        if (gone || way.NavigationId != under) return;
        if (way.IsSuccess)
        {
            there = true;
            Say("page on");
        }
        else if (way.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;      // the page goes on to another one of its own, or it was refused and that is said already
        else if (!there || shown == under) Say("page failed " + Why(way));      // else it only asked for a file it did not get, and is still there
    }

    static string Why(CoreWebView2NavigationCompletedEventArgs way)
    {
        try { if (way.HttpStatusCode >= 400) return way.HttpStatusCode.ToString(CultureInfo.InvariantCulture); }
        catch (Exception) { }                                             // an older engine does not say it
        return way.WebErrorStatus.ToString();
    }

    /// The script in the page has said something, or any other script there: what comes out is one line, whatever it was, and TikNova looks at it closely.
    static void Heard(object sender, CoreWebView2WebMessageReceivedEventArgs message)
    {
        if (gone || !there || !IsInside(message.Source)) return;
        string line;
        try { line = message.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return; }                             // no plain words
        if (line.Length > Longest || !IsPlain(line))                      // our own script says nothing of that kind
        {
            Log("line", "a line of the page was left out: it is too long, or not of plain letters");
            return;
        }
        Say("note " + line);
        if (!small && line.StartsWith("data ", StringComparison.Ordinal)) Save(true);
    }

    /// Letters, digits and signs of the plainest kind: so no line can hold a second one.
    static bool IsPlain(string line)
    {
        foreach (char letter in line)
            if (letter < ' ' || letter > '~') return false;
        return line != "";
    }

    /// Once the messages come, the engine gives back memory it does not need for them. The scripts of the page go on as before.
    static void Save(bool now)
    {
        small = now;
        Perhaps("less memory", delegate { browser.CoreWebView2.MemoryUsageTargetLevel = now ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal; });
    }

    /// Work for this thread, in the order it comes.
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
                try { next.Key(next.Value); }
                catch (Exception error) { Fault("turn", InOneLine(error)); }      // one that fails must not cost the others theirs
            }
        }
    }
}

/// What is needed of Windows. Not called Windows: a part of .NET is, and the compiler takes offence.
static class Native
{
    public const uint Destroyed = 0x0002, Turn = 0x8000;

    public delegate IntPtr Procedure(IntPtr window, uint message, IntPtr first, IntPtr second);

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

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string name);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateWindowExW(int more, string kind, string title, int style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr program, IntPtr with);
    [DllImport("user32.dll")] public static extern IntPtr DefWindowProcW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr DispatchMessageW(ref Message message);
    [DllImport("user32.dll")] public static extern int GetMessageW(out Message message, IntPtr window, uint from, uint to);
    [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr window, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] public static extern void PostQuitMessage(int code);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern ushort RegisterClassExW(ref Kind kind);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
#if TRIAL
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
#endif
    [DllImport("user32.dll")] public static extern bool TranslateMessage(ref Message message);
}
