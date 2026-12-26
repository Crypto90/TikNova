// Stands in for TikTok LIVE Studio in tests/real_preview.py, which compiles it as "TikTok LIVE Studio.exe": a wide main window, an upright one
// (the phone preview, red) and another upright one (the chat, blue). All of them are called "TikTok LIVE Studio" and change their colour ten times a second.
// A fourth one is there only when it is told so: a list without a title bar whose shape is exactly 9 to 16 (green).
//
//   it is told:  open <window> | close <window> | reset all | minimize <window> | maximize <window> | restore <window> | still <window> <0 or 1> | shy <window> <0 or 1> | quit
//                <window> is main, phone, chat or list; "shy" hides it from everything that captures the screen
//   it says:     ready | done <what it was told>
//
// Written for the compiler every Windows brings along, which knows C# up to version 5.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class StandIn
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr window, uint how);

    static readonly Dictionary<string, Form> open = new Dictionary<string, Form>();
    static readonly List<string> still = new List<string>();

    [STAThread]
    static void Main()
    {
        SetProcessDPIAware();
        Open("main");
        Open("phone");
        Open("chat");
        int step = 0;
        System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        timer.Interval = 100;
        timer.Tick += delegate
        {
            step = (step + 1) % 24;
            foreach (KeyValuePair<string, Form> one in open)
                if (!still.Contains(one.Key)) one.Value.BackColor = Paint(one.Key, step * 10);
        };
        timer.Start();
        Thread listener = new Thread(Listen);
        listener.IsBackground = true;
        listener.Start();
        Console.Out.WriteLine("ready");
        Console.Out.Flush();
        Application.Run();
    }

    static Color Paint(string name, int green)
    {
        return name == "phone" ? Color.FromArgb(255, green, 20) : name == "chat" ? Color.FromArgb(20, green, 255) : name == "list" ? Color.FromArgb(20, 255, green) : Color.FromArgb(120, green, 120);
    }

    static void Open(string name)
    {
        Form form = new Form();
        form.Text = "TikTok LIVE Studio";
        form.StartPosition = FormStartPosition.Manual;
        if (name == "list") form.FormBorderStyle = FormBorderStyle.None;
        form.ClientSize = name == "main" ? new Size(700, 420) : name == "phone" ? new Size(270, 480) : name == "chat" ? new Size(300, 460) : new Size(225, 400);
        form.Location = name == "main" ? new Point(120, 160) : name == "phone" ? new Point(200, 120) : new Point(480, 120);
        form.BackColor = Paint(name, 100);
        open[name] = form;
        form.Show();
    }

    static void Listen()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            string told = line;
            if (told == "quit") break;
            open["main"].BeginInvoke(new Action(delegate { Obey(told); }));
        }
        Environment.Exit(0);
    }

    static void Obey(string line)
    {
        string[] words = line.Split(' ');
        Form form;
        open.TryGetValue(words[1], out form);
        if (words[0] == "open") Open(words[1]);
        else if (words[0] == "reset")                                     // as it is after the first part of the test: the main window and the phone preview
        {
            foreach (string name in new string[] { "list", "chat", "phone" })
            {
                if (!open.TryGetValue(name, out form)) continue;
                open.Remove(name);
                form.Close();
            }
            still.Clear();
            open["main"].WindowState = FormWindowState.Normal;
            Open("phone");
        }
        else if (words[0] == "close")
        {
            open.Remove(words[1]);
            form.Close();
        }
        else if (words[0] == "minimize") form.WindowState = FormWindowState.Minimized;
        else if (words[0] == "maximize") form.WindowState = FormWindowState.Maximized;
        else if (words[0] == "restore") form.WindowState = FormWindowState.Normal;
        else if (words[0] == "still" && words[2] == "1") still.Add(words[1]);
        else if (words[0] == "still") still.Remove(words[1]);
        else if (words[0] == "shy") SetWindowDisplayAffinity(form.Handle, words[2] == "1" ? 1u : 0u);
        Console.Out.WriteLine("done " + line);
        Console.Out.Flush();
    }
}
