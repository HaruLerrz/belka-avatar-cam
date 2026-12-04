#if SELFTEST
// Compiled only into the tiny isolated test runner, never into a delivery installer.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace BelkaAvatarCam.BootstrapSetup {
    internal static class SelfTest {
        private static readonly List<object> Results = new List<object>();
        private static string Root;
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
            Case("ZIP traversal rejected", () => Reject("traversal", "unsafe_path"));
            Case("ZIP symlink rejected", () => Reject("symlink", "entry_link"));
            Case("duplicate case-insensitive path rejected", () => Reject("duplicate", "entry_count"));
            Case("forged central-directory count rejected before entry allocation", () => Reject("bad-central", "entry_count"));
            Case("local and central header name mismatch rejected", () => Reject("bad-local-name", "zip_header"));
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
                    catch (SetupFailure error) { Assert(error.Code == "unknown_file", "Wrong refusal"); }
                    Assert(File.ReadAllText(note) == "keep this private note", "Personal file changed");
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
            Case("offscreen WinForms layout renders without showing a window", () => {
                using (Bundle bundle = Bundle.Open(Path.Combine(Root, "good.exe"))) using (var form = new Ui(bundle)) {
                    form.Text += "（離屏小型測試，未安裝）";
                    CreateHiddenHandles(form); form.PerformLayout();
                    using (var bitmap = new Bitmap(form.Width, form.Height)) {
                        form.DrawToBitmap(bitmap, new Rectangle(0, 0, bitmap.Width, bitmap.Height));
                        bitmap.Save(Path.Combine(Root, "installer-fixture.png"), ImageFormat.Png);
                    }
                    Assert(!form.Visible, "The fixture must remain hidden");
                    Assert(new FileInfo(Path.Combine(Root, "installer-fixture.png")).Length <= 500000, "Screenshot exceeds its bound");
                }
            });
            int failed = 0; foreach (object row in Results) { var text = Policy.Json.Serialize(row); if (text.Contains("\"status\":\"failed\"")) failed++; }
            Console.WriteLine(Policy.Json.Serialize(new { status = failed == 0 ? "pass" : "failed", tests = Results, passed = Results.Count - failed, failed = failed, applicationExecuted = false, guiOpened = false, networkUsed = false, realLocalAppDataUsed = false }));
            return failed == 0 ? 0 : 1;
        }
    }
}
#endif
