using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
#if !VERIFY_ONLY
using System.Windows.Forms;
#endif

[assembly: AssemblyTitle("Belka Avatar Cam Camera Setup")]
[assembly: AssemblyProduct("Belka Avatar Cam")]
[assembly: AssemblyVersion("0.1.0.6")]
[assembly: AssemblyFileVersion("0.1.0.6")]

namespace BelkaAvatarCam.CameraSetup {
    internal static class Constants {
        internal const string Broker = "BelkaAvatarCamBroker.exe";
        internal const string Source = "BelkaAvatarCamSource.dll";
        internal const string ClassId = "{9AD226F6-93D7-4A58-BA43-7F92A591A371}";
        internal const string Administrators = "S-1-5-32-544";
        internal const string System = "S-1-5-18";
        internal const string Users = "S-1-5-32-545";
        internal const string LocalService = "S-1-5-19";
        internal const string TrustedInstaller = "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464";
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 65536 };
    }
    internal sealed class SetupFailure : Exception {
        internal readonly string Code;
        internal SetupFailure(string code, string message) : base(message) { Code = code; }
    }
    internal static class Payloads {
        internal static byte[] Read(string name, long length, string expected) {
            if (length < 1 || length > 33554432) throw new SetupFailure("payload_size", "內嵌元件大小不符，請重新取得完整安裝程式。");
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) {
                if (stream == null || stream.Length != length) throw new SetupFailure("payload_missing", "安裝程式缺少完整元件，請重新下載。");
                byte[] bytes = new byte[(int)length]; int offset = 0;
                while (offset < bytes.Length) { int read = stream.Read(bytes, offset, bytes.Length - offset); if (read == 0) throw new SetupFailure("payload_truncated", "內嵌元件已截斷。"); offset += read; }
                if (stream.ReadByte() != -1 || Hash(bytes) != expected) throw new SetupFailure("payload_hash", "內嵌元件完整性檢查失敗，請重新下載。");
                return bytes;
            }
        }
        internal static string Hash(byte[] bytes) { using (SHA256 sha = SHA256.Create()) return Hex(sha.ComputeHash(bytes)); }
        internal static string HashFile(string path) { using (FileStream input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) using (SHA256 sha = SHA256.Create()) return Hex(sha.ComputeHash(input)); }
        private static string Hex(byte[] hash) { StringBuilder text = new StringBuilder(); foreach (byte value in hash) text.Append(value.ToString("x2", CultureInfo.InvariantCulture)); return text.ToString(); }
        internal static void VerifyFile(string path, long length, string expected) {
            using (ProtectedHandle handle = ProtectedHandle.Open(path, false)) {
                if (new FileInfo(path).Length != length || HashFile(path) != expected) throw new SetupFailure("installed_hash", "放置後的元件完整性檢查失敗，請重新執行完整安裝程式。");
            }
        }
    }
    internal static class Native {
        internal const uint InvalidAttributes = 0xffffffff, Directory = 0x10, ReparsePoint = 0x400;
        internal const uint ReadControl = 0x20000, ReadAttributes = 0x80, GenericRead = 0x80000000;
        internal const uint ShareRead = 1, ShareWrite = 2, OpenExisting = 3, BackupSemantics = 0x02000000, OpenReparsePoint = 0x00200000;
        [StructLayout(LayoutKind.Sequential)] internal struct FileInformation {
            internal uint Attributes; internal System.Runtime.InteropServices.ComTypes.FILETIME Creation, Access, Write;
            internal uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern uint GetFileAttributes(string path);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] internal static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileInformation info);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder text, uint length, uint flags);
        [DllImport("advapi32.dll", SetLastError = true)] internal static extern uint GetSecurityInfo(SafeFileHandle handle, int kind, uint flags, out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr descriptor);
        [DllImport("advapi32.dll")] internal static extern uint GetSecurityDescriptorLength(IntPtr descriptor);
        [DllImport("kernel32.dll")] internal static extern IntPtr LocalFree(IntPtr memory);
        [DllImport("shell32.dll")] internal static extern int SHGetKnownFolderPath(ref Guid folder, uint flags, IntPtr token, out IntPtr path);
        internal static uint? Attributes(string path) {
            uint attributes = GetFileAttributes(path); if (attributes != InvalidAttributes) return attributes;
            int error = Marshal.GetLastWin32Error(); if (error == 2 || error == 3) return null;
            throw new Win32Exception(error, "無法檢查固定安裝路徑。");
        }
    }
    internal static class SecurityPolicy {
        internal static bool Trusted(SecurityIdentifier sid) { return sid != null && (sid.Value == Constants.System || sid.Value == Constants.Administrators || sid.Value == Constants.TrustedInstaller); }
        internal static void Validate(RawSecurityDescriptor descriptor) {
            if (!Trusted(descriptor.Owner) || descriptor.DiscretionaryAcl == null || (descriptor.ControlFlags & ControlFlags.DiscretionaryAclPresent) == 0) throw new SetupFailure("unsafe_owner_acl", "現有安裝路徑的擁有者或存取權限不安全。安裝程式不會修改未知路徑的權限，請由系統管理員檢查。");
            const uint writable = 0x00000156u | 0x000d0000u | 0x40000000u | 0x10000000u | 0x02000000u | 0x01000000u;
            foreach (GenericAce ace in descriptor.DiscretionaryAcl) {
                if ((ace.AceFlags & AceFlags.InheritOnly) != 0) continue;
                QualifiedAce qualified = ace as QualifiedAce;
                if (qualified == null) throw new SetupFailure("unknown_acl", "安裝路徑使用無法安全判讀的權限設定。");
                if (qualified.AceQualifier == AceQualifier.AccessAllowed && (unchecked((uint)qualified.AccessMask) & writable) != 0 && !Trusted(qualified.SecurityIdentifier)) throw new SetupFailure("user_writable", "現有安裝位置允許一般使用者修改元件。安裝已停止，請由系統管理員檢查；程式不會自動改寫未知權限。");
            }
        }
        internal static int MemoryTests() {
            string good = "O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;BU)";
            string inheritOnly = good + "(A;OICIIO;GA;;;CO)";
            string[] pass = { good, inheritOnly, good + "(A;;GRGX;;;S-1-5-19)", "O:" + Constants.TrustedInstaller + "G:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;BU)" };
            string[] fail = { "O:BAG:BA", "O:S-1-5-21-1-2-3-1001G:BAD:P(A;;FA;;;BA)", good + "(A;;FW;;;BU)", good + "(A;;WD;;;BU)", good + "(D;;FW;;;BU)(A;;FW;;;BU)", good + "(A;;GA;;;WD)", good + "(A;;FW;;;S-1-5-19)" };
            int count = 0; foreach (string sddl in pass) { Validate(new RawSecurityDescriptor(sddl)); count++; }
            foreach (string sddl in fail) { bool refused = false; try { Validate(new RawSecurityDescriptor(sddl)); } catch (SetupFailure) { refused = true; } if (!refused) throw new Exception("ACL negative test unexpectedly accepted"); count++; }
            return count;
        }
#if !VERIFY_ONLY
        internal static DirectorySecurity NewDirectory() {
            DirectorySecurity security = new DirectorySecurity(); security.SetOwner(new SecurityIdentifier(Constants.Administrators)); security.SetAccessRuleProtection(true, false);
            foreach (string sid in new string[] { Constants.System, Constants.Administrators }) security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(Constants.Users), FileSystemRights.ReadAndExecute, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(Constants.LocalService), FileSystemRights.ReadAndExecute, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow)); return security;
        }
        internal static FileSecurity NewFile() {
            FileSecurity security = new FileSecurity(); security.SetOwner(new SecurityIdentifier(Constants.Administrators)); security.SetAccessRuleProtection(true, false);
            foreach (string sid in new string[] { Constants.System, Constants.Administrators }) security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid), FileSystemRights.FullControl, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(Constants.Users), FileSystemRights.ReadAndExecute, AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(Constants.LocalService), FileSystemRights.ReadAndExecute, AccessControlType.Allow)); return security;
        }
#endif
    }
    internal sealed class ProtectedHandle : IDisposable {
        private readonly SafeFileHandle handle;
        private ProtectedHandle(SafeFileHandle handle) { this.handle = handle; }
        internal static ProtectedHandle Open(string path, bool directory) {
            string canonical = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
            SafeFileHandle handle = Native.CreateFile(canonical, Native.ReadControl | Native.ReadAttributes | (directory ? 0 : Native.GenericRead), Native.ShareRead | (directory ? Native.ShareWrite : 0), IntPtr.Zero, Native.OpenExisting, Native.BackupSemantics | Native.OpenReparsePoint, IntPtr.Zero);
            if (handle.IsInvalid) { int error = Marshal.GetLastWin32Error(); handle.Dispose(); throw new Win32Exception(error, "無法安全開啟安裝路徑。"); }
            try { ValidateOpenHandle(handle, canonical, directory); return new ProtectedHandle(handle); } catch { handle.Dispose(); throw; }
        }
        internal static void ValidateOpenHandle(SafeFileHandle handle, string path, bool directory) {
            string canonical = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
                Native.FileInformation info; if (!Native.GetFileInformationByHandle(handle, out info)) throw new Win32Exception(Marshal.GetLastWin32Error());
                if ((info.Attributes & Native.ReparsePoint) != 0 || (((info.Attributes & Native.Directory) != 0) != directory) || (!directory && info.Links != 1)) throw new SetupFailure("reparse_or_link", "安裝位置含有重新解析點、連結或不符預期的項目；安裝已停止。");
                StringBuilder name = new StringBuilder(32768); uint size = Native.GetFinalPathNameByHandle(handle, name, (uint)name.Capacity, 0);
                if (size == 0 || size >= name.Capacity) throw new Win32Exception(Marshal.GetLastWin32Error());
                string final = name.ToString(); if (final.StartsWith("\\\\?\\UNC\\", StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("network_path", "不支援網路安裝路徑。");
                if (final.StartsWith("\\\\?\\", StringComparison.Ordinal)) final = final.Substring(4);
                if (!String.Equals(Path.GetFullPath(final).TrimEnd('\\'), canonical, StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("redirected_path", "安裝路徑與實際開啟的位置不一致；安裝已停止。");
                IntPtr owner, group, dacl, sacl, descriptor; uint rc = Native.GetSecurityInfo(handle, 1, 5, out owner, out group, out dacl, out sacl, out descriptor);
                if (rc != 0) throw new Win32Exception((int)rc, "無法驗證安裝位置的存取權限。");
                try { uint length = Native.GetSecurityDescriptorLength(descriptor); if (length < 20 || length > 1048576) throw new SetupFailure("security_descriptor", "安全描述元大小不符。"); byte[] raw = new byte[(int)length]; Marshal.Copy(descriptor, raw, 0, raw.Length); SecurityPolicy.Validate(new RawSecurityDescriptor(raw, 0)); }
                finally { if (descriptor != IntPtr.Zero) Native.LocalFree(descriptor); }
        }
        public void Dispose() { handle.Dispose(); }
    }
    internal sealed class InstallPlan : IDisposable {
        internal readonly string ProgramFiles, AppRoot, NativeRoot;
        private readonly List<ProtectedHandle> directories = new List<ProtectedHandle>();
        internal InstallPlan() {
            Guid folder = new Guid("905e63b6-c1bf-494e-b29c-65b732d3d21a"); IntPtr memory;
            int hr = Native.SHGetKnownFolderPath(ref folder, 0, IntPtr.Zero, out memory); if (hr < 0) Marshal.ThrowExceptionForHR(hr);
            try { ProgramFiles = Path.GetFullPath(Marshal.PtrToStringUni(memory)).TrimEnd('\\'); } finally { Marshal.FreeCoTaskMem(memory); }
            if (!Environment.Is64BitProcess || ProgramFiles.Length < 4 || ProgramFiles[1] != ':' || ProgramFiles.StartsWith("\\\\", StringComparison.Ordinal)) throw new SetupFailure("architecture_or_path", "請使用 Windows x64 的完整安裝程式。");
            AppRoot = Path.Combine(ProgramFiles, "BelkaAvatarCam"); NativeRoot = Path.Combine(AppRoot, "native");
        }
        internal Dictionary<string, object> ReadOnlyReport() {
            List<object> paths = new List<object>();
            foreach (string path in new string[] { ProgramFiles, AppRoot, NativeRoot }) {
                uint? attributes = Native.Attributes(path); bool exists = attributes.HasValue;
                if (exists) using (ProtectedHandle handle = ProtectedHandle.Open(path, true)) { }
                paths.Add(new Dictionary<string, object> { { "path", path }, { "exists", exists }, { "action", exists ? "validate-only" : "would-create-protected-directory" } });
            }
            return new Dictionary<string, object> { { "installRoot", NativeRoot }, { "paths", paths }, { "files", new string[] { Constants.Broker, Constants.Source } }, { "mutated", false }, { "registrationInvoked", false } };
        }
#if !VERIFY_ONLY
        internal void Prepare() {
            directories.Add(ProtectedHandle.Open(ProgramFiles, true));
            Ensure(AppRoot); Ensure(NativeRoot);
        }
        internal bool OpenExisting() {
            directories.Add(ProtectedHandle.Open(ProgramFiles, true));
            if (!Native.Attributes(AppRoot).HasValue) return false;
            directories.Add(ProtectedHandle.Open(AppRoot, true));
            if (!Native.Attributes(NativeRoot).HasValue) return false;
            directories.Add(ProtectedHandle.Open(NativeRoot, true)); return true;
        }
        internal void Ensure(string path) {
            uint? attributes = Native.Attributes(path);
            if (!attributes.HasValue) Directory.CreateDirectory(path, SecurityPolicy.NewDirectory());
            directories.Add(ProtectedHandle.Open(path, true));
        }
#endif
        public void Dispose() { for (int i = directories.Count - 1; i >= 0; i--) directories[i].Dispose(); }
    }
#if !VERIFY_ONLY
    internal static class InstallationLock {
        internal static FileStream Acquire(string root) {
            string path = Path.Combine(root, "BelkaAvatarCamCameraSetup.lock");
            uint? attributes = Native.Attributes(path);
            if (attributes.HasValue) using (ProtectedHandle known = ProtectedHandle.Open(path, false)) { }
            FileStream stream = null;
            try {
                if (attributes.HasValue) stream = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
                else {
                    FileSecurity security = new FileSecurity(); security.SetOwner(new SecurityIdentifier(Constants.Administrators)); security.SetAccessRuleProtection(true, false);
                    foreach (string sid in new string[] { Constants.System, Constants.Administrators }) security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid), FileSystemRights.FullControl, AccessControlType.Allow));
                    stream = new FileStream(path, FileMode.CreateNew, FileSystemRights.FullControl, FileShare.None, 4096, FileOptions.None, security);
                }
                ProtectedHandle.ValidateOpenHandle(stream.SafeFileHandle, path, false);
                return stream;
            } catch (IOException) { if (stream != null) stream.Dispose(); throw new SetupFailure("installation_busy", "另一個鏡頭設定程序仍在執行。請等該視窗完成後再重試。"); }
              catch { if (stream != null) stream.Dispose(); throw; }
        }
    }
    internal static class Installer {
        internal static string Run(Action<string> progress) {
            if (!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)) throw new SetupFailure("administrator_required", "設定鏡頭元件需要 Windows 管理員核准，請從程式重新開啟設定。");
            byte[] broker = Payloads.Read("BelkaAvatarCam.Embedded.Broker", PayloadManifest.BrokerBytes, PayloadManifest.BrokerSha256);
            byte[] source = Payloads.Read("BelkaAvatarCam.Embedded.Source", PayloadManifest.SourceBytes, PayloadManifest.SourceSha256);
            using (InstallPlan plan = new InstallPlan()) {
                progress("正在檢查固定安裝位置與元件完整性…"); plan.Prepare();
                using (FileStream installationLock = InstallationLock.Acquire(plan.NativeRoot)) {
                CameraManagement.BeforeInstall(plan.NativeRoot);
                string brokerPath = Path.Combine(plan.NativeRoot, Constants.Broker), sourcePath = Path.Combine(plan.NativeRoot, Constants.Source);
                foreach (string file in new string[] { brokerPath, sourcePath }) {
                    if (!Native.Attributes(file).HasValue) continue;
                    using (ProtectedHandle handle = ProtectedHandle.Open(file, false)) { }
                    try { using (FileStream exclusive = new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
                    catch (IOException) { throw new SetupFailure("component_in_use", "鏡頭元件仍在使用中。請停止 Belka 輸出，關閉會議軟體後，再按一次鏡頭設定；現有檔案尚未更動。"); }
                    catch (UnauthorizedAccessException) { throw new SetupFailure("component_in_use", "鏡頭元件仍在使用中。請停止 Belka 輸出，關閉會議軟體後，再按一次鏡頭設定；現有檔案尚未更動。"); }
                }
                string id = DateTime.UtcNow.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + "-" + Guid.NewGuid().ToString("N");
                string stage = Path.Combine(plan.NativeRoot, "stage-" + id); plan.Ensure(stage);
                string stagedBroker = Path.Combine(stage, Constants.Broker), stagedSource = Path.Combine(stage, Constants.Source);
                WriteNew(stagedBroker, broker); WriteNew(stagedSource, source);
                Payloads.VerifyFile(stagedBroker, PayloadManifest.BrokerBytes, PayloadManifest.BrokerSha256); Payloads.VerifyFile(stagedSource, PayloadManifest.SourceBytes, PayloadManifest.SourceSha256);
                string backup = null; bool oldBroker = Native.Attributes(brokerPath).HasValue, oldSource = Native.Attributes(sourcePath).HasValue;
                if (oldBroker || oldSource) { backup = Path.Combine(plan.NativeRoot, "previous-" + id); plan.Ensure(backup); }
                bool movedBroker = false, movedSource = false, placedBroker = false, placedSource = false;
                try {
                    if (oldBroker) { File.Move(brokerPath, Path.Combine(backup, Constants.Broker)); movedBroker = true; }
                    if (oldSource) { File.Move(sourcePath, Path.Combine(backup, Constants.Source)); movedSource = true; }
                    File.Move(stagedBroker, brokerPath); placedBroker = true; File.Move(stagedSource, sourcePath); placedSource = true;
                    Payloads.VerifyFile(brokerPath, PayloadManifest.BrokerBytes, PayloadManifest.BrokerSha256); Payloads.VerifyFile(sourcePath, PayloadManifest.SourceBytes, PayloadManifest.SourceSha256);
                } catch (Exception placement) {
                    try { if (placedSource) DeleteOwnNew(sourcePath, PayloadManifest.SourceSha256); if (placedBroker) DeleteOwnNew(brokerPath, PayloadManifest.BrokerSha256); if (movedBroker) File.Move(Path.Combine(backup, Constants.Broker), brokerPath); if (movedSource) File.Move(Path.Combine(backup, Constants.Source), sourcePath); }
                    catch (Exception rollback) { throw new SetupFailure("restore_failed", "元件放置未完成，且舊版還原需要管理員協助。已保留備份：" + backup + "\r\n" + rollback.Message); }
                    throw new SetupFailure("placement_failed", "元件無法替換，原有檔案已還原。請關閉會議程式後重試。\r\n" + placement.Message);
                }
                progress("正在保存鏡頭管理與 Windows 移除入口…");
                CameraManagement.Persist(plan.NativeRoot);
                progress("正在向 Windows 登記 Belka 鏡頭元件…");
                using (ProtectedHandle brokerLock = ProtectedHandle.Open(brokerPath, false)) using (ProtectedHandle sourceLock = ProtectedHandle.Open(sourcePath, false)) {
                    Payloads.VerifyFile(brokerPath, PayloadManifest.BrokerBytes, PayloadManifest.BrokerSha256); Payloads.VerifyFile(sourcePath, PayloadManifest.SourceBytes, PayloadManifest.SourceSha256);
                    Register(brokerPath, sourcePath);
                }
                return "元件設定完成。請回到 Belka Avatar Cam 開始輸出，再於會議軟體中選擇名稱以「Belka Avatar Cam」開頭的鏡頭；Windows 後綴會依系統語言顯示。" + (backup == null ? "" : "\r\n上一版元件已保留：" + backup);
                }
            }
        }
        private static void WriteNew(string path, byte[] bytes) { using (FileStream file = new FileStream(path, FileMode.CreateNew, FileSystemRights.FullControl, FileShare.None, 65536, FileOptions.WriteThrough, SecurityPolicy.NewFile())) { file.Write(bytes, 0, bytes.Length); file.Flush(true); } }
        private static void DeleteOwnNew(string path, string expected) { using (ProtectedHandle handle = ProtectedHandle.Open(path, false)) { if (Payloads.HashFile(path) != expected) throw new SetupFailure("changed_file", "新元件已被其他程序修改，未刪除任何未知檔案。"); } File.Delete(path); }
        private sealed class Captured { internal string Text; internal bool Truncated; }
        private static Captured Capture(StreamReader reader) { StringBuilder output = new StringBuilder(); char[] buffer = new char[1024]; bool truncated = false; int read; while ((read = reader.Read(buffer, 0, buffer.Length)) > 0) { int take = Math.Min(read, 16384 - output.Length); if (take > 0) output.Append(buffer, 0, take); if (take != read) truncated = true; } return new Captured { Text = output.ToString(), Truncated = truncated }; }
        private static void Register(string brokerPath, string sourcePath) {
            ProcessStartInfo start = new ProcessStartInfo(brokerPath, "--install") { WorkingDirectory = Path.GetDirectoryName(brokerPath), UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
            using (Process process = new Process { StartInfo = start }) {
                if (!process.Start()) throw new SetupFailure("broker_start", "無法啟動已驗證的鏡頭設定元件。");
                Task<Captured> stdout = Task.Factory.StartNew(delegate { return Capture(process.StandardOutput); }); Task<Captured> stderr = Task.Factory.StartNew(delegate { return Capture(process.StandardError); });
                if (!process.WaitForExit(30000)) { try { process.Kill(); } catch { } if (!process.WaitForExit(5000)) throw new SetupFailure("broker_cleanup", "鏡頭設定程序無回應；請關閉程式後重試。新元件與上一版備份均已保留。"); throw new SetupFailure("broker_timeout", "鏡頭設定逾時，程序已結束。請重試；已放置的元件與上一版備份仍保留。"); }
                bool captured = Task.WaitAll(new Task[] { stdout, stderr }, 2000);
                string output = captured ? stdout.Result.Text.Trim() : "", error = captured ? stderr.Result.Text.Trim() : "輸出擷取未完成";
                if (process.ExitCode != 0 || !captured || stdout.Result.Truncated || stderr.Result.Truncated) throw new SetupFailure("registration_failed", "Windows 鏡頭元件登記未完成，請重試。新元件與上一版備份仍保留。\r\n" + output + "\r\n" + error);
                Dictionary<string, object> receipt; try { receipt = Constants.Json.Deserialize<Dictionary<string, object>>(output); } catch { throw new SetupFailure("registration_receipt", "鏡頭設定回報格式不符；元件保留在受保護位置，請重試。"); }
                object eventValue, pathValue; if (receipt == null || !receipt.TryGetValue("event", out eventValue) || !String.Equals(eventValue as string, "installed", StringComparison.Ordinal) || !receipt.TryGetValue("sourcePath", out pathValue) || !String.Equals(Path.GetFullPath(pathValue as string ?? ""), sourcePath, StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("registration_receipt", "鏡頭設定回報與固定安裝位置不符，請重試。");
                using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64)) using (RegistryKey key = machine.OpenSubKey("Software\\Classes\\CLSID\\" + Constants.ClassId + "\\InprocServer32", false)) {
                    string installed = key == null ? null : key.GetValue(null) as string; if (installed == null || !String.Equals(Path.GetFullPath(installed), sourcePath, StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("registry_verification", "Windows 登記結果未指向已驗證的鏡頭元件；請重試。");
                }
            }
        }
    }
    internal sealed class SetupForm : Form {
        private readonly Label status = new Label(); private readonly TextBox details = new TextBox();
        private readonly Button install = new Button(), remove = new Button(), close = new Button();
        private readonly ProgressBar progress = new ProgressBar(); private bool busy;
        internal int Result = 2;
        internal SetupForm() {
            Text = "Belka 虛擬鏡頭元件管理"; ClientSize = new Size(690, 450); FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false; MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen; AutoScaleMode = AutoScaleMode.Dpi;
            Font = new Font("Microsoft JhengHei UI", 10F); BackColor = Color.FromArgb(13, 13, 13); ForeColor = Color.White;
            status.SetBounds(24, 24, 640, 60); status.Text = "選擇安裝／修復，或只移除系統鏡頭元件。";
            progress.SetBounds(24, 94, 640, 18); progress.Visible = false;
            details.SetBounds(24, 130, 640, 210); details.Multiline = true; details.ReadOnly = true; details.ScrollBars = ScrollBars.Vertical;
            details.BackColor = Color.FromArgb(25, 25, 25); details.ForeColor = Color.White;
            details.Text = "主程式與個人照片可留在你選的程式資料夾。\r\n系統鏡頭另放 Program Files\\BelkaAvatarCam\\native，需要 Windows 管理員核准。\r\n\r\n移除鏡頭不會刪除人物、照片或本機 AI 元件。最後的小型管理程式清理可能需要重新啟動 Windows，程式不會自動重啟。";
            install.SetBounds(24, 370, 200, 42); install.Text = "安裝／修復";
            install.UseVisualStyleBackColor = false; install.BackColor = Color.White; install.ForeColor = Color.Black;
            remove.SetBounds(240, 370, 200, 42); remove.Text = "移除鏡頭元件";
            close.SetBounds(544, 370, 120, 42); close.Text = "關閉";
            install.Click += delegate { Begin(false); }; remove.Click += delegate {
                if (MessageBox.Show(this, "請先停止 Belka 輸出並關閉會議程式。\r\n\r\n只移除 Windows 的 Belka 虛擬鏡頭元件；個人照片、人物動態與 AI 元件會保留。\r\n可能需要重新啟動 Windows 才能完成最後清理。\r\n\r\n確定移除？", "移除 Belka 鏡頭元件", MessageBoxButtons.OKCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.OK) Begin(true);
            };
            close.Click += delegate { Close(); };
            Controls.AddRange(new Control[] { status, progress, details, install, remove, close }); CancelButton = close;
            FormClosing += delegate(object sender, FormClosingEventArgs args) { if (busy) args.Cancel = true; };
        }
        private void Begin(bool uninstall) {
            if (busy) return; busy = true; install.Enabled = remove.Enabled = close.Enabled = false;
            progress.Visible = true; progress.Style = ProgressBarStyle.Marquee;
            status.Text = uninstall ? "正在檢查鏡頭移除條件…" : "正在檢查並設定鏡頭元件…";
            BackgroundWorker worker = new BackgroundWorker(); worker.WorkerReportsProgress = true;
            worker.ProgressChanged += delegate(object sender, ProgressChangedEventArgs args) { status.Text = args.UserState as string; };
            worker.DoWork += delegate(object sender, DoWorkEventArgs args) {
                Action<string> update = delegate(string text) { worker.ReportProgress(0, text); };
                args.Result = uninstall ? CameraManagement.Remove(update) : Installer.Run(update);
            };
            worker.RunWorkerCompleted += delegate(object sender, RunWorkerCompletedEventArgs args) {
                busy = false; install.Enabled = remove.Enabled = close.Enabled = true; progress.Style = ProgressBarStyle.Blocks;
                if (args.Error != null) {
                    Result = 2; status.Text = uninstall ? "鏡頭移除尚未完成" : "鏡頭設定尚未完成";
                    SetupFailure failure = args.Error as SetupFailure;
                    details.Text = args.Error.Message + "\r\n\r\n診斷代碼：" + (failure == null ? args.Error.GetType().Name : failure.Code);
                } else {
                    Result = 0; progress.Value = 100; status.Text = uninstall ? "鏡頭移除步驟完成，請查看下方說明" : "鏡頭元件設定完成";
                    details.Text = args.Result as string;
                }
                worker.Dispose(); close.Focus();
            };
            worker.RunWorkerAsync();
        }
    }
#endif
    internal static class Program {
        [STAThread] private static int Main(string[] args) {
#if LIFECYCLE_TEST
            return LifecycleSelfTest.Run(args);
#elif VERIFY_ONLY
            try { if (args.Length != 1 || args[0] != "--verify-only") throw new Exception("Only --verify-only is supported by this non-installing verifier"); byte[] broker = Payloads.Read("BelkaAvatarCam.Embedded.Broker", PayloadManifest.BrokerBytes, PayloadManifest.BrokerSha256), source = Payloads.Read("BelkaAvatarCam.Embedded.Source", PayloadManifest.SourceBytes, PayloadManifest.SourceSha256); int tests = SecurityPolicy.MemoryTests(); using (InstallPlan plan = new InstallPlan()) { Console.WriteLine(Constants.Json.Serialize(new Dictionary<string, object> { { "protocolVersion", 1 }, { "mode", "verify-only-asInvoker" }, { "brokerSha256", Payloads.Hash(broker) }, { "sourceSha256", Payloads.Hash(source) }, { "brokerBytes", broker.Length }, { "sourceBytes", source.Length }, { "aclPolicyMemoryTests", tests }, { "plan", plan.ReadOnlyReport() }, { "mutated", false }, { "registrationInvoked", false } })); } return 0; } catch (Exception error) { Console.Error.WriteLine(Constants.Json.Serialize(new Dictionary<string, object> { { "mode", "verify-only-asInvoker" }, { "error", error.Message }, { "mutated", false }, { "registrationInvoked", false } })); return 2; }
#else
            if (args.Length != 0) { MessageBox.Show("請從 Belka Avatar Cam 開啟鏡頭設定。安裝程式不接受自訂路徑或註冊指令。", "Belka Avatar Cam", MessageBoxButtons.OK, MessageBoxIcon.Information); return 2; }
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); using (SetupForm form = new SetupForm()) { Application.Run(form); return form.Result; }
#endif
        }
    }
}
