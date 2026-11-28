// "File Organizer.exe": the app as a Windows program. It starts the bundled server hidden (no
// console window) and shows File Organizer in its own window: Microsoft Edge in app mode (part of
// Windows 10/11; no address bar or tabs). Closing that window stops the app.
// Built by tools/package.js with the C# compiler that comes with Windows (no download).
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Launcher
{
    const string Url = "http://127.0.0.1:4317/";

    [STAThread]
    static int Main()
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string node = Path.Combine(dir, "runtime", "node.exe");
        if (!File.Exists(node) || !File.Exists(Path.Combine(dir, "server.js")))
            return Fail("Some files of File Organizer are missing. Keep everything in its folder together.");

        // Already running (another File Organizer window): just open one more window onto it.
        Process server = null;
        if (!Responds())
        {
            var psi = new ProcessStartInfo(node, "server.js")
            {
                WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true,
            };
            psi.EnvironmentVariables["NO_BROWSER"] = "1"; // this program opens the window itself
            server = Process.Start(psi);
            var errors = new StringBuilder();
            server.ErrorDataReceived += (s, e) => { if (e.Data != null) lock (errors) errors.AppendLine(e.Data); };
            server.BeginErrorReadLine();
            for (int i = 0; !Responds(); i++)
            {
                if (server.HasExited || i > 150) // 15 s
                {
                    string why = errors.ToString();
                    return Fail("File Organizer could not start.\n\n" + (why.Length > 1500 ? why.Substring(why.Length - 1500) : why));
                }
                Thread.Sleep(100);
            }
        }

        // Tests (NO_BROWSER set): run the server only, until it is stopped.
        if (Environment.GetEnvironmentVariable("NO_BROWSER") != null)
        {
            if (server != null) server.WaitForExit();
            return 0;
        }

        Process window = OpenWindow();
        if (window != null) window.WaitForExit();
        else MessageBox.Show("File Organizer is open in your web browser.\n\nClick OK to stop it when you are done.", "File Organizer");
        if (server != null && !server.HasExited) server.Kill();
        return 0;
    }

    // Edge in app mode with its own profile folder, so this window is its own program: its process
    // ends when the window is closed, and it leaves the user's normal Edge alone.
    static Process OpenWindow()
    {
        string edge = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe", "", null) as string;
        if (edge == null || !File.Exists(edge))
        {
            Process.Start(Url); // no Edge: the default browser
            return null;
        }
        string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "File Organizer", "window");
        return Process.Start(edge, "--app=" + Url + " --user-data-dir=\"" + profile + "\"" +
            " --no-first-run --no-default-browser-check --disable-sync --window-size=1280,820");
    }

    static bool Responds()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(Url + "api/status");
            req.Timeout = 500;
            req.Proxy = null;
            using (req.GetResponse()) return true;
        }
        catch { return false; }
    }

    static int Fail(string message)
    {
        MessageBox.Show(message, "File Organizer", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }
}
