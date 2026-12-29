// Windows'ta saat yanındaki ikon ve her yerden çalışan kısayol. Bunlar için Windows'un kendi parçaları yeter:
// aşağıdaki C# metnini PowerShell çalıştırır, ayrı bir program indirilmez. Sunucu kapanınca ikon da gider.
// Sunucudan gelen satırlar: "S\t<iş var>\t<indirme var>\t<durum>" ve "K\t<değiştirici tuşlar>\t<tuş>\t<yazısı>\t<1: hızlı soru, 2: ekrandan sor>"
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR } from './store.js';

export function spawnWindowsTray() {
  const file = path.join(DATA_DIR, 'vesper-ikon.cs');
  fs.writeFileSync(file, `\ufeff${SOURCE}`);
  const run = `$ErrorActionPreference='Stop'; Add-Type -Path '${file.replace(/'/g, "''")}' -ReferencedAssemblies System.Windows.Forms,System.Drawing; [VesperTray]::Run()`;
  const bin = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return spawn(bin, ['-NoProfile', '-NonInteractive', '-STA', '-Command', run], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
}

// Eski Windows'taki derleyici de anlasın diye C# 5 ile sınırlı
const SOURCE = String.raw`using System;
using System.Collections.Specialized;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class VesperKey : NativeWindow
{
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
    public event Action<int> Pressed;

    public VesperKey() { CreateHandle(new CreateParams()); }

    public bool Set(int id, uint modifiers, uint key)
    {
        UnregisterHotKey(Handle, id);
        return key == 0 || RegisterHotKey(Handle, id, modifiers | 0x4000, key);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x0312 && Pressed != null) Pressed(m.WParam.ToInt32());
        base.WndProc(ref m);
    }
}

// Ekranin donmus goruntusu uzerinde fareyle bir yer sectirir. Esc ya da sag tus vazgecer.
public class VesperShot : Form
{
    readonly Bitmap screen;
    Point from;
    Rectangle area;
    bool dragging;

    public VesperShot()
    {
        Rectangle all = SystemInformation.VirtualScreen;
        screen = new Bitmap(all.Width, all.Height);
        using (Graphics g = Graphics.FromImage(screen)) g.CopyFromScreen(all.Location, Point.Empty, all.Size);
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = all;
        TopMost = true;
        ShowInTaskbar = false;
        DoubleBuffered = true;
        KeyPreview = true;
        Cursor = Cursors.Cross;
    }

    public string Cut()
    {
        if (area.Width < 4 || area.Height < 4) return "";
        using (Bitmap part = screen.Clone(area, PixelFormat.Format24bppRgb))
        using (MemoryStream data = new MemoryStream())
        {
            part.Save(data, ImageFormat.Png);
            return Convert.ToBase64String(data.ToArray());
        }
    }

    protected override void OnShown(EventArgs e) { base.OnShown(e); Activate(); }
    protected override void OnPaintBackground(PaintEventArgs e) { }
    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.DrawImageUnscaled(screen, 0, 0);
        using (Region rest = new Region(ClientRectangle))
        using (Brush shade = new SolidBrush(Color.FromArgb(110, 0, 0, 0)))
        using (Pen edge = new Pen(Color.FromArgb(139, 92, 246), 2f))
        {
            rest.Exclude(area);
            e.Graphics.FillRegion(shade, rest);
            if (area.Width > 0) e.Graphics.DrawRectangle(edge, area);
        }
    }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) { Cancel(); return; }
        from = e.Location;
        dragging = true;
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (!dragging) return;
        area = Rectangle.Intersect(ClientRectangle, Rectangle.FromLTRB(Math.Min(from.X, e.X), Math.Min(from.Y, e.Y), Math.Max(from.X, e.X), Math.Max(from.Y, e.Y)));
        Invalidate();
    }
    protected override void OnMouseUp(MouseEventArgs e) { if (dragging) DialogResult = DialogResult.OK; }
    protected override void OnKeyDown(KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Cancel(); }
    void Cancel() { area = Rectangle.Empty; DialogResult = DialogResult.Cancel; }
    protected override void Dispose(bool disposing) { if (disposing) screen.Dispose(); base.Dispose(disposing); }
}

public static class VesperTray
{
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();

    static NotifyIcon tray;
    static ToolStripMenuItem status, stop, quick, shot;
    static VesperKey key;
    static Icon idle, busy;
    static StreamWriter output;
    static bool reading;

    static void Say(string line)
    {
        try { output.WriteLine(line); }
        catch (IOException) { Application.Exit(); }
    }

    static Icon Draw(bool working)
    {
        using (Bitmap image = new Bitmap(32, 32))
        {
            using (Graphics g = Graphics.FromImage(image))
            using (GraphicsPath box = new GraphicsPath())
            using (LinearGradientBrush fill = new LinearGradientBrush(new Rectangle(0, 0, 32, 32), Color.FromArgb(14, 165, 233), Color.FromArgb(139, 92, 246), 45f))
            using (Pen line = new Pen(Color.White, 4f))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                box.AddArc(0, 0, 12, 12, 180, 90);
                box.AddArc(19, 0, 12, 12, 270, 90);
                box.AddArc(19, 19, 12, 12, 0, 90);
                box.AddArc(0, 19, 12, 12, 90, 90);
                box.CloseFigure();
                g.FillPath(fill, box);
                line.StartCap = line.EndCap = LineCap.Round;
                line.LineJoin = LineJoin.Round;
                g.DrawLines(line, new Point[] { new Point(8, 10), new Point(16, 25), new Point(24, 10) });
                if (working) g.FillEllipse(Brushes.LimeGreen, 10, 1, 12, 12);
                else g.FillEllipse(Brushes.White, 13, 5, 5, 5);
            }
            return Icon.FromHandle(image.GetHicon());
        }
    }

    static void Show(string[] p)
    {
        if (p[0] == "S" && p.Length > 3)
        {
            tray.Icon = p[1] == "1" ? busy : idle;
            stop.Visible = p[2] == "1";
            status.Text = p[3].Replace("&", "&&");
            string tip = "Vesper: " + p[3];
            tray.Text = tip.Length > 63 ? tip.Substring(0, 62) + "\u2026" : tip;
        }
        else if (p[0] == "K" && p.Length > 4)
        {
            bool ok = key.Set(int.Parse(p[4]), uint.Parse(p[1]), uint.Parse(p[2]));
            (p[4] == "2" ? shot : quick).ShortcutKeyDisplayString = ok ? p[3] : "";
            Say(ok ? "key ok" : "key busy");
        }
    }

    static bool Down(int code) { return (GetAsyncKeyState(code) & 0x8000) != 0; }

    // Secili yaziyi almak icin kopyalatir, sonra panodakini geri koyar. Ctrl+Insert kullanilir: konsolda Ctrl+C calisan isi keserdi.
    static string Selection()
    {
        for (int i = 0; i < 50 && (Down(0x10) || Down(0x11) || Down(0x12) || Down(0x20) || Down(0x5B)); i++) Thread.Sleep(20);
        string text = null, copied = "";
        Image image = null;
        StringCollection files = null;
        if (Clipboard.ContainsText()) text = Clipboard.GetText();
        else if (Clipboard.ContainsFileDropList()) files = Clipboard.GetFileDropList();
        else if (Clipboard.ContainsImage()) image = Clipboard.GetImage();
        uint before = GetClipboardSequenceNumber();
        SendKeys.SendWait("^{INSERT}");
        for (int i = 0; i < 20 && GetClipboardSequenceNumber() == before; i++) Thread.Sleep(20);
        if (GetClipboardSequenceNumber() == before) return "";
        Thread.Sleep(40);
        if (Clipboard.ContainsText()) copied = Clipboard.GetText();
        if (text != null) Clipboard.SetDataObject(text, true, 5, 50);
        else if (files != null) Clipboard.SetFileDropList(files);
        else if (image != null) Clipboard.SetImage(image);
        else Clipboard.Clear();
        return copied.Length > 20000 ? copied.Substring(0, 20000) : copied;
    }

    static void Ask(bool withSelection)
    {
        if (reading) return;
        reading = true;
        string text = "";
        try
        {
            AllowSetForegroundWindow(-1);
            if (withSelection) text = Selection();
        }
        catch (ExternalException) { }
        finally { reading = false; }
        Say("quick " + Convert.ToBase64String(Encoding.UTF8.GetBytes(text)));
    }

    static void AskScreen()
    {
        if (reading) return;
        reading = true;
        string image = "";
        IntPtr before = IntPtr.Zero;
        // Olcekli ekranlarda goruntu gercek boyutuyla alinsin; eski Windows bunu bilmez
        try { before = SetThreadDpiAwarenessContext(new IntPtr(-4)); }
        catch (EntryPointNotFoundException) { }
        try
        {
            AllowSetForegroundWindow(-1);
            using (VesperShot window = new VesperShot()) if (window.ShowDialog() == DialogResult.OK) image = window.Cut();
        }
        catch (ExternalException) { }
        finally
        {
            if (before != IntPtr.Zero) SetThreadDpiAwarenessContext(before);
            reading = false;
        }
        if (image != "") Say("shot " + image);
    }

    public static void Run()
    {
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.AutoFlush = true;
        idle = Draw(false);
        busy = Draw(true);

        ContextMenuStrip menu = new ContextMenuStrip();
        status = new ToolStripMenuItem("Vesper");
        status.Enabled = false;
        ToolStripMenuItem open = new ToolStripMenuItem("Vesper'\u0131 a\u00e7");
        open.Font = new Font(open.Font, FontStyle.Bold);
        open.Click += delegate { AllowSetForegroundWindow(-1); Say("open"); };
        quick = new ToolStripMenuItem("H\u0131zl\u0131 soru");
        quick.Click += delegate { Ask(false); };
        shot = new ToolStripMenuItem("Ekrandan sor");
        shot.Click += delegate { System.Windows.Forms.Timer wait = new System.Windows.Forms.Timer(); wait.Interval = 250; wait.Tick += delegate { wait.Dispose(); AskScreen(); }; wait.Start(); };
        stop = new ToolStripMenuItem("\u0130ndirmeleri durdur");
        stop.Visible = false;
        stop.Click += delegate { Say("stop"); };
        ToolStripMenuItem quit = new ToolStripMenuItem("Tamamen kapat");
        quit.Click += delegate { Say("quit"); };
        menu.Items.AddRange(new ToolStripItem[] { status, open, quick, shot, stop, new ToolStripSeparator(), quit });

        tray = new NotifyIcon();
        tray.Icon = idle;
        tray.Text = "Vesper";
        tray.ContextMenuStrip = menu;
        tray.MouseClick += delegate(object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) { AllowSetForegroundWindow(-1); Say("open"); } };
        tray.Visible = true;

        key = new VesperKey();
        key.Pressed += delegate(int id) { if (id == 2) AskScreen(); else Ask(true); };

        SynchronizationContext ui = new WindowsFormsSynchronizationContext();
        SynchronizationContext.SetSynchronizationContext(ui);
        Thread reader = new Thread(delegate()
        {
            StreamReader input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            string line;
            while ((line = input.ReadLine()) != null)
            {
                string[] parts = line.Split('\t');
                ui.Post(delegate { Show(parts); }, null);
            }
            ui.Post(delegate { tray.Visible = false; Application.Exit(); }, null);
        });
        reader.IsBackground = true;
        reader.Start();
        Say("ready");
        Application.Run();
        tray.Visible = false;
    }
}
`;
