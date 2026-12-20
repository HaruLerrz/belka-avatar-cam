#if SELFTEST
// Compiled only into the tiny isolated test runner, never into a delivery installer.
using System;
using System.Reflection;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace BelkaAvatarCam.BootstrapSetup {
    internal static class SelfTest {
        private static readonly List<object> Results = new List<object>();
        private static string Root;
        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)] private static extern bool CreateHardLink(string file, string existing, IntPtr security);
        private static void CreateHiddenHandles(Control control) { IntPtr handle = control.Handle; foreach (Control child in control.Controls) CreateHiddenHandles(child); control.PerformLayout(); }
        private static void Assert(bool value, string message) { if (!value) throw new Exception(message); }
        private static void Case(string name, Action body) { try { body(); Results.Add(new { name = name, status = "pass" }); } catch (Exception error) { Results.Add(new { name = name, status = "failed", error = error.ToString() }); } }
        private static void Reject(string name, string expectedCode) {
            using (Bundle bundle = Bundle.Open(Path.Combine(Root, name + ".exe"))) {
                try { bundle.VerifyArchive(CancellationToken.None, null, true); throw new Exception("Expected rejection"); }
                catch (SetupFailure error) { Assert(error.Code == expectedCode, "Expected " + expectedCode + ", got " + error.Code); }
            }
        }
        internal static int Run(string requestedRoot) {
            Root = Policy.Full(requestedRoot); Policy.NoReparse(Root);
            string temporary = Policy.Full(Path.GetTempPath());
            if (!Root.StartsWith(temporary + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !Regex.IsMatch(Path.GetFileName(Root), "^\\.belka-installer-fixture-[a-f0-9]{32}$") ||
                File.ReadAllText(Path.Combine(Root, "FIXTURE-GUARD.txt")) != "Belka installer isolated fixture v1\n") throw new Exception("Self-test root is not explicitly guarded");
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            Case("successful staging, receipt and managed update", () => {
                string target = Path.Combine(Root, "success");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    bundle.VerifyArchive(CancellationToken.None, null, true);
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Assert(File.ReadAllText(Path.Combine(target, "resources", "fixture.txt")) == "tiny local fixture\n", "Wrong extracted contents");
                    Installation.Existing(target, CancellationToken.None);
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Installation.Existing(target, CancellationToken.None);
                }
            });
            Case("optional disk optimization preserves every payload byte and opaque existing data", () => {
                string target = Path.Combine(Root, "optimized-update");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "keep.txt"), "opaque private fixture");
                    Installation.Install(bundle, target, CancellationToken.None, null, false, true, null);
                    Installation.Existing(target, CancellationToken.None);
                    var receipt = Policy.Json.Deserialize<InstallReceipt>(File.ReadAllText(Path.Combine(target, Policy.Receipt)));
                    Assert(receipt.diskOptimization != null && receipt.diskOptimization.logicalBytes == bundle.Manifest.expandedBytes, "Optimization result was not recorded");
                    Assert(File.ReadAllText(Path.Combine(target, "data", "keep.txt")) == "opaque private fixture", "Private data changed");
                }
            });
            Case("disk optimization is skipped when its option is off", () => {
                string target = Path.Combine(Root, "not-optimized");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, false, null);
                    var receipt = Policy.Json.Deserialize<InstallReceipt>(File.ReadAllText(Path.Combine(target, Policy.Receipt)));
                    Assert(receipt.diskOptimization.status == "not-requested" && receipt.diskOptimization.attemptedFiles == 0, "Disabled option still performed optimization");
                }
            });
            Case("optimization cancellation preserves the previous program and data", () => {
                string target = Path.Combine(Root, "optimization-cancel");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) using (var cancel = new CancellationTokenSource()) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "keep.txt"), "original data");
                    try { Installation.Install(bundle, target, cancel.Token, null, false, true, point => { if (point == "before-optimize") cancel.Cancel(); }); throw new Exception("Cancellation was ignored"); }
                    catch (OperationCanceledException) { }
                    Installation.Existing(target, CancellationToken.None); Assert(File.ReadAllText(Path.Combine(target, "data", "keep.txt")) == "original data", "Cancel changed private data");
                }
            });
            Case("optimization rejects a shared hardlink before changing storage", () => {
                string target = Path.Combine(Root, "optimization-hardlink"), outside = Path.Combine(Root, "owned-hardlink-reference.txt");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, true, point => {
                        if (point != "before-optimize") return;
                        string stage = Directory.GetDirectories(Root, Policy.StagePrefix + "*").Single();
                        Assert(CreateHardLink(outside, Path.Combine(stage, "resources", "fixture.txt"), IntPtr.Zero), "Cannot create same-fixture hardlink");
                    }); throw new Exception("Shared hardlink accepted"); }
                    catch (SetupFailure error) { Assert(error.Code == "optimization_file", "Wrong hardlink refusal"); }
                    Assert(File.ReadAllText(outside) == "tiny local fixture\n" && !Directory.Exists(target), "Hardlink refusal changed the referenced file or activated a target");
                }
            });
            Case("optimization refuses an existing installed root", () => {
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    try { DiskOptimization.Apply(Root, bundle.Manifest, CancellationToken.None, null); throw new Exception("Non-stage scope accepted"); }
                    catch (SetupFailure error) { Assert(error.Code == "optimization_scope", "Wrong scope refusal"); }
                }
            });
            Case("optimization timeout waits for the owned process to exit before fallback", () => {
                bool stopped = false;
                bool completed = DiskOptimization.WaitForCompletion(milliseconds => milliseconds == 5000 && stopped, () => stopped = true, CancellationToken.None, () => true);
                Assert(stopped && !completed, "Timeout continued without terminating and joining its process");
            });
            Case("failed termination cannot become a successful timeout fallback", () => {
                try { DiskOptimization.WaitForCompletion(milliseconds => false, () => { throw new System.ComponentModel.Win32Exception(5); }, CancellationToken.None, () => true); throw new Exception("Unconfirmed process was ignored"); }
                catch (SetupFailure error) { Assert(error.Code == "optimization_process_preserved", "Wrong unconfirmed timeout failure"); }
            });
            Case("optimization cancellation joins its owned process before reporting cancelled", () => {
                bool stopped = false;
                using (var cancel = new CancellationTokenSource()) {
                    cancel.Cancel();
                    try { DiskOptimization.WaitForCompletion(milliseconds => milliseconds == 5000 && stopped, () => stopped = true, cancel.Token, () => false); throw new Exception("Cancellation ignored"); }
                    catch (OperationCanceledException) { Assert(stopped, "Cancelled without stopping the process"); }
                }
            });
            Case("unconfirmed cancellation preserves stage instead of cleanup", () => {
                using (var cancel = new CancellationTokenSource()) {
                    cancel.Cancel();
                    try { DiskOptimization.WaitForCompletion(milliseconds => false, () => { }, cancel.Token, () => false); throw new Exception("Unconfirmed cancellation ignored"); }
                    catch (SetupFailure error) { Assert(error.Code == "optimization_process_preserved", "Wrong unconfirmed cancellation failure"); }
                }
            });
            Case("owned Windows job terminates its hidden helper and confirms zero active processes", () => {
                using (var job = new Native.OwnedJob()) using (var process = new Process { StartInfo = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoProfile -NonInteractive -Command Start-Sleep -Seconds 60") { UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden } }) {
                    bool started = false;
                    try { started = process.Start(); Assert(started, "Cannot start owned hidden helper"); job.Assign(process); Assert(!job.WaitEmpty(0), "Running owned helper absent from job"); job.Stop(); Assert(process.WaitForExit(5000) && job.WaitEmpty(5000), "Owned helper/job did not exit"); }
                    finally { if (started && !process.HasExited) { try { process.Kill(); } catch { } Assert(process.WaitForExit(5000), "Owned fixture helper remained running"); } }
                }
            });
            Case("unconfirmed optimization preserves the staged copy and original installation", () => {
                string parent = Path.Combine(Root, "process-preservation"); Directory.CreateDirectory(parent); string target = Path.Combine(parent, "app");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "keep.txt"), "original synthetic data");
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, true, point => { if (point == "before-optimize") throw new SetupFailure("optimization_process_preserved", "Injected unconfirmed process"); }); throw new Exception("Expected stage preservation"); }
                    catch (SetupFailure error) { Assert(error.Code == "optimization_process_preserved", "Wrong staged failure"); }
                    Assert(Directory.GetDirectories(parent, Policy.StagePrefix + "*").Length == 1, "Unconfirmed process stage was removed");
                    Installation.Existing(target, CancellationToken.None); Assert(File.ReadAllText(Path.Combine(target, "data", "keep.txt")) == "original synthetic data", "Original data changed");
                }
            });
            Case("ZIP traversal rejected", () => Reject("traversal", "unsafe_path"));
            Case("ZIP symlink rejected", () => Reject("symlink", "entry_link"));
            Case("duplicate case-insensitive path rejected", () => Reject("duplicate", "entry_count"));
            Case("forged central-directory count rejected before entry allocation", () => Reject("bad-central", "entry_count"));
            Case("local and central header name mismatch rejected", () => Reject("bad-local-name", "zip_header"));
            Case("portable marker schema is fixed and packaged private data is rejected", () => {
                Reject("invalid-marker", "portable_marker");
                try { using (Bundle bundle = Bundle.Open(Path.Combine(Root, "private-payload.exe"))) { } throw new Exception("Accepted private data payload"); }
                catch (SetupFailure error) { Assert(error.Code == "private_payload", "Wrong private payload refusal"); }
            });
            Case("payload SHA mismatch rejected", () => Reject("bad-hash", "payload_hash"));
            Case("entry SHA mismatch rejected and staging removed", () => {
                string target = Path.Combine(Root, "bad-entry-output");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "bad-entry.exe"))) {
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, null); throw new Exception("Expected entry hash rejection"); }
                    catch (SetupFailure error) { Assert(error.Code == "entry_hash", "Wrong rejection: " + error.Code); }
                }
                Assert(!Directory.Exists(target), "Failed payload became active");
            });
            Case("cancellation during extraction preserves old version", () => {
                string target = Path.Combine(Root, "cancel");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    string before = Policy.HashFile(Path.Combine(target, "Belka Avatar Cam.exe"), bundle.Manifest.files[0].bytes, CancellationToken.None);
                    using (var cancel = new CancellationTokenSource()) {
                        try { Installation.Install(bundle, target, cancel.Token, value => { if (value.Phase == "extract") cancel.Cancel(); }, false, null); throw new Exception("Expected cancellation"); }
                        catch (OperationCanceledException) { }
                    }
                    Assert(Policy.HashFile(Path.Combine(target, "Belka Avatar Cam.exe"), bundle.Manifest.files[0].bytes, CancellationToken.None) == before, "Old version changed");
                    Installation.Existing(target, CancellationToken.None);
                }
            });
            Case("activation failure rolls back old version", () => {
                string target = Path.Combine(Root, "rollback");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, stage => { throw new IOException("Injected activation failure"); }); throw new Exception("Expected fault"); }
                    catch (IOException error) { Assert(error.Message == "Injected activation failure", "Unexpected exception"); }
                    Installation.Existing(target, CancellationToken.None);
                }
            });
            Case("unknown personal file preserved and update refused", () => {
                string target = Path.Combine(Root, "personal");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    string note = Path.Combine(target, "personal-note.txt"); File.WriteAllText(note, "keep this private note");
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, null); throw new Exception("Expected unknown-file refusal"); }
                    catch (SetupFailure error) { Assert(error.Code == "unknown_file", "Wrong refusal"); Assert(error.Message.Contains("personal-note.txt") && error.Message.Contains("瀏覽") && error.Message.Contains("保留"), "Unknown-file recovery does not identify the relative file and safe next step"); }
                    Assert(File.ReadAllText(note) == "keep this private note", "Personal file changed");
                }
            });
            Case("known Chromium root log is preserved without retaining the old application or touching data", () => {
                string target = Path.Combine(Root, "runtime-log"); const string log = "[1206/122634.891:ERROR:third_party/crashpad/test.cc:136] runtime diagnostic\r\n";
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "private.txt"), "keep private data"); File.WriteAllText(Path.Combine(target, "debug.log"), log, new UTF8Encoding(false));
                    string[] before = Directory.GetDirectories(Root, Policy.BackupPrefix + "*"); Installation.Existing(target, CancellationToken.None);
                    string outcome = Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    string[] added = Array.FindAll(Directory.GetDirectories(Root, Policy.BackupPrefix + "*"), value => Array.IndexOf(before, value) < 0);
                    Assert(added.Length == 1, "Expected one small preserved log folder");
                    Assert(File.ReadAllText(Path.Combine(added[0], "debug.log")) == log && Directory.GetFileSystemEntries(added[0]).Length == 1, "Log was changed/deleted or old payload retained");
                    Assert(!File.Exists(Path.Combine(target, "debug.log")) && File.ReadAllText(Path.Combine(target, "data", "private.txt")) == "keep private data", "Runtime log entered new payload or data changed");
                    Assert(outcome.Contains(added[0]) && outcome.Contains("安裝完成"), "Success did not report the preserved log path"); Installation.Existing(target, CancellationToken.None);
                    // This fixture has verified the single preserved file. Remove
                    // only its own test log so later global rollback-leak checks remain strict.
                    File.Delete(Path.Combine(added[0], "debug.log")); Directory.Delete(added[0], false);
                }
            });
            Case("arbitrary or oversized files called debug.log remain unknown and are preserved", () => {
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    foreach (string content in new[] { "my private note", new string('x', 4 * 1024 * 1024 + 1) }) {
                        string target = Path.Combine(Root, content.Length > 100 ? "large-log" : "private-log"); Installation.Install(bundle, target, CancellationToken.None, null, false, null); string file = Path.Combine(target, "debug.log"); File.WriteAllText(file, content, new UTF8Encoding(false));
                        try { Installation.Install(bundle, target, CancellationToken.None, null, false, null); throw new Exception("Accepted unknown debug.log"); } catch (SetupFailure error) { Assert(error.Code == "unknown_file" && error.Message.Contains("debug.log"), "Wrong unknown log refusal"); }
                        Assert(File.ReadAllText(file) == content, "Unknown log was changed");
                    }
                }
            });
            Case("new staging never accepts runtime logs and activation rollback restores the original log", () => {
                string target = Path.Combine(Root, "runtime-log-rollback"),log = "[1206/122634.891:ERROR:crashpad/test.cc:1] preserved rollback\n";
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null); File.WriteAllText(Path.Combine(target, "debug.log"), log, new UTF8Encoding(false));
                    try { Installation.Inventory(target, bundle.Manifest, true, true, CancellationToken.None); throw new Exception("A fresh stage accepted an unexpected log"); } catch (SetupFailure error) { Assert(error.Code == "unknown_file", "Wrong strict stage refusal"); }
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, point => { if (point == "after-old-moved") throw new IOException("Injected log rollback"); }); throw new Exception("Expected rollback"); } catch (IOException error) { Assert(error.Message == "Injected log rollback", "Wrong rollback error"); }
                    Assert(File.ReadAllText(Path.Combine(target, "debug.log")) == log, "Rollback lost the original runtime log"); Installation.Existing(target, CancellationToken.None);
                }
            });
            Case("footer out-of-bounds rejected", () => {
                try { using (Bundle bundle = Bundle.Open(Path.Combine(Root, "bad-footer.exe"))) { } throw new Exception("Expected footer rejection"); }
                catch (SetupFailure error) { Assert(error.Code == "footer", "Wrong footer rejection"); }
            });
            Case("actual NTFS junction target refused without changing its files", () => {
                string target = Path.Combine(Root, "linked-target");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, null); throw new Exception("Expected reparse refusal"); }
                    catch (SetupFailure error) { Assert(error.Code == "reparse_path", "Wrong reparse rejection"); }
                }
                Assert(File.ReadAllText(Path.Combine(Root, "junction-outside", "keep.txt")) == "outside stays untouched", "Junction target was changed");
                Assert(Directory.GetFiles(Path.Combine(Root, "junction-outside")).Length == 1, "Wrote through junction");
            });
            Case("path policy covers reserved names, ADS and ambiguity", () => {
                foreach (string name in new[] { "../outside", "a\\b", "/root", "a:stream", "CON.txt", "a./x", "a /x", "a//b", "a/../b", "NUL", "lpt0.txt" }) {
                    try { Policy.Relative(name); throw new Exception("Accepted " + name); } catch (SetupFailure) { }
                }
            });
            Case("no temporary version trees left after known failures", () => {
                Assert(Directory.GetDirectories(Root, Policy.StagePrefix + "*").Length == 0, "Staging directory leaked");
                Assert(Directory.GetDirectories(Root, Policy.BackupPrefix + "*").Length == 0, "Backup directory leaked");
            });
            Case("long OpenCV license installs at the former deep-stage boundary and 32-character profiles pass preflight", () => {
                const string license = "resources/runtime-bootstrap/assets/licenses/wheels/opencv-python-headless/c9025a9fcfa511d5-haarcascade_license_plate_rus_16stages.xml";
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "long-license.exe"))) {
                    string profileParent = "C:\\Users\\" + new string('u', 32) + "\\AppData\\Local\\Programs";
                    try { Policy.Under(Path.Combine(profileParent, ".Belka-install-" + new string('0', 32)), license); throw new Exception("Old stage should exceed the path cap"); } catch (SetupFailure error) { Assert(error.Code == "unsafe_path", "Unexpected original failure"); }
                    string stage = Path.Combine(profileParent, Policy.StagePrefix + new string('0', Policy.TransactionTokenCharacters)), backup = Path.Combine(profileParent, Policy.BackupPrefix + new string('0', Policy.TransactionTokenCharacters));
                    Policy.PreflightInstallPaths(bundle.Manifest, Path.Combine(profileParent, "BelkaAvatarCam"), stage, backup);
                    string target = Path.Combine(Root, "lp");
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Installation.Existing(target, CancellationToken.None);
                    Assert(File.ReadAllText(Policy.Under(target, license)) == "tiny long-path license\n", "Long license was not installed intact");
                }
            });
            Case("an unsupported deep final path is rejected before extracting any file", () => {
                string target = Path.Combine(Root, new string('u', 130));
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "long-license.exe"))) {
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, null); throw new Exception("Expected path preflight refusal"); }
                    catch (SetupFailure error) { Assert(error.Code == "unsafe_path", "Wrong preflight refusal"); }
                }
                Assert(!Directory.Exists(target), "Overlong target was written before preflight");
                Assert(Directory.GetDirectories(Root, Policy.StagePrefix + "*").Length == 0, "Preflight wrote a staging folder");
            });
            Case("offscreen installer wording and progress stay beside actions at minimum size", () => {
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) using (var form = new Ui(bundle)) {
                    form.Text += "（離屏小型測試，未安裝）";
                    ((TextBox)form.Controls.Find("destination", true)[0]).Text = "C:\\BelkaAvatarCam";
                    CreateHiddenHandles(form); form.PerformLayout();
                    var action = (Button)form.Controls.Find("install-action", true)[0];
                    var stage = (Label)form.Controls.Find("install-stage", true)[0];
                    var meter = (ProgressBar)form.Controls.Find("install-meter", true)[0];
                    var detail = (TextBox)form.Controls.Find("install-progress-detail", true)[0];
                    var optimize = (CheckBox)form.Controls.Find("optimize-disk", true)[0];
                    Assert(optimize.Checked && optimize.Enabled && optimize.TabStop && optimize.AccessibleName == "減少主程式的磁碟占用", "Optimization option lacks an accessible, selectable default");
                    Assert(action.Text == "安裝(&I)" && form.Text.Contains("安裝") && !form.Text.Contains("綠色"), "User wording must describe installation");
                    using (var bitmap = new Bitmap(form.Width, form.Height)) {
                        form.DrawToBitmap(bitmap, new Rectangle(0, 0, bitmap.Width, bitmap.Height));
                        bitmap.Save(Path.Combine(Root, "installer-fixture.png"), ImageFormat.Png);
                    }
                    typeof(Ui).GetField("busy", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(form, true);
                    MethodInfo progress = typeof(Ui).GetMethod("ShowProgress", BindingFlags.Instance | BindingFlags.NonPublic);
                    progress.Invoke(form, new object[] { new ProgressInfo("extract", "正在安裝程式檔案", 12000000, 24000000) });
                    Assert(meter.Value == 50 && detail.Text.Contains("12.0 MB") && detail.Text.Contains("24.0 MB"), "Actual byte count was not shown");
                    progress.Invoke(form, new object[] { new ProgressInfo("preflight", "正在檢查安裝位置", 0, 0) });
                    Assert(meter.Style == ProgressBarStyle.Marquee && !detail.Text.Contains("12.0 MB"), "Unknown stage retained a stale prior-stage counter");
                    progress.Invoke(form, new object[] { new ProgressInfo("extract", "正在安裝程式檔案", 12000000, 24000000) });
                    form.Size = form.MinimumSize; form.PerformLayout();
                    Rectangle actionBounds = form.RectangleToClient(action.RectangleToScreen(action.ClientRectangle));
                    Rectangle stageBounds = form.RectangleToClient(stage.RectangleToScreen(stage.ClientRectangle));
                    Rectangle meterBounds = form.RectangleToClient(meter.RectangleToScreen(meter.ClientRectangle));
                    Rectangle detailBounds = form.RectangleToClient(detail.RectangleToScreen(detail.ClientRectangle));
                    Assert(stage.Parent == meter.Parent && detail.Parent == meter.Parent && meter.Parent.Name == "install-progress", "Progress controls are not in a single group");
                    Assert(stageBounds.Top >= 0 && stageBounds.Bottom <= meterBounds.Top && meterBounds.Bottom <= detailBounds.Top && detailBounds.Bottom <= actionBounds.Top, "Progress order or fixed placement changed");
                    Assert(actionBounds.Bottom <= form.ClientSize.Height && meterBounds.Bottom <= form.ClientSize.Height && actionBounds.Top - meterBounds.Bottom <= 110, "Progress or actions fell out of the minimum viewport");
                    Assert(form.AcceptButton == action && form.CancelButton != null, "Keyboard install/cancel defaults missing");
                    using (var bitmap = new Bitmap(form.Width, form.Height)) {
                        form.DrawToBitmap(bitmap, new Rectangle(0, 0, bitmap.Width, bitmap.Height));
                        bitmap.Save(Path.Combine(Root, "installer-progress-fixture.png"), ImageFormat.Png);
                    }
                    typeof(Ui).GetField("busy", BindingFlags.Instance | BindingFlags.NonPublic).SetValue(form, false);
                    Assert(!form.Visible, "The fixture must remain hidden");
                    foreach (string file in new[] { "installer-fixture.png", "installer-progress-fixture.png" })
                        Assert(new FileInfo(Path.Combine(Root, file)).Length <= 500000, "Screenshot exceeds its bound");
                }
            });
            Case("portable destination is selectable, defaults to Downloads, and shortcuts are opt-in", () => {
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) using (var form = new Ui(bundle)) {
                    var input = (TextBox)form.Controls.Find("destination", true)[0]; var browse = (Button)form.Controls.Find("browse-destination", true)[0]; var shortcuts = (CheckBox)form.Controls.Find("create-shortcuts", true)[0];
                    Assert(input.Text == Path.Combine(Native.Downloads(), "BelkaAvatarCam"), "Default destination must use the Downloads known folder");
                    Assert(input.Enabled && !input.ReadOnly && browse.Enabled, "Destination cannot be selected"); Assert(!shortcuts.Checked, "Shortcuts must default off");
                    input.Text = Path.Combine(Root, "chosen"); Assert(Policy.Destination(input.Text) == Policy.Full(input.Text), "Selected path was not preserved");
                    foreach (string value in new[] { "relative-folder", "C:", "C:\\", "\\\\server\\share\\app" }) { try { Policy.Destination(value); throw new Exception("Accepted unsafe destination"); } catch (SetupFailure) { } }
                }
            });
            Case("selected empty folders extract successfully and activation rollback restores an empty folder", () => {
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    string target = Path.Combine(Root, "selected-empty"); Directory.CreateDirectory(target); Installation.Install(bundle, target, CancellationToken.None, null, false, null); Installation.Existing(target, CancellationToken.None);
                    string rollback = Path.Combine(Root, "empty-rollback"); Directory.CreateDirectory(rollback);
                    try { Installation.Install(bundle, rollback, CancellationToken.None, null, false, point => { if (point == "after-empty-removed") throw new IOException("Empty folder rollback"); }); throw new Exception("Expected interruption"); }
                    catch (IOException error) { Assert(error.Message == "Empty folder rollback", "Wrong empty folder interruption"); }
                    Assert(Directory.Exists(rollback) && Directory.GetFileSystemEntries(rollback).Length == 0, "Original empty folder was not restored");
                }
            });
            Case("a file added to the selected empty folder before activation is preserved and extraction refuses", () => {
                string target = Path.Combine(Root, "empty-changed"); Directory.CreateDirectory(target); bool added = false;
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    try { Installation.Install(bundle, target, CancellationToken.None, value => { if (!added && value.Phase == "extract") { File.WriteAllText(Path.Combine(target, "new-private.txt"), "keep newly added data"); added = true; } }, false, null); throw new Exception("Accepted changed destination"); }
                    catch (SetupFailure error) { Assert(error.Code == "unknown_file", "Wrong changed empty folder refusal"); }
                    Assert(File.ReadAllText(Path.Combine(target, "new-private.txt")) == "keep newly added data", "New private file was deleted"); Assert(Directory.GetFileSystemEntries(target).Length == 1, "Wrote app payload into changed destination");
                }
            });
            Case("portable upgrade moves opaque personal data intact without following nested links", () => {
                string target = Path.Combine(Root, "pd");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null); string data = Path.Combine(target, "data"); Directory.CreateDirectory(data); File.WriteAllText(Path.Combine(data, "private.txt"), "personal photo and model fixture");
                    Directory.Move(Path.Combine(Root, "private-data-link"), Path.Combine(data, "nested-link"));
                    Installation.Existing(target, CancellationToken.None); // Nested junction must stay opaque.
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null); Installation.Existing(target, CancellationToken.None);
                    Assert(File.ReadAllText(Path.Combine(data, "private.txt")) == "personal photo and model fixture", "Private data was not preserved");
                    Assert((Native.GetFileAttributes(Path.Combine(data, "nested-link")) & 0x400) != 0, "Nested private junction was not moved intact");
                    Assert(File.ReadAllText(Path.Combine(Root, "junction-outside", "keep.txt")) == "outside stays untouched", "Traversed private junction");
                }
            });
            Case("portable cancellation and activation rollback preserve personal data", () => {
                foreach (string phase in new[] { "extract", "after-data-moved", "after-new-moved", "cancel-data-moved" }) {
                    string target = Path.Combine(Root, "p" + Array.IndexOf(new[] { "extract", "after-data-moved", "after-new-moved", "cancel-data-moved" }, phase));
                    using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) using (var cancel = new CancellationTokenSource()) {
                        Installation.Install(bundle, target, CancellationToken.None, null, false, null); Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "keep.txt"), "private content stays");
                        try {
                            Installation.Install(bundle, target, cancel.Token, value => { if (phase == "extract" && value.Phase == "extract") cancel.Cancel(); }, false, point => {
                                if (point == phase) throw new IOException("Injected portable rollback"); if (phase == "cancel-data-moved" && point == "after-data-moved") cancel.Cancel();
                            }); throw new Exception("Expected portable interruption");
                        } catch (OperationCanceledException) { Assert(phase == "extract" || phase == "cancel-data-moved", "Wrong cancellation"); }
                        catch (IOException error) { Assert(error.Message == "Injected portable rollback", "Unexpected I/O error"); }
                        Assert(File.ReadAllText(Path.Combine(target, "data", "keep.txt")) == "private content stays", "Private data lost during interruption"); Installation.Existing(target, CancellationToken.None);
                    }
                }
                Assert(Directory.GetDirectories(Root, Policy.StagePrefix + "*").Length == 0 && Directory.GetDirectories(Root, Policy.BackupPrefix + "*").Length == 0, "Completed rollback left a version tree");
            });
            Case("dev5 installation upgrades to dev6 without renaming its marker or losing data", () => {
                using (Bundle previous = Bundle.Open(Path.Combine(Root, "previous-version.exe"))) using (Bundle current = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    string target = Path.Combine(Root, "previous-version");
                    Installation.Install(previous, target, CancellationToken.None, null, false, null);
                    Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "keep.txt"), "dev5 user content");
                    Installation.Install(current, target, CancellationToken.None, null, false, null);
                    Assert(File.ReadAllText(Path.Combine(target, "data", "keep.txt")) == "dev5 user content", "Existing user data changed");
                    Assert(Installation.Existing(target, CancellationToken.None).version == Policy.CurrentVersion, "Version did not upgrade");
                    Assert(Policy.PortableMarker == "belka-portable.json", "Internal marker renamed");
                }
                try { using (Bundle invalid = Bundle.Open(Path.Combine(Root, "missing-previous-marker.exe"))) { } throw new Exception("Accepted dev5 without its required marker"); }
                catch (SetupFailure error) { Assert(error.Code == "portable_marker", "Wrong previous-version marker refusal"); }
            });
            Case("legacy without data upgrades, while legacy private folders and unknown root files are preserved by refusal", () => {
                using (Bundle legacy = Bundle.Open(Path.Combine(Root, "legacy.exe"))) using (Bundle portable = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    string target = Path.Combine(Root, "legacy"); Installation.Install(legacy, target, CancellationToken.None, null, false, null); Installation.Install(portable, target, CancellationToken.None, null, false, null); Assert(Installation.Existing(target, CancellationToken.None).version == Policy.CurrentVersion, "Legacy upgrade did not complete");
                    string unknown = Path.Combine(Root, "legacy-data"); Installation.Install(legacy, unknown, CancellationToken.None, null, false, null); Directory.CreateDirectory(Path.Combine(unknown, "data")); File.WriteAllText(Path.Combine(unknown, "data", "keep.txt"), "unowned private data");
                    try { Installation.Install(portable, unknown, CancellationToken.None, null, false, null); throw new Exception("Accepted legacy data without marker"); } catch (SetupFailure error) { Assert(error.Code == "unknown_file", "Wrong legacy private refusal"); }
                    Assert(File.ReadAllText(Path.Combine(unknown, "data", "keep.txt")) == "unowned private data", "Legacy private data changed");
                    string privateRoot = Path.Combine(Root, "unknown-pd"); Installation.Install(portable, privateRoot, CancellationToken.None, null, false, null); Directory.CreateDirectory(Path.Combine(privateRoot, "data")); File.WriteAllText(Path.Combine(privateRoot, "data", "keep.txt"), "private"); File.WriteAllText(Path.Combine(privateRoot, "notes.txt"), "unknown root note");
                    try { Installation.Install(portable, privateRoot, CancellationToken.None, null, false, null); throw new Exception("Accepted unknown root file"); } catch (SetupFailure error) { Assert(error.Code == "unknown_file", "Wrong unknown root refusal"); }
                    Assert(File.ReadAllText(Path.Combine(privateRoot, "notes.txt")) == "unknown root note", "Unknown root file changed");
                }
            });
            Case("a reparse data root is refused and its external target is not touched", () => {
                string target = Path.Combine(Root, "linked-data"); using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null); Directory.Move(Path.Combine(Root, "private-root-link"), Path.Combine(target, "data"));
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, null); throw new Exception("Accepted linked data root"); } catch (SetupFailure error) { Assert(error.Code == "reparse_path", "Wrong linked root refusal"); }
                    Assert(File.ReadAllText(Path.Combine(Root, "junction-outside", "keep.txt")) == "outside stays untouched", "External data changed");
                }
            });
            Case("blocked private data rollback retains both trees and reports their locations", () => {
                string target = Path.Combine(Root, "blocked-data"), staged = null, backup = null;
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null); Directory.CreateDirectory(Path.Combine(target, "data")); File.WriteAllText(Path.Combine(target, "data", "original.txt"), "keep original private data");
                    try { Installation.Install(bundle, target, CancellationToken.None, null, false, point => {
                        if (point != "after-data-moved") return; staged = Directory.GetDirectories(Root, Policy.StagePrefix + "*")[0]; backup = Directory.GetDirectories(Root, Policy.BackupPrefix + "*")[0]; Directory.CreateDirectory(Path.Combine(backup, "data")); File.WriteAllText(Path.Combine(backup, "data", "new.txt"), "preserve new unknown data too"); throw new IOException("Blocked private rollback");
                    }); throw new Exception("Expected preserved rollback refusal"); }
                    catch (SetupFailure error) { Assert(error.Code == "private_data_preserved" && error.Message.Contains(staged) && error.Message.Contains(backup), "Missing private data locations"); }
                    Assert(File.ReadAllText(Path.Combine(staged, "data", "original.txt")) == "keep original private data", "Original private data deleted"); Assert(File.ReadAllText(Path.Combine(backup, "data", "new.txt")) == "preserve new unknown data too", "New private data deleted");
                }
            });
            foreach (bool fail in new[] { false, true }) {
                Case(fail ? "transient data lock during rollback" : "transient data lock during activation", () => {
                    string parent = Path.Combine(Root, fail ? "locked-rollback" : "locked-activate");
                    string target = Path.Combine(parent, "app");
                    using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                        Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                        Directory.CreateDirectory(Path.Combine(target, "data"));
                        File.WriteAllText(Path.Combine(target, "data", "one.txt"), "original");
                        Thread release = null;
                        bool caught = false;
                        try {
                            Installation.Install(bundle, target, CancellationToken.None, null, false, point => {
                                if (point != "after-data-moved") return;
                                string stage = Directory.GetDirectories(parent, Policy.StagePrefix + "*").Single();
                                var busy = new FileStream(Path.Combine(stage, "data", "one.txt"), FileMode.Open, FileAccess.Read, FileShare.Read);
                                release = new Thread(() => { Thread.Sleep(220); busy.Dispose(); });
                                release.Start();
                                if (fail) throw new IOException("test rollback");
                            });
                        } catch (IOException err) {
                            if (err.Message != "test rollback") throw;
                            caught = true;
                        } finally {
                            if (release != null) release.Join();
                        }
                        Assert(release != null && caught == fail, "Wrong transaction result");
                        Assert(Directory.GetDirectories(parent).Single() == target, "Unfinished transaction");
                        Assert(File.ReadAllText(Path.Combine(target, "data", "one.txt")) == "original", "Lost original data");
                        Installation.Existing(target, CancellationToken.None);
                    }
                });
            }
            Case("persistent lock retains both the original data and the program backup", () => {
                string parent = Path.Combine(Root, "persistently-locked");
                string target = Path.Combine(parent, "app");
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) {
                    Installation.Install(bundle, target, CancellationToken.None, null, false, null);
                    Directory.CreateDirectory(Path.Combine(target, "data"));
                    File.WriteAllText(Path.Combine(target, "data", "keep.txt"), "retained");
                    FileStream busy = null;
                    string stage = null, backup = null;
                    try {
                        Installation.Install(bundle, target, CancellationToken.None, null, false, point => {
                            if (point != "after-data-moved") return;
                            stage = Directory.GetDirectories(parent, Policy.StagePrefix + "*").Single();
                            backup = Directory.GetDirectories(parent, Policy.BackupPrefix + "*").Single();
                            busy = new FileStream(Path.Combine(stage, "data", "keep.txt"), FileMode.Open, FileAccess.Read, FileShare.Read);
                            throw new IOException("force rollback while locked");
                        });
                        throw new Exception("Expected a bounded rollback failure");
                    } catch (SetupFailure err) {
                        Assert(err.Code == "private_data_preserved" && err.Message.Contains(stage) && err.Message.Contains(backup), "Missing recovery locations");
                    } finally {
                        if (busy != null) busy.Dispose();
                    }
                    Assert(File.ReadAllText(Path.Combine(stage, "data", "keep.txt")) == "retained", "Private data changed");
                    Installation.Existing(backup, CancellationToken.None);
                    Installation.Existing(stage, CancellationToken.None);
                }
            });
            int failed = 0; foreach (object row in Results) { var text = Policy.Json.Serialize(row); if (text.Contains("\"status\":\"failed\"")) failed++; }
            Console.WriteLine(Policy.Json.Serialize(new { status = failed == 0 ? "pass" : "failed", tests = Results, passed = Results.Count - failed, failed = failed, applicationExecuted = false, guiOpened = false, networkUsed = false, realLocalAppDataUsed = false }));
            return failed == 0 ? 0 : 1;
        }
    }
}
#endif
