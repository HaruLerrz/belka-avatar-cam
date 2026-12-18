using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace BelkaAvatarCam.CameraSetup {
#if !VERIFY_ONLY || LIFECYCLE_TEST
    internal sealed class CameraOwnedFile {
        public string name { get; set; }
        public long bytes { get; set; }
        public string sha256 { get; set; }
    }
    internal sealed class CameraOwnership {
        public int schemaVersion { get; set; }
        public string kind { get; set; }
        public string classId { get; set; }
        public string installRoot { get; set; }
        public CameraOwnedFile[] files { get; set; }
    }
    internal static class CameraOwnershipPolicy {
        internal static CameraOwnership Legacy(string root) {
            return new CameraOwnership { schemaVersion = 1, kind = "belka-camera-ownership-v1", classId = Constants.ClassId, installRoot = root,
                files = new CameraOwnedFile[] {
                    new CameraOwnedFile { name = Constants.Broker, bytes = PayloadManifest.BrokerBytes, sha256 = PayloadManifest.BrokerSha256 },
                    new CameraOwnedFile { name = Constants.Source, bytes = PayloadManifest.SourceBytes, sha256 = PayloadManifest.SourceSha256 }
                } };
        }
        internal static void Validate(CameraOwnership value, string root) {
            if (value == null || value.schemaVersion != 1 || value.kind != "belka-camera-ownership-v1" || value.classId != Constants.ClassId ||
                String.IsNullOrEmpty(value.installRoot) || !String.Equals(Path.GetFullPath(value.installRoot), Path.GetFullPath(root), StringComparison.OrdinalIgnoreCase) ||
                value.files == null || value.files.Length != 3) throw new SetupFailure("ownership_receipt", "鏡頭來源紀錄識別不符，已保留所有檔案。");
            HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (CameraOwnedFile file in value.files) {
                if (file == null || (file.name != Constants.Broker && file.name != Constants.Source && file.name != "BelkaAvatarCamCameraSetup.exe") ||
                    !names.Add(file.name) || file.bytes < 1 || file.bytes > 33554432 || file.sha256 == null || file.sha256.Length != 64)
                    throw new SetupFailure("ownership_receipt", "鏡頭來源紀錄含有未知檔案，已保留所有檔案。");
                foreach (char c in file.sha256) if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f'))
                    throw new SetupFailure("ownership_receipt", "鏡頭來源紀錄雜湊不符，已保留所有檔案。");
            }
        }
        internal static void Observed(CameraOwnedFile expected, long length, string sha256) {
            if (length != expected.bytes || sha256 != expected.sha256)
                throw new SetupFailure("installed_hash", "鏡頭檔案與來源紀錄不符，已保留所有檔案。");
        }
        // Only an install may migrate the exact pre-receipt pair. Do not add
        // these hashes to Legacy(): removal must retain its narrower policy.
        internal static void VerifyForInstall(CameraOwnership expected, bool registeredHere, bool hasReceipt,
            bool hasManager, bool hasArp, Action<CameraOwnedFile, bool> verify) {
            try {
                foreach (CameraOwnedFile file in expected.files) verify(file, true);
                return;
            } catch (SetupFailure failure) {
                if (failure.Code != "installed_hash" || !registeredHere || hasReceipt || hasManager || hasArp ||
                    expected.files.Length != 2 || expected.files[0].name != Constants.Broker || expected.files[1].name != Constants.Source) throw;
            }
            // Both files must be present and pass the same protected-handle
            // and byte checks. Never combine one old and one current file.
            verify(new CameraOwnedFile { name = Constants.Broker, bytes = 339968, sha256 = "0faa451a506c90ca5c724dd24dd079bb607f3533327315b19f1ee93bcd8faf2c" }, false);
            verify(new CameraOwnedFile { name = Constants.Source, bytes = 250368, sha256 = "722550154272e76c7646eb036754df2d050b993666abb89f6c2b8858d7f2ee36" }, false);
        }
    }
    // The transaction knows no paths, registry, process API or real filesystem.
    internal interface ICameraRemovalHost {
        void Preflight();
        bool Registered { get; }
        void Unregister();
        void VerifyUnregistered();
        void DeleteKnownPayloads();
        bool RemoveOwnedArp();
        void RestoreOwnedArp();
        bool ScheduleKnownManagementCleanup();
    }
    internal static class CameraRemovalTransaction {
        internal static bool Run(ICameraRemovalHost host) {
            host.Preflight();
            if (host.Registered) host.Unregister();
            host.VerifyUnregistered();
            host.DeleteKnownPayloads();
            bool hadArp = host.RemoveOwnedArp();
            try { return host.ScheduleKnownManagementCleanup(); }
            catch {
                if (hadArp) host.RestoreOwnedArp();
                throw;
            }
        }
    }
#endif
#if !VERIFY_ONLY
    internal static class CameraManagement {
        internal const string Manager = "BelkaAvatarCamCameraSetup.exe";
        internal const string Receipt = "camera-ownership.json";
        internal const string LockName = "BelkaAvatarCamCameraSetup.lock";
        internal const string Pending = "camera-removal-pending.txt";
        internal const string ArpPath = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BelkaAvatarCamCamera";
        internal const string DisplayName = "Belka 虛擬鏡頭元件";
        private const int DelayUntilReboot = 4;
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool MoveFileEx(string existing, string replacement, int flags);

        internal static void RequireAdministrator() {
            if (!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))
                throw new SetupFailure("administrator_required", "管理鏡頭元件需要 Windows 管理員核准，請重新開啟鏡頭管理。");
        }
        internal static bool Equal(string a, string b) {
            return String.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);
        }
        internal static string Registration(out bool keyPresent) {
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
            using (RegistryKey key = machine.OpenSubKey("Software\\Classes\\CLSID\\" + Constants.ClassId, false)) {
                keyPresent = key != null;
                if (key == null) return null;
                if (key.ValueCount != 0 || key.SubKeyCount != 1 || key.GetSubKeyNames()[0] != "InprocServer32")
                    throw new SetupFailure("registration_conflict", "鏡頭登記含有未知內容，已保留原狀。");
                using (RegistryKey server = key.OpenSubKey("InprocServer32", false)) {
                    if (server != null && (server.SubKeyCount != 0 || server.ValueCount != 2 || (server.GetValue("ThreadingModel") as string) != "Both"))
                        throw new SetupFailure("registration_conflict", "鏡頭登記含有未知內容，已保留原狀。");
                    string value = server == null ? null : server.GetValue(null) as string;
                    if (String.IsNullOrEmpty(value)) throw new SetupFailure("registration_conflict", "自家鏡頭登記內容不完整，已保留原狀；請由維護者檢查。");
                    return value;
                }
            }
        }
        private static bool Hex(string value) {
            if (value == null || value.Length != 64) return false;
            foreach (char c in value) if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f')) return false;
            return true;
        }
        private static byte[] CurrentManager() {
            string file = Assembly.GetExecutingAssembly().Location;
            uint? attributes = Native.Attributes(file);
            if (!attributes.HasValue || (attributes.Value & (Native.Directory | Native.ReparsePoint)) != 0)
                throw new SetupFailure("manager_source", "管理程式來源不符，請重新取得完整程式。");
            using (FileStream stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                if (stream.Length < 512 || stream.Length > 33554432) throw new SetupFailure("manager_source", "管理程式大小不符。");
                byte[] bytes = new byte[(int)stream.Length]; int offset = 0;
                while (offset < bytes.Length) { int count = stream.Read(bytes, offset, bytes.Length - offset); if (count == 0) throw new SetupFailure("manager_source", "管理程式不完整。"); offset += count; }
                return bytes;
            }
        }
        internal static CameraOwnership Ownership(string root) {
            string receipt = Path.Combine(root, Receipt);
            if (Native.Attributes(receipt).HasValue) {
                using (ProtectedHandle guard = ProtectedHandle.Open(receipt, false)) {
                    if (new FileInfo(receipt).Length > 65536) throw new SetupFailure("ownership_receipt", "鏡頭來源紀錄大小不符，已保留所有檔案。");
                    CameraOwnership result;
                    try { result = Constants.Json.Deserialize<CameraOwnership>(File.ReadAllText(receipt, Encoding.UTF8)); }
                    catch { throw new SetupFailure("ownership_receipt", "鏡頭來源紀錄無法讀取，已保留所有檔案。"); }
                    CameraOwnershipPolicy.Validate(result, root);
                    return result;
                }
            }
            // One explicit migration baseline: no untrusted receipt or guessed paths.
            List<CameraOwnedFile> known = new List<CameraOwnedFile>(CameraOwnershipPolicy.Legacy(root).files);
            string manager = Path.Combine(root, Manager);
            if (Native.Attributes(manager).HasValue) {
                byte[] self = CurrentManager();
                CameraOwnedFile entry = new CameraOwnedFile { name = Manager, bytes = self.Length, sha256 = Payloads.Hash(self) };
                Verify(root, entry, false); known.Add(entry);
            }
            return new CameraOwnership { schemaVersion = 1, kind = "belka-camera-ownership-v1", classId = Constants.ClassId, installRoot = root, files = known.ToArray() };
        }
        internal static void Verify(string root, CameraOwnedFile file, bool allowMissing) {
            string path = Path.Combine(root, file.name);
            if (!Native.Attributes(path).HasValue) {
                if (allowMissing) return;
                throw new SetupFailure("owned_file_missing", "鏡頭元件檔案不完整，請先安裝／修復，再重試移除。");
            }
            using (ProtectedHandle guard = ProtectedHandle.Open(path, false)) {
                CameraOwnershipPolicy.Observed(file, new FileInfo(path).Length, Payloads.HashFile(path));
            }
        }
        internal static bool CheckArp(string root) {
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
            using (RegistryKey key = machine.OpenSubKey(ArpPath, false)) {
                if (key == null) return false;
                HashSet<string> allowed = new HashSet<string>(new string[] { "DisplayName", "DisplayVersion", "InstallLocation", "UninstallString", "DisplayIcon", "NoModify", "NoRepair" }, StringComparer.OrdinalIgnoreCase);
                if (key.SubKeyCount != 0) throw new SetupFailure("arp_conflict", "Windows 移除入口含有其他內容，已保留。");
                foreach (string name in key.GetValueNames()) if (!allowed.Contains(name)) throw new SetupFailure("arp_conflict", "Windows 移除入口含有其他內容，已保留。");
                string location = key.GetValue("InstallLocation") as string;
                string command = key.GetValue("UninstallString") as string;
                if ((key.GetValue("DisplayName") as string) != DisplayName || String.IsNullOrEmpty(location) || !Equal(location, root) ||
                    command != "\"" + Path.Combine(root, Manager) + "\"")
                    throw new SetupFailure("arp_conflict", "Windows 移除入口與自家元件不符，已保留原狀。");
                return true;
            }
        }
        internal static void WriteArp(string root) {
            CheckArp(root);
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
            using (RegistryKey key = machine.CreateSubKey(ArpPath)) {
                key.SetValue("DisplayName", DisplayName);
                key.SetValue("DisplayVersion", "0.1.0-dev.6");
                key.SetValue("InstallLocation", root);
                key.SetValue("UninstallString", "\"" + Path.Combine(root, Manager) + "\"");
                key.SetValue("DisplayIcon", Path.Combine(root, Manager));
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }
        internal static void BeforeInstall(string root) {
            if (Native.Attributes(Path.Combine(root, Pending)).HasValue)
                throw new SetupFailure("restart_required", "上一輪移除仍待最後清理。請先重新啟動 Windows，再安裝／修復鏡頭元件。");
            bool hasArp = CheckArp(root);
            bool hasReceipt = Native.Attributes(Path.Combine(root, Receipt)).HasValue;
            bool hasManager = Native.Attributes(Path.Combine(root, Manager)).HasValue;
            CameraOwnership receipt = Ownership(root);
            bool present; string registration = Registration(out present);
            if (present && !Equal(registration, Path.Combine(root, Constants.Source)))
                throw new SetupFailure("registration_conflict", "自家鏡頭識別指向其他位置，已停止設定。");
            CameraOwnershipPolicy.VerifyForInstall(receipt, present, hasReceipt, hasManager, hasArp,
                delegate(CameraOwnedFile entry, bool allowMissing) { Verify(root, entry, allowMissing); });
        }
        private static void WriteNew(string path, byte[] bytes) {
            using (FileStream output = new FileStream(path, FileMode.CreateNew, System.Security.AccessControl.FileSystemRights.FullControl,
                FileShare.None, 65536, FileOptions.WriteThrough, SecurityPolicy.NewFile())) { output.Write(bytes, 0, bytes.Length); output.Flush(true); }
        }
        private static void ReplaceBound(string root, string name, byte[] data) {
            string destination = Path.Combine(root, name), hash = Payloads.Hash(data);
            if (Native.Attributes(destination).HasValue) using (ProtectedHandle guard = ProtectedHandle.Open(destination, false)) {
                if (new FileInfo(destination).Length == data.Length && Payloads.HashFile(destination) == hash) return;
            }
            string id = Guid.NewGuid().ToString("N"), temporary = Path.Combine(root, ".management-" + id), backup = Path.Combine(root, ".management-old-" + id);
            string previousHash = null;
            if (Native.Attributes(destination).HasValue) {
                using (ProtectedHandle guard = ProtectedHandle.Open(destination, false)) { previousHash = Payloads.HashFile(destination); }
                try { using (FileStream exclusive = new FileStream(destination, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
                catch (IOException) { throw new SetupFailure("manager_in_use", "鏡頭管理程式仍在使用中，請關閉其他管理視窗後重試。"); }
            }
            bool moved = false, placed = false;
            try {
                WriteNew(temporary, data);
                if (previousHash != null) { File.Move(destination, backup); moved = true; }
                File.Move(temporary, destination); placed = true;
                Payloads.VerifyFile(destination, data.Length, hash);
            } catch {
                if (placed && Payloads.HashFile(destination) == hash) File.Delete(destination);
                if (moved) File.Move(backup, destination);
                throw;
            } finally {
                if (Native.Attributes(temporary).HasValue && Payloads.HashFile(temporary) == hash) File.Delete(temporary);
            }
            if (moved) { using (ProtectedHandle guard = ProtectedHandle.Open(backup, false)) { if (Payloads.HashFile(backup) != previousHash) throw new SetupFailure("management_backup", "管理程式備份已變更，已保留。"); } File.Delete(backup); }
        }
        internal static void Persist(string root) {
            byte[] manager = CurrentManager();
            ReplaceBound(root, Manager, manager);
            CameraOwnership receipt = new CameraOwnership { schemaVersion = 1, kind = "belka-camera-ownership-v1", classId = Constants.ClassId, installRoot = root,
                files = new CameraOwnedFile[] {
                    new CameraOwnedFile { name = Constants.Broker, bytes = PayloadManifest.BrokerBytes, sha256 = PayloadManifest.BrokerSha256 },
                    new CameraOwnedFile { name = Constants.Source, bytes = PayloadManifest.SourceBytes, sha256 = PayloadManifest.SourceSha256 },
                    new CameraOwnedFile { name = Manager, bytes = manager.Length, sha256 = Payloads.Hash(manager) }
                } };
            foreach (CameraOwnedFile file in receipt.files) Verify(root, file, false);
            ReplaceBound(root, Receipt, Encoding.UTF8.GetBytes(Constants.Json.Serialize(receipt) + "\n"));
            // A failed later COM registration remains manageable through Windows Settings.
            WriteArp(root);
        }
        internal static Dictionary<string, object> RunBroker(string root, string argument) {
            if (argument != "--uninstall") throw new SetupFailure("invalid_operation", "鏡頭管理操作不符。");
            ProcessStartInfo start = new ProcessStartInfo(Path.Combine(root, Constants.Broker), argument) {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            using (Process process = new Process { StartInfo = start }) {
                if (!process.Start()) throw new SetupFailure("broker_start", "無法啟動已驗證的鏡頭管理元件。");
                Task<string> stdout = Task.Factory.StartNew(delegate { return BoundedOutput(process.StandardOutput); });
                Task<string> stderr = Task.Factory.StartNew(delegate { return BoundedOutput(process.StandardError); });
                if (!process.WaitForExit(30000)) {
                    try { process.Kill(); } catch { }
                    if (!process.WaitForExit(5000)) throw new SetupFailure("remove_cleanup", "本次鏡頭管理子程序仍未結束，檔案已保留。請關閉管理視窗，重新啟動 Windows 後再試。");
                    throw new SetupFailure("remove_timeout", "鏡頭移除尚未完成；已停止本次管理子程序，請重試。");
                }
                if (!Task.WaitAll(new Task[] { stdout, stderr }, 3000) || process.ExitCode != 0)
                    throw new SetupFailure("remove_failed", "鏡頭移除未完成。請停止輸出、關閉會議程式後重試；個人資料保留。");
                try { return Constants.Json.Deserialize<Dictionary<string, object>>(stdout.Result.Trim()); }
                catch { throw new SetupFailure("remove_receipt", "鏡頭移除回報不完整，已停止檔案清理。"); }
            }
        }
        private static string BoundedOutput(StreamReader reader) {
            StringBuilder result = new StringBuilder(); char[] buffer = new char[1024]; int count; bool overflow = false;
            while ((count = reader.Read(buffer, 0, buffer.Length)) > 0) { int take = Math.Min(count, 16384 - result.Length); result.Append(buffer, 0, take); overflow |= count != take; }
            if (overflow) throw new SetupFailure("output_limit", "鏡頭管理回報超過限制。");
            return result.ToString();
        }
        internal static string Remove(Action<string> progress) {
            RequireAdministrator();
            using (InstallPlan plan = new InstallPlan()) {
                if (!plan.OpenExisting()) {
                    bool present; Registration(out present);
                    if (present) throw new SetupFailure("missing_installation", "鏡頭仍有登記，但元件位置不完整；請先安裝／修復。");
                    return "這台電腦沒有此位置的 Belka 鏡頭元件；個人資料未變更。";
                }
                using (FileStream installationLock = InstallationLock.Acquire(plan.NativeRoot)) {
                    NativeRemovalHost host = new NativeRemovalHost(plan.NativeRoot, progress);
                    bool restart = CameraRemovalTransaction.Run(host);
                    return restart ? "Belka 鏡頭登記與影像元件已移除。請重新啟動 Windows，完成小型管理程式與收據清理。\r\n不會自動重啟；個人照片、人物動態及 AI 元件保留。\r\n未知檔案與舊版備份如有存在會保留，不會整個刪除系統資料夾。"
                        : "Belka 鏡頭登記與已驗證元件已移除。個人照片、人物動態及 AI 元件保留；未知檔案與舊版備份保留。";
                }
            }
        }
        private sealed class NativeRemovalHost : ICameraRemovalHost {
            private readonly string root; private readonly Action<string> progress; private CameraOwnership ownership; private bool registered, arpPresent;
            internal NativeRemovalHost(string root, Action<string> progress) { this.root = root; this.progress = progress; }
            public bool Registered { get { return registered; } }
            public void Preflight() {
                progress("正在核對鏡頭來源、固定位置與檔案…");
                CheckArp(root); ownership = Ownership(root);
                bool present; string current = Registration(out present); registered = present;
                if (present && !Equal(current, Path.Combine(root, Constants.Source)))
                    throw new SetupFailure("registration_conflict", "鏡頭登記指向其他位置，已停止移除並保留檔案。");
                foreach (CameraOwnedFile entry in ownership.files) {
                    Verify(root, entry, !registered);
                    if (entry.name == Manager || !Native.Attributes(Path.Combine(root, entry.name)).HasValue) continue;
                    try { using (FileStream exclusive = new FileStream(Path.Combine(root, entry.name), FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
                    catch (IOException) { throw new SetupFailure("component_in_use", "鏡頭元件仍被使用。請停止 Belka 輸出、關閉會議軟體後重試；程式不會結束其他應用程式。"); }
                    catch (UnauthorizedAccessException) { throw new SetupFailure("component_in_use", "無法獨占鏡頭元件。請關閉會議程式後重試，現有檔案保留。"); }
                }
                if (registered && (!Native.Attributes(Path.Combine(root, Constants.Broker)).HasValue || !Native.Attributes(Path.Combine(root, Constants.Source)).HasValue))
                    throw new SetupFailure("owned_file_missing", "已登記的元件不完整，請先安裝／修復。");
                using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (RegistryKey key = machine.OpenSubKey(ArpPath, true)) { arpPresent = key != null; }
            }
            public void Unregister() {
                progress("正在移除 Belka 的 Windows 鏡頭登記…");
                CameraOwnedFile broker = Array.Find(ownership.files, delegate(CameraOwnedFile file) { return file.name == Constants.Broker; });
                Verify(root, broker, false);
                using (ProtectedHandle guard = ProtectedHandle.Open(Path.Combine(root, Constants.Broker), false)) {
                    Dictionary<string, object> result = RunBroker(root, "--uninstall");
                    object value;
                    if (result == null || !result.TryGetValue("event", out value) || (value as string) != "uninstalled" ||
                        !result.TryGetValue("scope", out value) || (value as string) != "currentUser" ||
                        !result.TryGetValue("filesRemoved", out value) || !(value is bool) || (bool)value)
                        throw new SetupFailure("remove_receipt", "鏡頭移除回報識別不符，已停止檔案清理。");
                }
            }
            public void VerifyUnregistered() { bool present; Registration(out present); if (present) throw new SetupFailure("still_registered", "Windows 鏡頭登記仍存在，已保留元件以便重試。"); }
            public void DeleteKnownPayloads() {
                progress("正在清理已驗證的 Belka 鏡頭檔案…");
                foreach (CameraOwnedFile file in ownership.files) {
                    if (file.name == Manager) continue;
                    if (!Native.Attributes(Path.Combine(root, file.name)).HasValue) continue;
                    Verify(root, file, false);
                    File.Delete(Path.Combine(root, file.name));
                }
            }
            public bool RemoveOwnedArp() {
                CheckArp(root);
                using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64)) machine.DeleteSubKeyTree(ArpPath, false);
                return arpPresent;
            }
            public void RestoreOwnedArp() { WriteArp(root); }
            public bool ScheduleKnownManagementCleanup() {
                // Pending marker prevents reinstalling into paths queued for deletion.
                byte[] pending = Encoding.UTF8.GetBytes("BELKA-CAMERA-PENDING-REBOOT-v1\n" + root + "\n");
                string marker = Path.Combine(root, Pending);
                if (!Native.Attributes(marker).HasValue) WriteNew(marker, pending);
                Payloads.VerifyFile(marker, pending.Length, Payloads.Hash(pending));
                // Manager is queued LAST. Failure leaves an executable recovery entry.
                foreach (string name in new string[] { Pending, Receipt, LockName, Manager }) {
                    string target = Path.Combine(root, name);
                    if (!Native.Attributes(target).HasValue) continue;
                    if (name == Manager) {
                        CameraOwnedFile manager = Array.Find(ownership.files, delegate(CameraOwnedFile item) { return item.name == Manager; });
                        if (manager == null) throw new SetupFailure("unknown_manager", "管理程式來源不明，已保留，請由維護者檢查。");
                        Verify(root, manager, false);
                    } else if (name == Receipt) { Ownership(root); }
                    else if (name == Pending) { Payloads.VerifyFile(target, pending.Length, Payloads.Hash(pending)); }
                    else if (new FileInfo(target).Length != 0) throw new SetupFailure("unknown_lock", "設定鎖內容不符，已保留。");
                    if (name != LockName) using (ProtectedHandle guard = ProtectedHandle.Open(target, false)) { }
                    if (!MoveFileEx(target, null, DelayUntilReboot))
                        throw new SetupFailure("restart_cleanup", "鏡頭已停止提供影像，但無法排程最後清理。管理檔案已保留，可從目前視窗重試。");
                }
                return true;
            }
        }
    }
#endif
}
