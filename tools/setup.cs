// "File-Organizer-Setup.exe": installs File Organizer for the signed-in user, with no admin rights.
// It unpacks the portable app (embedded as "app.zip") to %LOCALAPPDATA%\Programs\File Organizer,
// adds Desktop and Start menu shortcuts, and lists the app in Settings > Apps so it can be removed.
// The same source built without app.zip is "Uninstall File Organizer.exe", which Setup puts in
// the app's folder. Built by tools/package.js with the C# compiler that comes with Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup
{
    const string Name = "File Organizer";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\File Organizer";
    // Files the app keeps between runs (which sort Undo puts back); kept when updating.
    static readonly string[] State = { "last-run.json", "last-aside.json" };
    static bool silent; // /silent: no questions and no "open it now" (used by the tests)

    [STAThread]
    static int Main(string[] args)
    {
        silent = Array.Exists(args, a => a.Equals("/silent", StringComparison.OrdinalIgnoreCase));
        try
        {
            using (Stream zip = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
                return zip != null ? Install(zip) : Uninstall();
        }
        catch (Exception e)
        {
            return Say(Name + " Setup stopped: " + e.Message, MessageBoxIcon.Error, 1);
        }
    }

    // Puts the new version in place of the old one (keeping its state files), then adds the
    // shortcuts and the Settings > Apps entry.
    static int Install(Stream zip)
    {
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name);
        bool update = Directory.Exists(dir);
        if (!Ask((update ? "Update " : "Install ") + Name + " " + AppVersion.Text + "?\n\nIt goes in " + dir +
                 " (just for you, no admin rights needed) and adds shortcuts to the desktop and the Start menu.")) return 1;
        if (Running(dir)) return Say("Close " + Name + " first, then run Setup again.", MessageBoxIcon.Warning, 1);

        // Unpack next to the old copy first, so a failure leaves the old copy working.
        string fresh = dir + ".new", old = dir + ".old";
        DeleteDir(fresh); DeleteDir(old);
        using (var archive = new ZipArchive(zip)) archive.ExtractToDirectory(fresh);
        string unpacked = Path.Combine(fresh, Name); // the zip holds one "File Organizer" folder
        foreach (string f in State)
            if (File.Exists(Path.Combine(dir, f))) File.Copy(Path.Combine(dir, f), Path.Combine(unpacked, f), true);
        using (Stream u = Assembly.GetExecutingAssembly().GetManifestResourceStream("uninstall.exe"))
        using (Stream o = File.Create(Path.Combine(unpacked, "Uninstall " + Name + ".exe"))) u.CopyTo(o);
        if (update) Directory.Move(dir, old);
        Directory.Move(unpacked, dir);
        DeleteDir(fresh); DeleteDir(old);

        string exe = Path.Combine(dir, Name + ".exe");
        Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"), exe, dir);
        Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk"), exe, dir);
        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            k.SetValue("DisplayName", Name);
            k.SetValue("DisplayVersion", AppVersion.Text);
            k.SetValue("Publisher", "ishangupta08");
            k.SetValue("DisplayIcon", exe);
            k.SetValue("InstallLocation", dir);
            k.SetValue("UninstallString", "\"" + Path.Combine(dir, "Uninstall " + Name + ".exe") + "\"");
            k.SetValue("URLInfoAbout", "https://github.com/ishangupta08/File-Organizer");
            k.SetValue("NoModify", 1, RegistryValueKind.DWord);
            k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            k.SetValue("EstimatedSize", (int)(Size(new DirectoryInfo(dir)) / 1024), RegistryValueKind.DWord);
        }
        if (!silent && MessageBox.Show(Name + " " + AppVersion.Text + " is installed. Open it now?", Name,
                MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
            Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = dir });
        return 0;
    }

    // Removes the shortcuts, the Settings > Apps entry and the app's own folder. Sorted folders,
    // photos and their undo logs (in each sorted folder's _organizer) are not touched.
    static int Uninstall()
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        // Only ever remove a folder that holds File Organizer itself.
        if (!File.Exists(Path.Combine(dir, "server.js")) || !File.Exists(Path.Combine(dir, "runtime", "node.exe")))
            return Say("This is not a File Organizer folder, so nothing was removed.", MessageBoxIcon.Warning, 1);
        if (!Ask("Remove " + Name + " from this PC?\n\nYour photos and sorted folders stay as they are.")) return 1;
        if (Running(dir)) return Say("Close " + Name + " first, then try again.", MessageBoxIcon.Warning, 1);

        string exe = Path.Combine(dir, Name + ".exe");
        foreach (string lnk in new[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk") })
            if (File.Exists(lnk) && PointsTo(lnk, exe)) File.Delete(lnk);
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        // This program runs from the folder it removes, so a hidden command removes it just after it ends.
        Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"" + dir + "\"")
            { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
        return Say(Name + " was removed.", MessageBoxIcon.Information, 0);
    }

    // True when File Organizer from `dir` is running (its window program or its server).
    static bool Running(string dir)
    {
        foreach (string p in new[] { Name, "node" })
            foreach (Process proc in Process.GetProcessesByName(p))
            {
                try { if (proc.MainModule.FileName.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase)) return true; }
                catch { /* another user's process: not ours */ }
            }
        return false;
    }

    // Makes a .lnk shortcut through Windows' own scripting object (no extra library).
    static void Shortcut(string lnk, string target, string dir)
    {
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        object s = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
        Type t = s.GetType();
        t.InvokeMember("TargetPath", BindingFlags.SetProperty, null, s, new object[] { target });
        t.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, s, new object[] { dir });
        t.InvokeMember("IconLocation", BindingFlags.SetProperty, null, s, new object[] { target + ",0" });
        t.InvokeMember("Description", BindingFlags.SetProperty, null, s, new object[] { "Sort photos and find duplicates" });
        t.InvokeMember("Save", BindingFlags.InvokeMethod, null, s, null);
    }

    // True when the shortcut opens `target`, so Uninstall never removes a shortcut it did not make.
    static bool PointsTo(string lnk, string target)
    {
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        object s = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
        string path = (string)s.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, s, null);
        return string.Equals(path, target, StringComparison.OrdinalIgnoreCase);
    }

    // Removes a leftover temporary folder from an earlier, interrupted Setup.
    static void DeleteDir(string d) { if (Directory.Exists(d)) Directory.Delete(d, true); }

    // Total size of a folder in bytes, for the size Settings > Apps shows.
    static long Size(DirectoryInfo d)
    {
        long n = 0;
        foreach (FileInfo f in d.GetFiles("*", SearchOption.AllDirectories)) n += f.Length;
        return n;
    }

    // Asks a yes/no question; with /silent the answer is yes.
    static bool Ask(string q)
    {
        return silent || MessageBox.Show(q, Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;
    }

    // Shows a message (unless /silent) and returns `code` as the program's exit code.
    static int Say(string text, MessageBoxIcon icon, int code)
    {
        if (!silent) MessageBox.Show(text, Name, MessageBoxButtons.OK, icon);
        else Console.Error.WriteLine(text);
        return code;
    }
}
