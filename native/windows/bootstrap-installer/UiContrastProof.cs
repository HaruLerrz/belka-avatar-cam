// Standalone /main entry for UI pixels only. Never call Program.Main or installation handlers.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.Serialization;
using System.Text;
using System.Windows.Forms;
namespace BelkaAvatarCam.BootstrapSetup {
    internal static class UiContrastProof {
        private static readonly List<object> Results = new List<object>();
        private static void Assert(bool value, string reason) { if (!value) throw new Exception(reason); }
        private static void Handles(Control control) { IntPtr handle = control.Handle; foreach (Control child in control.Controls) Handles(child); control.PerformLayout(); }
        private static Control Find(Form form, string name) { var controls = form.Controls.Find(name, true); Assert(controls.Length == 1, "Unique named control required: " + name); return controls[0]; }
        private static int Ink(Bitmap image, Rectangle area, Color wanted) {
            area.Intersect(new Rectangle(Point.Empty, image.Size)); int found = 0;
            for (int y = area.Top; y < area.Bottom; y++) for (int x = area.Left; x < area.Right; x++) { Color p = image.GetPixel(x, y); if (Math.Abs(p.R - wanted.R) <= 35 && Math.Abs(p.G - wanted.G) <= 35 && Math.Abs(p.B - wanted.B) <= 35) found++; }
            return found;
        }
        private static double Linear(byte value) { double n = value / 255.0; return n <= .04045 ? n / 12.92 : Math.Pow((n + .055) / 1.055, 2.4); }
        private static double Contrast(Color a, Color b) { double x = .2126 * Linear(a.R) + .7152 * Linear(a.G) + .0722 * Linear(a.B), y = .2126 * Linear(b.R) + .7152 * Linear(b.G) + .0722 * Linear(b.B); return (Math.Max(x, y) + .05) / (Math.Min(x, y) + .05); }
        private static Bitmap Snapshot(Control control, string state, int dpi, bool disabledProbe) {
            bool prior = control.Enabled; if (disabledProbe) control.Enabled = false;
            try {
                using (var image = new Bitmap(Math.Max(1, control.Width), Math.Max(1, control.Height))) {
                    image.SetResolution(dpi, dpi); control.DrawToBitmap(image, new Rectangle(Point.Empty, image.Size));
                    var checkbox = control as DarkCheckBox; var button = control as DarkButton;
                    Color text = checkbox != null ? checkbox.CurrentTextColor : button != null ? button.CurrentTextColor : control.ForeColor;
                    Rectangle textBounds = checkbox != null ? checkbox.TextBounds : new Rectangle(6, 5, Math.Max(1, control.Width - 12), Math.Max(1, control.Height - 10));
                    int ink = Ink(image, textBounds, text); Assert(ink >= 10, state + " " + control.Name + " has no readable text pixels");
                    Color background = button != null && !control.Enabled ? Color.FromArgb(31, 33, 34) : control.BackColor;
                    double contrast = Contrast(text, background); Assert(contrast >= 4.5, state + " " + control.Name + " text contrast below4.5");
                    Results.Add(new { state, simulatedDpi = dpi, control = control.Name, enabled = control.Enabled, disabledProbe, text = control.Text, inkPixels = ink, textRgb = new[] { text.R, text.G, text.B }, contrast });
                    return (Bitmap)image.Clone();
                }
            } finally { control.Enabled = prior; }
        }
        [STAThread] private static int Main(string[] args) {
            try {
                Console.OutputEncoding = new UTF8Encoding(false);
                Assert(args.Length == 1 && Path.IsPathRooted(args[0]), "Pass one exact owned proof directory");
                string root = Policy.Full(args[0]), parent = Policy.Full(Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location), "."));
                Assert(root == parent && Path.GetFileName(root).StartsWith("ui-contrast-", StringComparison.Ordinal), "Proof may only write beside its own scoped executable"); Policy.NoReparse(root);
                Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
                using (var contact = new Bitmap(1700, 780)) using (Graphics graphics = Graphics.FromImage(contact)) {
                    graphics.Clear(Color.FromArgb(13, 13, 13)); int index = 0;
                    foreach (int dpi in new[] { 96, 120 }) foreach (string state in new[] { "ready", "installing", "completed" }) {
                        // Ui only reads Manifest metadata in its constructor. No file stream or payload is opened.
                        var fake = (Bundle)FormatterServices.GetUninitializedObject(typeof(Bundle)); typeof(Bundle).GetField("Manifest", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(fake, new PackageManifest { expandedBytes = 440000000 });
                        using (var form = new Ui(fake)) {
                            form.AutoScaleMode = AutoScaleMode.None; float scale = dpi / 96f; if (dpi != 96) form.Scale(new SizeF(scale, scale)); form.Font = new Font("Microsoft JhengHei UI", 10 * scale); form.ClientSize = new Size((int)(680 * scale), (int)(720 * scale));
                            Handles(form); form.PerformLayout();
                            var shortcuts = (DarkCheckBox)Find(form, "create-shortcuts"); var launch = (DarkCheckBox)Find(form, "launch-after-install"); var optimize = (DarkCheckBox)Find(form, "optimize-disk"); var browse = (DarkButton)Find(form, "browse-destination"); var install = (DarkButton)Find(form, "install-action"); var cancel = (DarkButton)Find(form, "cancel-action"); var destination = (TextBox)Find(form, "destination"); destination.Text = "C:\\BelkaAvatarCam";
                            bool ready = state == "ready", completed = state == "completed";
                            shortcuts.Enabled = ready; shortcuts.Checked = !ready; optimize.Enabled = ready; browse.Enabled = ready; install.Enabled = ready || completed; cancel.Enabled = ready || completed; destination.ReadOnly = !ready; launch.Enabled = true;
                            if (completed) { install.Text = "完成並開啟(&F)"; cancel.Text = "關閉(&C)"; }
                            Assert(form.Text.Contains("安裝介面 3"), "Installer UI identity missing"); Assert(!form.Visible, "The proof must never show a form"); Assert(shortcuts.AutoCheck && launch.AutoCheck && optimize.AutoCheck && shortcuts.AccessibleRole == AccessibleRole.CheckButton && launch.AccessibleRole == AccessibleRole.CheckButton && optimize.AccessibleRole == AccessibleRole.CheckButton, "Native checkbox behavior/accessibility changed"); Assert(optimize.Checked && optimize.Enabled == ready && destination.Enabled && destination.ReadOnly == !ready && browse.Enabled == ready, "Destination or optimization edit contract changed"); Assert(!shortcuts.Checked || !shortcuts.Enabled, "Probe state invalid");
                            using (var full = new Bitmap(form.Width, form.Height)) form.DrawToBitmap(full, new Rectangle(Point.Empty, full.Size));
                            int column = dpi == 96 ? 0 : 1, row = index % 3, left = column * 850, top = row * 260;
                            using (var label = new Font("Segoe UI", 10)) using (var brush = new SolidBrush(Color.White)) graphics.DrawString(state + " / simulated " + dpi + "dpi (" + (dpi == 96 ? "100%" : "125%") + ")", label, brush, left + 10, top + 6);
                            int y = top + 34;
                            foreach (Control c in new Control[] { optimize, shortcuts, launch }) using (Bitmap image = Snapshot(c, state, dpi, false)) { graphics.DrawImageUnscaled(image, left + 10, y); y += image.Height + 5; }
                            int x = left + 10; foreach (Control c in new Control[] { browse, install, cancel }) using (Bitmap image = Snapshot(c, state, dpi, false)) { graphics.DrawImageUnscaled(image, x, y); x += image.Width + 12; }
                            y += Math.Max(browse.Height, Math.Max(install.Height, cancel.Height)) + 8;
                            using (Bitmap image = Snapshot(destination, state, dpi, false)) graphics.DrawImageUnscaled(image, left + 10, y);
                            foreach (Control c in new Control[] { optimize, shortcuts, launch, browse, install, cancel }) using (Bitmap ignored = Snapshot(c, state, dpi, true)) { }
                            Assert(!form.Visible, "Snapshot unexpectedly showed the installer"); index++;
                        }
                        // fake has no opened stream and is deliberately not disposed.
                    }
                    Assert(index == 6, "Expected six state/scale combinations"); contact.Save(Path.Combine(root, "installer-text-contact.png"), ImageFormat.Png);
                }
                string imagePath = Path.Combine(root, "installer-text-contact.png"); Assert(new FileInfo(imagePath).Length < 500000, "UI proof image bound");
                string evidence = Policy.Json.Serialize(new { schemaVersion = 1, status = "PASS", kind = "installer-dark-text-offscreen", UIRevision = "安裝介面 3", simulatedDpi = new[] { 96, 120 }, scaleMeaning = "Offscreen font/layout simulation, not changing OS DPI or certifying a real125percent monitor", states = new[] { "ready", "installing", "completed" }, checks = Results, image = new { file = "installer-text-contact.png", bytes = new FileInfo(imagePath).Length, sha256 = Policy.Hash(File.ReadAllBytes(imagePath)) }, boundaries = new { formShown = false, buttonsInvoked = false, installationRun = false, payloadRead = false, cameraOrMicrophone = false, modelInference = false, OSSettingsChanged = false } });
                File.WriteAllText(Path.Combine(root, "evidence.json"), evidence + "\n", new UTF8Encoding(false)); Console.WriteLine(evidence); return 0;
            } catch (Exception error) { Console.Error.WriteLine(error); return 1; }
        }
    }
}
