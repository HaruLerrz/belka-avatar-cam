// Per-user application installer. No network, camera, elevation, or runtime installation.
// The appended payload is integrity checked, not authenticated: this build is unsigned.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Belka Avatar Cam Installer")]
[assembly: AssemblyProduct("Belka Avatar Cam")]
[assembly: AssemblyVersion("0.1.0.6")]
[assembly: AssemblyFileVersion("0.1.0.6")]

namespace BelkaAvatarCam.BootstrapSetup {
    internal sealed class SetupFailure : Exception {
        internal readonly string Code;
        internal SetupFailure(string code, string text) : base(text) { Code = code; }
    }
    internal sealed class FileRow { public string path; public long bytes; public string sha256; }
    internal sealed class PackageManifest {
        public int schemaVersion;
        public string kind, version, target, rootPrefix, executable, payloadSha256;
        public long payloadBytes, expandedBytes, firstUseDownloadBytes, firstUseExpandedBytes, firstUsePeakDiskBytes;
        public FileRow[] files;
    }
    internal sealed class InstallReceipt {
        public int schemaVersion;
        public string kind, manifestSha256;
        public PackageManifest package;
        public DiskOptimizationReceipt diskOptimization;
    }
    internal sealed class ProgressInfo {
        internal readonly string Phase, Message; internal readonly long Done, Total;
        internal ProgressInfo(string phase, string text, long done, long total) { Phase = phase; Message = text; Done = done; Total = total; }
    }
    internal static class Policy {
        internal const long MaxSetupBytes = 200000000, MaxExpandedBytes = 1000000000;
        internal const int MaxManifestBytes = 1048576, MaxEntries = 10000, FooterBytes = 112;
        internal const int MaxPathCharacters = 245, TransactionTokenCharacters = 16;
        internal const string StagePrefix = ".b-", BackupPrefix = ".p-";
        internal const string Receipt = "_BELKA-INSTALL.json", Kind = "belka-bootstrap-setup-v1";
        internal const string CurrentVersion = "0.1.0-dev.6", PortableMarker = "belka-portable.json", DataDirectory = "data";
        internal static readonly byte[] Magic = Encoding.ASCII.GetBytes("BELKA-SETUP-v1\0\0");
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = MaxManifestBytes, RecursionLimit = 32 };
        internal static readonly Regex HashPattern = new Regex("^[a-f0-9]{64}$", RegexOptions.CultureInvariant);
        internal static string Hash(byte[] bytes) { using (SHA256 sha = SHA256.Create()) return Hex(sha.ComputeHash(bytes)); }
        internal static string Hex(byte[] bytes) { return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant(); }
        internal static string Relative(string value) {
            if (String.IsNullOrEmpty(value) || value.Length > 220 || value.StartsWith("/") || value.Contains("\\") || value.Any(c => c < 32 || c == 127 || "<>:\"|?*".Contains(c)))
                throw new SetupFailure("unsafe_path", "安裝包內有不安全的檔案路徑，請重新取得完整安裝程式。");
            foreach (string part in value.Split('/')) {
                if (part.Length == 0 || part == "." || part == ".." || part.EndsWith(".") || part.EndsWith(" ") || Regex.IsMatch(part, "^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\\.|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant))
                    throw new SetupFailure("unsafe_path", "安裝包內有不安全的檔案名稱，請重新取得完整安裝程式。");
            }
            return value;
        }
        internal static string Full(string value) { return Path.GetFullPath(value).TrimEnd(Path.DirectorySeparatorChar); }
        internal static string Under(string root, string relative) {
            string basePath = Full(root), combined = Path.Combine(basePath, Relative(relative).Replace('/', Path.DirectorySeparatorChar));
            // Reject before .NET Framework normalization can itself throw PathTooLongException.
            if (combined.Length > MaxPathCharacters) throw new SetupFailure("unsafe_path", "安裝路徑過長，尚未寫入主程式。請將錯誤代碼提供給專案維護者。");
            string result = Full(combined);
            if (!result.StartsWith(basePath + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new SetupFailure("unsafe_path", "安裝路徑過長或超出安裝資料夾，請使用一般 Windows 使用者路徑。");
            return result;
        }
        internal static string TransactionPath(string parent, string prefix, string token) {
            if ((prefix != StagePrefix && prefix != BackupPrefix) || !Regex.IsMatch(token, "^[a-f0-9]{" + TransactionTokenCharacters + "}$")) throw new SetupFailure("transaction_path", "安裝暫存位置不完整。");
            string result = Full(Path.Combine(parent, prefix + token));
            if (!String.Equals(Path.GetDirectoryName(result), Full(parent), StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("transaction_path", "安裝暫存位置超出範圍。");
            NoReparse(result);
            if (File.Exists(result) || Directory.Exists(result)) throw new SetupFailure("transaction_conflict", "安裝暫存位置已被使用，已保留原有資料。請重試安裝。");
            return result;
        }
        internal static void PreflightInstallPaths(PackageManifest manifest, params string[] roots) {
            foreach (string root in roots) { NoReparse(root); Under(root, Receipt); Under(root, DataDirectory); foreach (FileRow row in manifest.files) Under(root, row.path); }
        }
        internal static string Destination(string text) {
            if (String.IsNullOrWhiteSpace(text) || !Regex.IsMatch(text.Trim(), "^[A-Za-z]:[\\\\/]")) throw new SetupFailure("destination", "請選擇本機磁碟的完整目的路徑，例如 D:\\BelkaAvatarCam。");
            string target = Full(text.Trim()); if (Path.GetPathRoot(target).TrimEnd('\\').Equals(target, StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("destination", "請選擇程式專用資料夾，避免直接安裝到磁碟根目錄。");
            NoReparse(target); return target;
        }
        internal static void ValidatePortableMarker(byte[] bytes) {
            try {
                if (bytes.Length < 2 || bytes.Length > 4096) throw new Exception();
                var value = Json.Deserialize<Dictionary<string, object>>(new UTF8Encoding(false, true).GetString(bytes));
                if (value == null || value.Count != 3 || !value.ContainsKey("schemaVersion") || !(value["schemaVersion"] is int) || (int)value["schemaVersion"] != 1 ||
                    !value.ContainsKey("kind") || Convert.ToString(value["kind"], CultureInfo.InvariantCulture) != "belka-portable" || !value.ContainsKey("dataDirectory") || Convert.ToString(value["dataDirectory"], CultureInfo.InvariantCulture) != DataDirectory) throw new Exception();
            } catch { throw new SetupFailure("portable_marker", "程式資料標記不完整，已保留原有資料。請重新取得完整套件。"); }
        }
        internal static void NoReparse(string value) {
            string full = Path.GetFullPath(value), cursor = Path.GetPathRoot(full);
            foreach (string part in full.Substring(cursor.Length).Split(Path.DirectorySeparatorChar)) {
                if (part.Length == 0) continue;
                cursor = Path.Combine(cursor, part);
                uint attr = Native.GetFileAttributes(cursor);
                if (attr == 0xffffffff) {
                    int error = Marshal.GetLastWin32Error();
                    if (error == 2 || error == 3) continue;
                    throw new SetupFailure("path_access", "無法檢查安裝位置的存取權限，請關閉其他程式後重試。");
                }
                if ((attr & 0x400) != 0) throw new SetupFailure("reparse_path", "安裝位置含連結或重新導向資料夾，已保留原有資料並停止安裝。");
            }
        }
        internal static void Emit(Action<ProgressInfo> progress, string phase, string text, long done, long total) {
            if (progress != null) progress(new ProgressInfo(phase, text, done, total));
        }
        internal static string HashStream(Stream input, long length, CancellationToken token, Action<long> progress) {
            byte[] buffer = new byte[131072]; long count = 0;
            using (SHA256 sha = SHA256.Create()) {
                while (true) {
                    token.ThrowIfCancellationRequested(); int read = input.Read(buffer, 0, buffer.Length); if (read == 0) break;
                    count += read; if (count > length) throw new SetupFailure("file_size", "安裝檔案大小不符，請重新下載。");
                    sha.TransformBlock(buffer, 0, read, buffer, 0); if (progress != null) progress(count);
                }
                if (count != length) throw new SetupFailure("file_size", "安裝檔案不完整，請重新下載。");
                sha.TransformFinalBlock(new byte[0], 0, 0); return Hex(sha.Hash);
            }
        }
        internal static string HashFile(string path, long length, CancellationToken token) {
            NoReparse(path); using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)) return HashStream(stream, length, token, null);
        }
        internal static byte[] SmallFile(string file) {
            NoReparse(file); if (new FileInfo(file).Length > MaxManifestBytes) throw new SetupFailure("receipt_size", "原有安裝資料無法安全判讀，已保留原有檔案。");
            return File.ReadAllBytes(file);
        }
        // Reflection field ordering is not a canonical JSON contract on .NET Framework.
        internal static string ManifestIdentity(PackageManifest value) {
            using (var stream = new MemoryStream()) {
                using (var writer = new BinaryWriter(stream, Encoding.UTF8, true)) {
                    writer.Write(value.schemaVersion); writer.Write(value.kind); writer.Write(value.version); writer.Write(value.target);
                    writer.Write(value.rootPrefix); writer.Write(value.executable); writer.Write(value.payloadSha256);
                    writer.Write(value.payloadBytes); writer.Write(value.expandedBytes); writer.Write(value.firstUseDownloadBytes); writer.Write(value.firstUseExpandedBytes); writer.Write(value.firstUsePeakDiskBytes);
                    writer.Write(value.files.Length); foreach (FileRow row in value.files) { writer.Write(row.path); writer.Write(row.bytes); writer.Write(row.sha256); }
                }
                return Hash(stream.ToArray());
            }
        }
        internal static void ValidateManifest(PackageManifest manifest) {
            if (manifest == null || manifest.schemaVersion != 1 || manifest.kind != Kind || manifest.target != "win32-x64" || String.IsNullOrEmpty(manifest.version) || manifest.version.Length > 64 ||
                manifest.rootPrefix != "Belka Avatar Cam-win32-x64/" || manifest.executable != "Belka Avatar Cam.exe" || !HashPattern.IsMatch(manifest.payloadSha256 ?? "") ||
                manifest.payloadBytes < 22 || manifest.payloadBytes > MaxSetupBytes || manifest.expandedBytes < 1 || manifest.expandedBytes > MaxExpandedBytes ||
                manifest.firstUseDownloadBytes != 789711373 || manifest.firstUseExpandedBytes != 1395437567 || manifest.firstUsePeakDiskBytes != 2189343244 ||
                manifest.files == null || manifest.files.Length < 1 || manifest.files.Length > MaxEntries)
                throw new SetupFailure("manifest", "安裝包的版本或固定元件清單不符，請重新下載。");
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase); long total = 0;
            foreach (FileRow row in manifest.files) {
                if (row == null || row.bytes < 0 || row.bytes > MaxExpandedBytes || !HashPattern.IsMatch(row.sha256 ?? "")) throw new SetupFailure("manifest", "安裝包檔案清單不完整。");
                Relative(row.path);
                if (row.path.Equals(DataDirectory, StringComparison.OrdinalIgnoreCase) || row.path.StartsWith(DataDirectory + "/", StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("private_payload", "套件不得包含個人 data 資料夾的內容。");
                if (row.path.Equals(Receipt, StringComparison.OrdinalIgnoreCase) || !names.Add(row.path)) throw new SetupFailure("duplicate_path", "安裝包有重複或保留的檔案名稱。");
                total = checked(total + row.bytes);
            }
            foreach (string name in names) {
                string prefix = name;
                while (prefix.Contains("/")) { prefix = prefix.Substring(0, prefix.LastIndexOf('/')); if (names.Contains(prefix)) throw new SetupFailure("path_collision", "安裝包的檔案與資料夾名稱互相衝突。"); }
            }
            if (total != manifest.expandedBytes || !names.Contains(manifest.executable)) throw new SetupFailure("manifest", "安裝包的展開大小或主程式不符。");
            if ((manifest.version == CurrentVersion || manifest.version == "0.1.0-dev.5") && !manifest.files.Any(row => row.path == PortableMarker)) throw new SetupFailure("portable_marker", "安裝套件缺少必要的資料標記。");
        }
    }
    internal static class Native {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern uint GetFileAttributes(string path);
        [StructLayout(LayoutKind.Sequential)] internal struct FileInformation {
            internal uint attributes; internal System.Runtime.InteropServices.ComTypes.FILETIME created, accessed, written;
            internal uint volume, sizeHigh, sizeLow, links, indexHigh, indexLow;
        }
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle handle, out FileInformation info);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string path, uint access, FileShare share, IntPtr security, FileMode mode, uint flags, IntPtr template);
        internal static bool DirectoryKey(string path, out FileInformation info) {
            // Metadata only. Open the directory itself without following a reparse point.
            const uint backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
            info = new FileInformation();
            using (var handle = CreateFile(path, 0, FileShare.ReadWrite | FileShare.Delete, IntPtr.Zero,
                                            FileMode.Open, backupSemantics | openReparsePoint, IntPtr.Zero)) {
                return !handle.IsInvalid && GetFileInformationByHandle(handle, out info) &&
                    (info.attributes & 0x410) == 0x10 && (info.indexHigh != 0 || info.indexLow != 0);
            }
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern uint GetCompressedFileSize(string path, out uint high);
        [DllImport("kernel32.dll")] internal static extern void SetLastError(uint error);
        [StructLayout(LayoutKind.Sequential)] private struct JobLimits {
            internal long processTime, jobTime; internal uint flags; internal UIntPtr minWorking, maxWorking;
            internal uint activeLimit; internal UIntPtr affinity; internal uint priority, scheduling;
        }
        [StructLayout(LayoutKind.Sequential)] private struct JobIo { internal ulong readOps, writeOps, otherOps, readBytes, writeBytes, otherBytes; }
        [StructLayout(LayoutKind.Sequential)] private struct ExtendedJobLimits {
            internal JobLimits basic; internal JobIo io; internal UIntPtr processMemory, jobMemory, peakProcessMemory, peakJobMemory;
        }
        [StructLayout(LayoutKind.Sequential)] private struct JobAccounting {
            internal long user, kernel, periodUser, periodKernel; internal uint pageFaults, totalProcesses, activeProcesses, terminated;
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr CreateJobObject(IntPtr security, string name);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetInformationJobObject(IntPtr job, int kind, ref ExtendedJobLimits info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool QueryInformationJobObject(IntPtr job, int kind, out JobAccounting info, uint length, IntPtr returned);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool TerminateJobObject(IntPtr job, uint exitCode);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool CloseHandle(IntPtr handle);
        internal sealed class OwnedJob : IDisposable {
            private IntPtr handle;
            internal OwnedJob() {
                handle = CreateJobObject(IntPtr.Zero, null);
                if (handle == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                var limits = new ExtendedJobLimits(); limits.basic.flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                if (!SetInformationJobObject(handle, 9, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedJobLimits)))) {
                    int error = Marshal.GetLastWin32Error(); Dispose(); throw new System.ComponentModel.Win32Exception(error);
                }
            }
            internal void Assign(Process process) { if (!AssignProcessToJobObject(handle, process.Handle)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); }
            internal void Stop() { if (!TerminateJobObject(handle, 1)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); }
            internal bool WaitEmpty(int timeoutMs) {
                var elapsed = Stopwatch.StartNew();
                while (true) {
                    JobAccounting info;
                    if (!QueryInformationJobObject(handle, 1, out info, (uint)Marshal.SizeOf(typeof(JobAccounting)), IntPtr.Zero)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                    if (info.activeProcesses == 0) return true;
                    if (elapsed.ElapsedMilliseconds >= timeoutMs) return false;
                    Thread.Sleep(Math.Min(50, Math.Max(1, timeoutMs - (int)elapsed.ElapsedMilliseconds)));
                }
            }
            public void Dispose() { if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; } }
        }
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern int SHGetKnownFolderPath(ref Guid id, uint flags, IntPtr token, out IntPtr path);
        internal static string Downloads() {
            Guid id = new Guid("374DE290-123F-4565-9164-39C4925E467B"); IntPtr pointer = IntPtr.Zero;
            try { if (SHGetKnownFolderPath(ref id, 0, IntPtr.Zero, out pointer) == 0) { string value = Marshal.PtrToStringUni(pointer); if (!String.IsNullOrWhiteSpace(value)) return Policy.Full(value); } }
            finally { if (pointer != IntPtr.Zero) Marshal.FreeCoTaskMem(pointer); }
            string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (String.IsNullOrWhiteSpace(profile)) throw new SetupFailure("downloads", "無法取得下載資料夾，請選擇目的資料夾。");
            return Path.Combine(profile, "Downloads");
        }
    }
    internal sealed class DiskOptimizationReceipt {
        public string status, algorithm;
        public long logicalBytes, allocatedBytesBefore, allocatedBytesAfter;
        public int attemptedFiles, failedFiles;
        internal string Message() {
            if (status == "not-requested") return "";
            if (status == "unsupported") return " 此環境無法使用壓縮最佳化，已照常完成一般安裝。";
            long saved = Math.Max(0, allocatedBytesBefore - allocatedBytesAfter);
            string result = saved > 0 ? " 主程式檔案的磁碟用量約減少 " + Ui.Bytes(saved) + "（" + Ui.Bytes(allocatedBytesBefore) + " → " + Ui.Bytes(allocatedBytesAfter) + "）。" : " 本次磁碟最佳化未量到額外節省。";
            return result + (failedFiles > 0 ? " 部分檔案未能壓縮，完整檔案已保留。" : "");
        }
    }
    // Only newly extracted transaction-owned payload files are eligible. There is
    // no directory recursion, /S, shell, private data or whole-volume operation.
    internal static class DiskOptimization {
        internal const long MinimumBytes = 65536;
        internal static void IndependentFile(string file) {
            Policy.NoReparse(file);
            using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                Native.FileInformation info;
                if (!Native.GetFileInformationByHandle(stream.SafeFileHandle, out info) || info.links != 1 || (info.attributes & (0x10 | 0x400)) != 0)
                    throw new SetupFailure("optimization_file", "安裝暫存檔案含共用連結或無法安全檢查，原有程式與資料已保留。請重試安裝。");
            }
        }
        internal static long AllocatedBytes(string file) {
            Policy.NoReparse(file); uint high; Native.SetLastError(0); uint low = Native.GetCompressedFileSize(file, out high);
            if (low == UInt32.MaxValue && Marshal.GetLastWin32Error() != 0) throw new IOException("Cannot read payload file allocation");
            return checked(((long)high << 32) + low);
        }
        internal static void StopAndConfirm(Func<int, bool> wait, Action stop) {
            try { stop(); } catch (System.ComponentModel.Win32Exception) { } catch (InvalidOperationException) { }
            bool exited; try { exited = wait(5000); } catch { exited = false; }
            if (!exited) throw new SetupFailure("optimization_process_preserved", "磁碟最佳化程序尚未確認結束，已保留本次暫存與原有程式。請關閉安裝程式後重試，並將錯誤代碼提供維護者；請勿自行刪除暫存資料。");
        }
        internal static bool WaitForCompletion(Func<int, bool> wait, Action stop, CancellationToken token, Func<bool> expired) {
            while (!wait(100)) {
                if (!token.IsCancellationRequested && !expired()) continue;
                StopAndConfirm(wait, stop); token.ThrowIfCancellationRequested(); return false;
            }
            return true;
        }
        private static bool Compress(string command, string file, CancellationToken token) {
            IndependentFile(file);
            var start = new ProcessStartInfo(command, "/C /EXE:XPRESS8K /A /Q \"" + file + "\"") {
                UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Path.GetDirectoryName(file)
            };
            using (var job = new Native.OwnedJob()) using (var process = new Process { StartInfo = start }) {
                process.OutputDataReceived += (sender, args) => { }; process.ErrorDataReceived += (sender, args) => { };
                if (!process.Start()) return false;
                bool assigned = false;
                Func<int, bool> wait = milliseconds => process.WaitForExit(milliseconds) && (!assigned || job.WaitEmpty(milliseconds));
                Action stop = () => { if (assigned) job.Stop(); else if (!process.HasExited) process.Kill(); };
                try {
                    job.Assign(process); assigned = true;
                    process.BeginOutputReadLine(); process.BeginErrorReadLine(); var deadline = Stopwatch.StartNew();
                    if (!WaitForCompletion(wait, stop, token, () => deadline.Elapsed.TotalSeconds >= 120)) return false;
                    process.WaitForExit(); IndependentFile(file); return process.ExitCode == 0;
                } finally {
                    bool exited; try { exited = wait(0); } catch { exited = false; }
                    if (!exited) StopAndConfirm(wait, stop);
                }
            }
        }
        internal static DiskOptimizationReceipt Apply(string stage, PackageManifest manifest, CancellationToken token, Action<ProgressInfo> progress) {
            stage = Policy.Full(stage); Policy.NoReparse(stage); Policy.ValidateManifest(manifest); token.ThrowIfCancellationRequested();
            if (!Regex.IsMatch(Path.GetFileName(stage), "^\\.b-[a-f0-9]{16}$", RegexOptions.CultureInvariant))
                throw new SetupFailure("optimization_scope", "磁碟最佳化只處理本次新安裝的暫存檔案，原有資料未變更。");
            var result = new DiskOptimizationReceipt { status = "unsupported", algorithm = "XPRESS8K", logicalBytes = manifest.expandedBytes };
            string command = Path.Combine(Environment.SystemDirectory, "compact.exe");
            try { if (!String.Equals(new DriveInfo(Path.GetPathRoot(stage)).DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase) || !File.Exists(command)) return result; }
            catch (IOException) { return result; } catch (UnauthorizedAccessException) { return result; }
            Policy.NoReparse(command);
            var paths = new List<KeyValuePair<FileRow, string>>();
            foreach (FileRow row in manifest.files) {
                token.ThrowIfCancellationRequested(); string file = Policy.Under(stage, row.path); IndependentFile(file);
                result.allocatedBytesBefore = checked(result.allocatedBytesBefore + AllocatedBytes(file)); paths.Add(new KeyValuePair<FileRow, string>(row, file));
            }
            long total = manifest.files.Where(row => row.bytes >= MinimumBytes).Sum(row => row.bytes), done = 0;
            result.status = "completed";
            foreach (var item in paths) {
                token.ThrowIfCancellationRequested(); if (item.Key.bytes < MinimumBytes) continue;
                Policy.Emit(progress, "optimize-disk", "正在減少主程式的磁碟占用；照片與個人資料保持原樣", done, total);
                result.attemptedFiles++;
                try { if (!Compress(command, item.Value, token)) result.failedFiles++; }
                catch (System.ComponentModel.Win32Exception) { result.failedFiles++; }
                catch (IOException) { result.failedFiles++; }
                catch (UnauthorizedAccessException) { result.failedFiles++; }
                done = checked(done + item.Key.bytes); Policy.Emit(progress, "optimize-disk", "正在減少主程式的磁碟占用；照片與個人資料保持原樣", done, total);
                if (result.failedFiles > 0) break; // Optional capability failure must not delay every remaining file.
            }
            foreach (var item in paths) { token.ThrowIfCancellationRequested(); IndependentFile(item.Value); result.allocatedBytesAfter = checked(result.allocatedBytesAfter + AllocatedBytes(item.Value)); }
            if (result.failedFiles > 0) result.status = result.failedFiles == result.attemptedFiles ? "unsupported" : "partial";
            return result;
        }
    }
    // Keeps ZipArchive inside the appended ZIP. It cannot seek into the PE or footer.
    internal sealed class SliceStream : Stream {
        private readonly Stream source; private readonly long start, length; private long position;
        internal SliceStream(Stream source, long start, long length) { this.source = source; this.start = start; this.length = length; }
        public override bool CanRead { get { return true; } } public override bool CanSeek { get { return true; } } public override bool CanWrite { get { return false; } }
        public override long Length { get { return length; } } public override long Position { get { return position; } set { Seek(value, SeekOrigin.Begin); } }
        public override int Read(byte[] buffer, int offset, int count) { count = (int)Math.Min(count, length - position); if (count <= 0) return 0; source.Position = start + position; int read = source.Read(buffer, offset, count); position += read; return read; }
        public override long Seek(long offset, SeekOrigin origin) { long next = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? checked(position + offset) : checked(length + offset); if (next < 0 || next > length) throw new IOException("Payload seek outside bounded ZIP"); position = next; return next; }
        public override void Flush() { } public override void SetLength(long value) { throw new NotSupportedException(); } public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }
    internal sealed class Bundle : IDisposable {
        internal readonly string PathName, ManifestSha256; internal readonly PackageManifest Manifest;
        private readonly FileStream file; private readonly long offset, length;
        private Bundle(string path) {
            PathName = Policy.Full(path); Policy.NoReparse(PathName);
            file = new FileStream(PathName, FileMode.Open, FileAccess.Read, FileShare.Read);
            try {
                if (file.Length < 4096 + Policy.FooterBytes || file.Length > Policy.MaxSetupBytes) throw new SetupFailure("footer", "安裝程式大小不符，請重新下載完整檔案。");
                using (var reader = new BinaryReader(file, Encoding.UTF8, true)) {
                    if (reader.ReadUInt16() != 0x5a4d) throw new SetupFailure("footer", "安裝程式缺少 Windows 主程式。");
                    file.Position = file.Length - Policy.FooterBytes;
                    if (!reader.ReadBytes(16).SequenceEqual(Policy.Magic)) throw new SetupFailure("footer", "找不到安裝資料，請重新下載完整安裝程式。");
                    offset = reader.ReadInt64(); length = reader.ReadInt64(); long manifestOffset = reader.ReadInt64(), manifestLength = reader.ReadInt64();
                    string zipSha = Policy.Hex(reader.ReadBytes(32)); ManifestSha256 = Policy.Hex(reader.ReadBytes(32));
                    if (offset < 4096 || offset > 2097152 || length < 22 || length > Policy.MaxSetupBytes || manifestLength < 2 || manifestLength > Policy.MaxManifestBytes ||
                        checked(offset + length) != manifestOffset || checked(manifestOffset + manifestLength) != file.Length - Policy.FooterBytes)
                        throw new SetupFailure("footer", "安裝程式的資料範圍無效，請重新下載。");
                    file.Position = manifestOffset; byte[] raw = reader.ReadBytes((int)manifestLength);
                    if (raw.Length != manifestLength || Policy.Hash(raw) != ManifestSha256) throw new SetupFailure("manifest_hash", "安裝資料清單完整性檢查失敗。");
                    Manifest = Policy.Json.Deserialize<PackageManifest>(new UTF8Encoding(false, true).GetString(raw)); Policy.ValidateManifest(Manifest);
                    if (Manifest.payloadBytes != length || Manifest.payloadSha256 != zipSha) throw new SetupFailure("manifest", "安裝資料與清單不一致。");
                }
            } catch { file.Dispose(); throw; }
        }
        internal static Bundle Open(string file) { return new Bundle(file); }
        // Bound central-directory metadata before ZipArchive can allocate attacker-sized entry lists.
        // The packager uses streaming ZIP64 local headers, but its <200MB central directory is ZIP32.
        private void ValidateHeaders() {
            using (var slice = new SliceStream(file, offset, length)) using (var reader = new BinaryReader(slice, Encoding.UTF8, true)) {
                int tailLength = (int)Math.Min(length, 65557); slice.Position = length - tailLength; byte[] tail = reader.ReadBytes(tailLength); int end = -1;
                for (int index = tail.Length - 22; index >= 0; index--) {
                    if (BitConverter.ToUInt32(tail, index) == 0x06054b50 && index + 22 + BitConverter.ToUInt16(tail, index + 20) == tail.Length) { end = index; break; }
                }
                if (end < 0) throw new SetupFailure("zip_header", "安裝 ZIP 結尾不完整，請重新下載。");
                long endOffset = length - tailLength + end; int count = BitConverter.ToUInt16(tail, end + 10);
                long centralLength = BitConverter.ToUInt32(tail, end + 12), centralOffset = BitConverter.ToUInt32(tail, end + 16);
                if (BitConverter.ToUInt16(tail, end + 4) != 0 || BitConverter.ToUInt16(tail, end + 6) != 0 || BitConverter.ToUInt16(tail, end + 8) != count || count != Manifest.files.Length || count > Policy.MaxEntries)
                    throw new SetupFailure("entry_count", "安裝包的磁碟或檔案數量不符。");
                if (centralLength < 46 || centralLength > 8388608 || centralOffset < 30 || centralOffset + centralLength != endOffset) throw new SetupFailure("zip_header", "安裝 ZIP 目錄範圍不符。");
                slice.Position = centralOffset; var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var spans = new List<long[]>();
                var rows = Manifest.files.ToDictionary(row => row.path, StringComparer.OrdinalIgnoreCase);
                for (int index = 0; index < count; index++) {
                    if (slice.Position + 46 > endOffset || reader.ReadUInt32() != 0x02014b50) throw new SetupFailure("zip_header", "安裝 ZIP 目錄不完整。");
                    reader.ReadUInt16(); reader.ReadUInt16(); ushort flags = reader.ReadUInt16(), method = reader.ReadUInt16();
                    reader.ReadUInt16(); reader.ReadUInt16(); reader.ReadUInt32(); uint compressed = reader.ReadUInt32(), expanded = reader.ReadUInt32();
                    ushort nameLength = reader.ReadUInt16(), extraLength = reader.ReadUInt16(), commentLength = reader.ReadUInt16(), disk = reader.ReadUInt16();
                    reader.ReadUInt16(); reader.ReadUInt32(); long localOffset = reader.ReadUInt32();
                    if ((flags & ~0x080e) != 0 || (method != 0 && method != 8) || disk != 0 || nameLength < 1 || nameLength > 4096 || slice.Position + nameLength + extraLength + commentLength > endOffset)
                        throw new SetupFailure("zip_header", "安裝 ZIP 含不支援的加密、壓縮或路徑資料。");
                    byte[] nameBytes = reader.ReadBytes(nameLength); string name = new UTF8Encoding(false, true).GetString(nameBytes);
                    if (!name.StartsWith(Manifest.rootPrefix, StringComparison.Ordinal)) throw new SetupFailure("unsafe_path", "安裝 ZIP 根路徑不符。");
                    string relative = Policy.Relative(name.Substring(Manifest.rootPrefix.Length)); FileRow row;
                    if (!seen.Add(relative) || !rows.TryGetValue(relative, out row) || row.path != relative || row.bytes != expanded) throw new SetupFailure("entry_mismatch", "安裝 ZIP 清單有重複或不符的項目。");
                    slice.Position += extraLength + commentLength; long next = slice.Position;
                    if (localOffset < 0 || localOffset + 30 > centralOffset) throw new SetupFailure("zip_header", "安裝 ZIP 檔案範圍無效。");
                    slice.Position = localOffset;
                    if (reader.ReadUInt32() != 0x04034b50) throw new SetupFailure("zip_header", "安裝 ZIP 檔案標頭不完整。");
                    reader.ReadUInt16(); ushort localFlags = reader.ReadUInt16(), localMethod = reader.ReadUInt16();
                    slice.Position += 16; ushort localNameLength = reader.ReadUInt16(), localExtraLength = reader.ReadUInt16();
                    if (localFlags != flags || localMethod != method || localNameLength != nameLength || slice.Position + localNameLength + localExtraLength + compressed > centralOffset || !reader.ReadBytes(localNameLength).SequenceEqual(nameBytes))
                        throw new SetupFailure("zip_header", "安裝 ZIP 的檔名或內容範圍不一致。");
                    spans.Add(new[] { localOffset, slice.Position + localExtraLength + compressed }); slice.Position = next;
                }
                if (slice.Position != endOffset) throw new SetupFailure("zip_header", "安裝 ZIP 目錄含額外資料。");
                long previousEnd = 0; foreach (long[] span in spans.OrderBy(value => value[0])) { if (span[0] < previousEnd) throw new SetupFailure("zip_header", "安裝 ZIP 檔案範圍重疊。"); previousEnd = span[1]; }
            }
        }
        internal ZipArchive OpenZip() { ValidateHeaders(); return new ZipArchive(new SliceStream(file, offset, length), ZipArchiveMode.Read, false, Encoding.UTF8); }
        internal Dictionary<string, ZipArchiveEntry> Entries(ZipArchive zip) {
            if (zip.Entries.Count != Manifest.files.Length) throw new SetupFailure("entry_count", "安裝包的檔案數量不符。");
            var rows = Manifest.files.ToDictionary(row => row.path, StringComparer.OrdinalIgnoreCase);
            var entries = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
            foreach (ZipArchiveEntry entry in zip.Entries) {
                if (!entry.FullName.StartsWith(Manifest.rootPrefix, StringComparison.Ordinal)) throw new SetupFailure("unsafe_path", "安裝包含不明根資料夾。");
                string name = Policy.Relative(entry.FullName.Substring(Manifest.rootPrefix.Length));
                int mode = (entry.ExternalAttributes >> 16) & 0xf000;
                if ((mode != 0 && mode != 0x8000) || (entry.ExternalAttributes & 0x410) != 0) throw new SetupFailure("entry_link", "安裝包含連結或特殊檔案，已停止安裝。");
                FileRow row;
                if (!rows.TryGetValue(name, out row) || row.path != name || entries.ContainsKey(name) || row.bytes != entry.Length || entry.CompressedLength < 0 || entry.CompressedLength > length)
                    throw new SetupFailure("entry_mismatch", "安裝包有重複、額外或大小不符的檔案。");
                entries.Add(name, entry);
            }
            FileRow marker = Manifest.files.FirstOrDefault(row => row.path == Policy.PortableMarker);
            if (marker != null) {
                if (marker.bytes > 4096) throw new SetupFailure("portable_marker", "程式資料標記大小不符。");
                using (Stream input = entries[marker.path].Open()) using (var buffer = new MemoryStream()) {
                    byte[] block = new byte[4097]; int read; while ((read = input.Read(block, 0, block.Length)) != 0) { if (buffer.Length + read > 4096) throw new SetupFailure("portable_marker", "程式資料標記過大。"); buffer.Write(block, 0, read); }
                    byte[] bytes = buffer.ToArray(); if (bytes.Length != marker.bytes || Policy.Hash(bytes) != marker.sha256) throw new SetupFailure("portable_marker", "程式資料標記校驗失敗。"); Policy.ValidatePortableMarker(bytes);
                }
            }
            return entries;
        }
        internal void VerifyArchive(CancellationToken token, Action<ProgressInfo> progress, bool verifyContents) {
            using (var input = new SliceStream(file, offset, length)) {
                string hash = Policy.HashStream(input, length, token, done => Policy.Emit(progress, "payload", "正在檢查安裝程式完整性", done, length));
                if (hash != Manifest.payloadSha256) throw new SetupFailure("payload_hash", "安裝程式完整性檢查失敗，請重新下載。");
            }
            using (ZipArchive zip = OpenZip()) {
                Dictionary<string, ZipArchiveEntry> entries = Entries(zip);
                if (verifyContents) {
                    long done = 0;
                    foreach (FileRow row in Manifest.files) {
                        using (Stream input = entries[row.path].Open()) if (Policy.HashStream(input, row.bytes, token, null) != row.sha256) throw new SetupFailure("entry_hash", "安裝包內檔案完整性檢查失敗。");
                        done += row.bytes; Policy.Emit(progress, "verify", "正在核對主程式檔案", done, Manifest.expandedBytes);
                    }
                }
            }
        }
        public void Dispose() { file.Dispose(); }
    }
    internal static class Installation {
        private static bool SameDirectory(string path, Native.FileInformation prior) {
            Native.FileInformation current;
            return Native.DirectoryKey(path, out current) && current.volume == prior.volume &&
                current.indexHigh == prior.indexHigh && current.indexLow == prior.indexLow;
        }
        // A short-lived open file under data can block both activation and its
        // rollback. Only retry the same rename. Never merge, replace or walk data.
        private static void MoveDirectory(string source, string destination, CancellationToken token) {
            Policy.NoReparse(source); Policy.NoReparse(destination);
            string parent = Path.GetDirectoryName(destination);
            Native.FileInformation from, into;
            bool known = Native.DirectoryKey(source, out from);
            known &= Native.DirectoryKey(parent, out into);
            for (int attempt = 0; ; ++attempt) {
                try { Directory.Move(source, destination); return; }
                catch (Exception error) {
                    if (!(error is IOException || error is UnauthorizedAccessException)) throw;
                    int code = error.HResult & 0xffff;
                    if (!known || attempt >= 10 || (code != 5 && code != 32 && code != 33)) throw;
                    // At most 1,575 ms of backoff. Rollback always uses a non-cancellable token.
                    if (token.WaitHandle.WaitOne(25 << Math.Min(attempt, 3))) token.ThrowIfCancellationRequested();
                    Policy.NoReparse(source); Policy.NoReparse(destination);
                    if (!SameDirectory(source, from) || !SameDirectory(parent, into) ||
                        Native.GetFileAttributes(destination) != 0xffffffff || Marshal.GetLastWin32Error() != 2) throw;
                }
            }
        }
        internal static bool PortableMarkerValid(string root, PackageManifest manifest) {
            FileRow marker = manifest.files.FirstOrDefault(row => row.path == Policy.PortableMarker); if (marker == null) return false;
            string file = Policy.Under(root, Policy.PortableMarker); byte[] bytes = Policy.SmallFile(file);
            if (bytes.Length != marker.bytes || Policy.Hash(bytes) != marker.sha256) throw new SetupFailure("portable_marker", "原程式資料標記已變更，已保留全部檔案。");
            Policy.ValidatePortableMarker(bytes); return true;
        }
        internal static bool HasPrivateData(string root) {
            string data = Policy.Under(root, Policy.DataDirectory); Policy.NoReparse(data);
            if (File.Exists(data)) throw new SetupFailure("private_data", "data 必須是資料夾；原有檔案已保留，請先檢查目的位置。");
            return Directory.Exists(data);
        }
        internal static HashSet<string> AllowedDirectories(PackageManifest manifest) {
            var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (FileRow row in manifest.files) { string name = row.path; while (name.Contains("/")) { name = name.Substring(0, name.LastIndexOf('/')); dirs.Add(name); } }
            return dirs;
        }
        // Only an engine-created, bounded root log is a supported runtime side effect.
        // It is preserved in the old backup, never treated as disposable payload.
        private static bool IsRuntimeLog(string file, string relative) {
            if (!relative.Equals("debug.log", StringComparison.OrdinalIgnoreCase)) return false;
            Policy.NoReparse(file); var info = new FileInfo(file);
            if (!info.Exists || info.Length > 4 * 1024 * 1024) return false;
            byte[] bytes;
            using (var input = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                if (input.Length > 4 * 1024 * 1024) return false;
                bytes = new byte[(int)input.Length]; int done = 0;
                while (done < bytes.Length) { int count = input.Read(bytes, done, bytes.Length - done); if (count == 0) return false; done += count; }
                if (input.ReadByte() != -1) return false;
            }
            if (bytes.Length == 0) return true;
            string text; try { text = new UTF8Encoding(false, true).GetString(bytes); } catch (DecoderFallbackException) { return false; }
            if (text.Any(c => c < 32 && c != '\r' && c != '\n' && c != '\t')) return false;
            return Regex.IsMatch(text, @"^\[(?:[0-9]+:){0,2}[0-9]{4}/[0-9]{6}\.[0-9]+:(?:INFO|WARNING|ERROR|FATAL|VERBOSE[0-9]*):", RegexOptions.CultureInvariant);
        }
        private static SetupFailure UnexpectedPath(string relative, bool directory) {
            string name = new string(relative.Select(c => Char.IsControl(c) ? '?' : c).Take(220).ToArray());
            return new SetupFailure("unknown_file", "安裝資料夾含有未列入原版收據的" + (directory ? "資料夾：" : "檔案：") + name + "。全部資料已保留。請先備份並移開列出的項目，再重試；不確定用途時請勿刪除，可按「瀏覽」選擇新的空資料夾安裝，原 data 仍留在原位置。");
        }
        // Complete inventory first. No recursive deletion is permitted around unknown files.
        internal static void Inventory(string root, PackageManifest manifest, bool complete, bool hashes, CancellationToken token, bool allowPrivateData = false, bool allowRuntimeLogs = false) {
            Policy.NoReparse(root); var known = manifest.files.ToDictionary(row => row.path, StringComparer.OrdinalIgnoreCase); var dirs = AllowedDirectories(manifest);
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var pending = new Stack<string>(); pending.Push(root);
            while (pending.Count != 0) {
                token.ThrowIfCancellationRequested(); string directory = pending.Pop(); Policy.NoReparse(directory);
                foreach (string file in Directory.GetFileSystemEntries(directory)) {
                    Policy.NoReparse(file); string relative = file.Substring(root.Length + 1).Replace(Path.DirectorySeparatorChar, '/');
                    if (relative.Equals(Policy.DataDirectory, StringComparison.OrdinalIgnoreCase) && Directory.Exists(file)) {
                        if (!allowPrivateData) throw new SetupFailure("unknown_file", "只有具有效收據與程式資料標記的 data 資料夾可以保留升級，原資料已完整保留。");
                        continue; // Opaque private subtree: never enumerate, hash, copy, or remove its contents.
                    }
                    if (Directory.Exists(file)) { if (!dirs.Contains(relative)) throw UnexpectedPath(relative, true); pending.Push(file); }
                    else {
                        if (relative.Equals(Policy.Receipt, StringComparison.OrdinalIgnoreCase)) continue;
                        if (allowRuntimeLogs && IsRuntimeLog(file, relative)) continue;
                        FileRow row;
                        if (!known.TryGetValue(relative, out row) || !seen.Add(relative)) throw UnexpectedPath(relative, false);
                        if (complete && new FileInfo(file).Length != row.bytes) throw new SetupFailure("changed_file", "原有程式檔案已變更，已保留資料。請先關閉程式並檢查安裝資料夾。");
                        if (hashes && Policy.HashFile(file, row.bytes, token) != row.sha256) throw new SetupFailure("changed_file", "原有程式檔案已變更，已保留資料。請先檢查安裝資料夾。");
                    }
                }
            }
            if (complete && seen.Count != known.Count) throw new SetupFailure("missing_file", "原有安裝缺少檔案，已保留資料。請先檢查安裝資料夾。");
        }
        internal static PackageManifest Existing(string root, CancellationToken token) {
            Policy.NoReparse(root); string receiptPath = Policy.Under(root, Policy.Receipt);
            if (!File.Exists(receiptPath)) throw new SetupFailure("unowned_folder", "安裝位置已有其他檔案，程式不會覆蓋或刪除。請先移開該資料夾再安裝。");
            InstallReceipt receipt = Policy.Json.Deserialize<InstallReceipt>(Encoding.UTF8.GetString(Policy.SmallFile(receiptPath)));
            if (receipt == null || receipt.schemaVersion != 1 || receipt.kind != "belka-app-install-v1" || !Policy.HashPattern.IsMatch(receipt.manifestSha256 ?? "")) throw new SetupFailure("unowned_folder", "原有安裝收據無效，已保留全部檔案。");
            Policy.ValidateManifest(receipt.package);
            if (Policy.ManifestIdentity(receipt.package) != receipt.manifestSha256) throw new SetupFailure("receipt_hash", "原有安裝收據已變更，已保留全部檔案。");
            bool portable = receipt.package.files.Any(row => row.path == Policy.PortableMarker) && PortableMarkerValid(root, receipt.package);
            Inventory(root, receipt.package, true, true, token, portable, true); return receipt.package;
        }
        internal static void RemoveKnown(string root, PackageManifest manifest, bool preserveRuntimeLogs = false) {
            if (!Directory.Exists(root)) return;
            if (HasPrivateData(root)) throw new SetupFailure("private_data_preserved", "私人 data 資料夾仍在此位置，程式不會清理這整個資料夾：" + root);
            Inventory(root, manifest, false, false, CancellationToken.None, false, preserveRuntimeLogs);
            // Delete only receipt-owned payload names. A log or concurrently added
            // unknown file is never included in a blanket filesystem deletion.
            foreach (string name in manifest.files.Select(row => row.path).Concat(new[] { Policy.Receipt })) {
                string file = Policy.Under(root, name); Policy.NoReparse(file); if (File.Exists(file)) File.Delete(file);
            }
            foreach (string relative in AllowedDirectories(manifest).OrderByDescending(value => value.Length)) {
                string dir = Policy.Under(root, relative); Policy.NoReparse(dir);
                if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length == 0) Directory.Delete(dir, false);
            }
            Policy.NoReparse(root); if (Directory.GetFileSystemEntries(root).Length == 0) Directory.Delete(root, false);
        }
        internal static void CheckRunning(string root) {
            foreach (Process process in Process.GetProcessesByName("Belka Avatar Cam")) {
                using (process) {
                    try { string file = Policy.Full(process.MainModule.FileName); if (file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new SetupFailure("app_running", "請先關閉 Belka Avatar Cam，再按「安裝」。"); }
                    catch (SetupFailure) { throw; } catch { throw new SetupFailure("app_running", "偵測到 Belka Avatar Cam 正在執行，請先關閉再繼續。"); }
                }
            }
        }
        internal static string Install(Bundle bundle, string target, CancellationToken token, Action<ProgressInfo> progress, bool shortcuts, Action<string> testHook) {
            return Install(bundle, target, token, progress, shortcuts, false, testHook);
        }
        internal static string Install(Bundle bundle, string target, CancellationToken token, Action<ProgressInfo> progress, bool shortcuts, bool optimizeDisk, Action<string> testHook) {
            string mutexName = "Local\\BelkaAvatarCam-Setup-" + Policy.Hash(Encoding.UTF8.GetBytes(Policy.Full(target).ToLowerInvariant())).Substring(0, 24);
            using (var mutex = new Mutex(false, mutexName)) {
                bool owned = false;
                try { try { owned = mutex.WaitOne(0); } catch (AbandonedMutexException) { owned = true; }
                    if (!owned) throw new SetupFailure("setup_busy", "另一個安裝程式正在處理，請等它完成後再重試。");
                    return InstallLocked(bundle, target, token, progress, shortcuts, optimizeDisk, testHook);
                } finally { if (owned) mutex.ReleaseMutex(); }
            }
        }
        private static string InstallLocked(Bundle bundle, string target, CancellationToken token, Action<ProgressInfo> progress, bool shortcuts, bool optimizeDisk, Action<string> testHook) {
            target = Policy.Full(target); string parent = Path.GetDirectoryName(target); Policy.NoReparse(target);
            string id = Guid.NewGuid().ToString("N").Substring(0, Policy.TransactionTokenCharacters);
            string stage = Policy.TransactionPath(parent, Policy.StagePrefix, id), backup = Policy.TransactionPath(parent, Policy.BackupPrefix, id);
            // Check every final, staging and backup filename before writing any payload bytes.
            Policy.PreflightInstallPaths(bundle.Manifest, target, stage, backup);
            if (File.Exists(target)) throw new SetupFailure("unowned_folder", "安裝位置已有同名檔案，已保留原有資料。");
            CheckRunning(target);
            bool emptyDestination = Directory.Exists(target) && Directory.GetFileSystemEntries(target).Length == 0;
            PackageManifest previous = Directory.Exists(target) && !emptyDestination ? Existing(target, token) : null;
            bool oldData = previous != null && HasPrivateData(target);
            if (oldData && !bundle.Manifest.files.Any(row => row.path == Policy.PortableMarker)) throw new SetupFailure("portable_marker", "新套件沒有程式資料標記，已保留原有程式與 data。");
            bundle.VerifyArchive(token, progress, false); token.ThrowIfCancellationRequested();
            Policy.NoReparse(parent); Directory.CreateDirectory(parent); Policy.NoReparse(parent);
            DriveInfo drive = new DriveInfo(Path.GetPathRoot(parent));
            if (drive.AvailableFreeSpace < bundle.Manifest.expandedBytes + 4194304) throw new SetupFailure("disk_space", "磁碟空間不足，請先清出至少 " + Ui.Bytes(bundle.Manifest.expandedBytes + 4194304) + " 再安裝。");
            bool oldMoved = false, newMoved = false, dataMoved = false, emptyRemoved = false, preserveStage = false; ShortcutTransaction links = null;
            try {
                Policy.NoReparse(stage); Directory.CreateDirectory(stage);
                using (ZipArchive zip = bundle.OpenZip()) {
                    var entries = bundle.Entries(zip); long completed = 0; byte[] buffer = new byte[131072];
                    foreach (FileRow row in bundle.Manifest.files) {
                        token.ThrowIfCancellationRequested(); string destination = Policy.Under(stage, row.path); Policy.NoReparse(destination); Directory.CreateDirectory(Path.GetDirectoryName(destination)); Policy.NoReparse(destination);
                        long written = 0;
                        using (Stream input = entries[row.path].Open()) using (FileStream output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None)) using (SHA256 sha = SHA256.Create()) {
                            while (true) { token.ThrowIfCancellationRequested(); int read = input.Read(buffer, 0, buffer.Length); if (read == 0) break; written += read; if (written > row.bytes) throw new SetupFailure("entry_size", "安裝包的檔案大小不符。"); output.Write(buffer, 0, read); sha.TransformBlock(buffer, 0, read, buffer, 0); Policy.Emit(progress, "extract", "正在安裝程式檔案", completed + written, bundle.Manifest.expandedBytes); }
                            sha.TransformFinalBlock(new byte[0], 0, 0); output.Flush(true);
                            if (written != row.bytes || Policy.Hex(sha.Hash) != row.sha256) throw new SetupFailure("entry_hash", "主程式檔案完整性檢查失敗，請重新下載。");
                        }
                        completed += row.bytes;
                    }
                }
                Policy.Emit(progress, "verify-installed", "正在核對已安裝的主程式檔案", 0, 0);
                Inventory(stage, bundle.Manifest, true, true, token);
                if (testHook != null) testHook("before-optimize");
                DiskOptimizationReceipt optimized = optimizeDisk ? DiskOptimization.Apply(stage, bundle.Manifest, token, progress) : new DiskOptimizationReceipt { status = "not-requested" };
                // Compression is optional; byte-for-byte payload integrity is mandatory.
                if (optimizeDisk) { Policy.Emit(progress, "verify-installed", "正在確認最佳化後的完整檔案", 0, 0); Inventory(stage, bundle.Manifest, true, true, token); }
                string optimizationNote = optimized.Message();
                var installed = new InstallReceipt { schemaVersion = 1, kind = "belka-app-install-v1", manifestSha256 = Policy.ManifestIdentity(bundle.Manifest), package = bundle.Manifest, diskOptimization = optimized };
                byte[] receipt = Encoding.UTF8.GetBytes(Policy.Json.Serialize(installed));
                if (receipt.Length > Policy.MaxManifestBytes) throw new SetupFailure("receipt_size", "安裝收據過大，已停止安裝。");
                using (FileStream output = new FileStream(Policy.Under(stage, Policy.Receipt), FileMode.CreateNew, FileAccess.Write, FileShare.None)) { output.Write(receipt, 0, receipt.Length); output.Flush(true); }
                token.ThrowIfCancellationRequested(); CheckRunning(target); if (shortcuts) links = ShortcutTransaction.Prepare(target, bundle.Manifest.executable);
                Policy.Emit(progress, "activate", "正在完成程式檔案切換，原有個人資料會保留", 0, 0); token.ThrowIfCancellationRequested();
                Policy.NoReparse(target); Policy.NoReparse(stage);
                if (previous != null) { Existing(target, token); if (HasPrivateData(target) != oldData) throw new SetupFailure("private_data", "個人資料夾狀態已變更，原資料保持原樣。請關閉程式後重試。"); MoveDirectory(target, backup, token); oldMoved = true; }
                else if (emptyDestination) {
                    Policy.NoReparse(target);
                    if (!Directory.Exists(target) || Directory.GetFileSystemEntries(target).Length != 0) throw new SetupFailure("unknown_file", "目的資料夾已新增檔案，程式已完整保留。請選擇專用的空資料夾後重試。");
                    Directory.Delete(target, false); emptyRemoved = true;
                    if (testHook != null) testHook("after-empty-removed");
                }
                if (testHook != null) testHook("after-old-moved");
                if (oldData) {
                    string oldPath = Policy.Under(backup, Policy.DataDirectory), newPath = Policy.Under(stage, Policy.DataDirectory);
                    Policy.NoReparse(oldPath); Policy.NoReparse(newPath);
                    if (!Directory.Exists(oldPath) || Directory.Exists(newPath) || File.Exists(newPath)) throw new SetupFailure("private_data", "私人資料移交條件已變更，原資料已保留。");
                    MoveDirectory(oldPath, newPath, token); dataMoved = true;
                    if (testHook != null) testHook("after-data-moved");
                    token.ThrowIfCancellationRequested();
                }
                MoveDirectory(stage, target, token); newMoved = true;
                if (testHook != null) testHook("after-new-moved");
                if (links != null) links.Commit();
                // Past this point cancellation no longer rolls back a complete installation.
                if (oldMoved) { Policy.Emit(progress, "cleanup", "主程式已啟用，正在清理已核對的舊版備份", 0, 0); try { Inventory(backup, previous, true, true, CancellationToken.None, false, true); RemoveKnown(backup, previous, true); if (Directory.Exists(backup)) return "安裝完成。原有運作紀錄已保留在 " + backup + "；舊版程式檔案已清理，人物與 data 已沿用。" + optimizationNote; } catch { return "程式已安裝；舊版備份含變更或無法移除，已保留在 " + backup + optimizationNote; } }
                return "安裝完成。開啟目的資料夾中的 Belka Avatar Cam.exe，即可選擇照片。" + optimizationNote;
            } catch (Exception failure) {
                preserveStage = failure is SetupFailure && ((SetupFailure)failure).Code == "optimization_process_preserved";
                if (links != null) { try { links.Rollback(); } catch { /* Preserve both shortcut copies if Windows blocks rollback. */ } }
                if (dataMoved) {
                    string holder = newMoved ? target : stage;
                    try {
                        string data = Policy.Under(holder, Policy.DataDirectory), original = Policy.Under(backup, Policy.DataDirectory);
                        Policy.NoReparse(data); Policy.NoReparse(original);
                        if (!Directory.Exists(data) || Directory.Exists(original) || File.Exists(original)) throw new IOException("Private data rollback is blocked");
                        MoveDirectory(data, original, CancellationToken.None); dataMoved = false;
                    } catch { preserveStage = true; throw new SetupFailure("private_data_preserved", "私人資料已保留，未刪除。請勿移除這兩個資料夾，並將位置提供給維護者：" + holder + "；" + backup); }
                }
                if (newMoved) { try { RemoveKnown(target, bundle.Manifest); newMoved = false; } catch { /* Preserve changed/unknown files; do not overwrite them with a rollback. */ } }
                if (oldMoved && !Directory.Exists(target) && !File.Exists(target) && Directory.Exists(backup)) {
                    try { MoveDirectory(backup, target, CancellationToken.None); oldMoved = false; }
                    catch (IOException) { /* Report the retained backup below. */ }
                    catch (UnauthorizedAccessException) { /* Preserve the exact backup. */ }
                }
                if (oldMoved) throw new SetupFailure("rollback_preserved", "原有程式與個人資料已保留在備份資料夾，請勿刪除，並將位置提供給維護者：" + backup);
                if (emptyRemoved && !Directory.Exists(target) && !File.Exists(target)) { Policy.NoReparse(target); Directory.CreateDirectory(target); }
                throw;
            } finally {
                if (links != null) links.Dispose();
                if (!preserveStage && Directory.Exists(stage)) { try { RemoveKnown(stage, bundle.Manifest); } catch { /* Unknown files are deliberately preserved. */ } }
            }
        }
    }
    internal sealed class ShortcutTransaction : IDisposable {
        private sealed class Link { internal string Destination, Temporary, Backup, Target; internal bool Published, HadOld; }
        private readonly List<Link> links = new List<Link>(); private bool committed;
        private static object Shell() { Type type = Type.GetTypeFromProgID("WScript.Shell", true); return Activator.CreateInstance(type); }
        private static object Call(object value, string name, params object[] args) { return value.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, value, args, CultureInfo.InvariantCulture); }
        private static object Get(object value, string name) { return value.GetType().InvokeMember(name, BindingFlags.GetProperty, null, value, null, CultureInfo.InvariantCulture); }
        private static void Set(object value, string name, string text) { value.GetType().InvokeMember(name, BindingFlags.SetProperty, null, value, new object[] { text }, CultureInfo.InvariantCulture); }
        private static void Release(object value) { if (value != null && Marshal.IsComObject(value)) Marshal.FinalReleaseComObject(value); }
        private static bool Owned(string file, string target) { object shell = null, link = null; try { shell = Shell(); link = Call(shell, "CreateShortcut", file); return Policy.Full(Convert.ToString(Get(link, "TargetPath"), CultureInfo.InvariantCulture)).Equals(target, StringComparison.OrdinalIgnoreCase); } finally { Release(link); Release(shell); } }
        internal static ShortcutTransaction Prepare(string root, string executable) {
            var result = new ShortcutTransaction(); string target = Policy.Under(root, executable);
            try {
                foreach (Environment.SpecialFolder folder in new[] { Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory }) {
                    string directory = Environment.GetFolderPath(folder); if (String.IsNullOrEmpty(directory)) throw new SetupFailure("shortcut", "找不到桌面或開始功能表資料夾，請檢查 Windows 使用者設定。");
                    Policy.NoReparse(directory); Directory.CreateDirectory(directory); string id = Guid.NewGuid().ToString("N");
                    var link = new Link { Destination = Path.Combine(directory, "Belka Avatar Cam.lnk"), Temporary = Path.Combine(directory, ".Belka-" + id + ".lnk"), Backup = Path.Combine(directory, ".Belka-previous-" + id + ".lnk"), Target = target };
                    result.links.Add(link); Policy.NoReparse(link.Destination); Policy.NoReparse(link.Temporary);
                    if (Directory.Exists(link.Destination) || (File.Exists(link.Destination) && !Owned(link.Destination, target))) throw new SetupFailure("shortcut_conflict", "桌面或開始功能表已有同名的其他捷徑，已保留原檔案。請先重新命名後再安裝。");
                    object shell = null, shortcut = null;
                    try { shell = Shell(); shortcut = Call(shell, "CreateShortcut", link.Temporary); Set(shortcut, "TargetPath", target); Set(shortcut, "WorkingDirectory", root); Set(shortcut, "Description", "Belka Avatar Cam"); Set(shortcut, "IconLocation", target + ",0"); Call(shortcut, "Save"); }
                    finally { Release(shortcut); Release(shell); }
                    Policy.NoReparse(link.Temporary); if (!Owned(link.Temporary, target)) throw new SetupFailure("shortcut", "捷徑建立失敗，請檢查桌面資料夾是否可寫入。");
                }
                return result;
            } catch { result.Dispose(); throw; }
        }
        internal void Commit() {
            foreach (Link link in links) {
                Policy.NoReparse(link.Destination); Policy.NoReparse(link.Temporary);
                if (File.Exists(link.Destination)) { if (!Owned(link.Destination, link.Target)) throw new SetupFailure("shortcut_conflict", "同名捷徑已變更，原檔案已保留。"); File.Move(link.Destination, link.Backup); link.HadOld = true; }
                File.Move(link.Temporary, link.Destination); link.Published = true;
            }
            committed = true;
        }
        internal void Rollback() {
            committed = false;
            foreach (Link link in links.AsEnumerable().Reverse()) {
                Policy.NoReparse(link.Destination); Policy.NoReparse(link.Backup);
                if (link.Published && File.Exists(link.Destination) && Owned(link.Destination, link.Target)) File.Delete(link.Destination);
                if (link.HadOld && !File.Exists(link.Destination) && File.Exists(link.Backup)) { File.Move(link.Backup, link.Destination); link.HadOld = false; }
            }
        }
        public void Dispose() {
            foreach (Link link in links) {
                foreach (string file in committed ? new[] { link.Temporary, link.Backup } : new[] { link.Temporary }) { try { Policy.NoReparse(file); if (File.Exists(file) && Owned(file, link.Target)) File.Delete(file); } catch { } }
            }
        }
    }
    // Keep real disabled semantics; the default Windows theme does not supply readable
    // disabled text on our dark surface. Keyboard, AutoCheck and accessibility remain native.
    internal sealed class DarkCheckBox : CheckBox {
        internal static readonly Color DisabledTextColor = Color.FromArgb(174, 178, 181);
        internal Color CurrentTextColor { get { return Enabled ? ForeColor : DisabledTextColor; } }
        private int GlyphSize { get { return Math.Max(14, (int)Math.Round(Font.Height * .8)); } }
        internal Rectangle TextBounds {
            get { int glyph = GlyphSize, gap = 7; return RightToLeft == RightToLeft.Yes ? new Rectangle(Padding.Left, Padding.Top, Math.Max(1, ClientSize.Width - glyph - gap - Padding.Horizontal), ClientSize.Height - Padding.Vertical) : new Rectangle(Padding.Left + glyph + gap, Padding.Top, Math.Max(1, ClientSize.Width - glyph - gap - Padding.Horizontal), ClientSize.Height - Padding.Vertical); }
        }
        internal DarkCheckBox() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            UseVisualStyleBackColor = false; BackColor = Color.FromArgb(13, 13, 13); ForeColor = Color.FromArgb(244, 244, 246); AccessibleRole = AccessibleRole.CheckButton;
        }
        public override Size GetPreferredSize(Size proposedSize) {
            Size original = base.GetPreferredSize(proposedSize), text = TextRenderer.MeasureText(Text ?? "", Font, Size.Empty, TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
            return new Size(Math.Max(original.Width, text.Width + GlyphSize + 7 + Padding.Horizontal), Math.Max(original.Height, Math.Max(GlyphSize, text.Height) + Padding.Vertical + 2));
        }
        protected override void OnEnabledChanged(EventArgs e) { base.OnEnabledChanged(e); Invalidate(); }
        protected override void OnCheckStateChanged(EventArgs e) { base.OnCheckStateChanged(e); Invalidate(); }
        protected override void OnPaint(PaintEventArgs e) {
            e.Graphics.Clear(BackColor); int size = GlyphSize, left = RightToLeft == RightToLeft.Yes ? ClientSize.Width - Padding.Right - size : Padding.Left;
            var glyph = new Rectangle(left, Math.Max(Padding.Top, (ClientSize.Height - size) / 2), size - 1, size - 1);
            using (var fill = new SolidBrush(Color.FromArgb(24, 27, 28))) e.Graphics.FillRectangle(fill, glyph);
            using (var pen = new Pen(Enabled ? Color.FromArgb(185, 191, 194) : Color.FromArgb(126, 132, 136))) e.Graphics.DrawRectangle(pen, glyph);
            if (CheckState != CheckState.Unchecked) using (var pen = new Pen(CurrentTextColor, Math.Max(2, Font.Height / 9f))) {
                if (CheckState == CheckState.Indeterminate) e.Graphics.DrawLine(pen, glyph.Left + size * .2f, glyph.Top + size * .5f, glyph.Left + size * .75f, glyph.Top + size * .5f);
                else e.Graphics.DrawLines(pen, new[] { new PointF(glyph.Left + size * .18f, glyph.Top + size * .48f), new PointF(glyph.Left + size * .42f, glyph.Top + size * .72f), new PointF(glyph.Left + size * .8f, glyph.Top + size * .22f) });
            }
            TextFormatFlags flags = TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding;
            if (!UseMnemonic) flags |= TextFormatFlags.NoPrefix; else if (!ShowKeyboardCues) flags |= TextFormatFlags.HidePrefix;
            if (RightToLeft == RightToLeft.Yes) flags |= TextFormatFlags.Right | TextFormatFlags.RightToLeft;
            TextRenderer.DrawText(e.Graphics, Text, Font, TextBounds, CurrentTextColor, flags);
            if (Enabled && Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(e.Graphics, TextBounds, CurrentTextColor, BackColor);
        }
    }
    internal sealed class DarkButton : Button {
        private bool hovered, pressed, defaultButton;
        internal Color CurrentTextColor { get { return Enabled ? ForeColor : DarkCheckBox.DisabledTextColor; } }
        internal DarkButton() {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0; UseVisualStyleBackColor = false; BackColor = Color.FromArgb(23, 25, 25); ForeColor = Color.FromArgb(244, 244, 246); AccessibleRole = AccessibleRole.PushButton;
        }
        public override void NotifyDefault(bool value) { base.NotifyDefault(value); defaultButton = value; Invalidate(); }
        protected override void OnEnabledChanged(EventArgs e) { base.OnEnabledChanged(e); hovered = pressed = false; Invalidate(); }
        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovered = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = pressed = false; Invalidate(); }
        protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); if (Enabled && e.Button == MouseButtons.Left) pressed = true; Invalidate(); }
        protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); pressed = false; Invalidate(); }
        protected override void OnKeyDown(KeyEventArgs e) { if (Enabled && e.KeyCode == Keys.Space) pressed = true; base.OnKeyDown(e); Invalidate(); }
        protected override void OnKeyUp(KeyEventArgs e) { base.OnKeyUp(e); pressed = false; Invalidate(); }
        protected override void OnPaint(PaintEventArgs e) {
            bool primary = BackColor.GetBrightness() > .7f;
            Color background = !Enabled ? Color.FromArgb(31, 33, 34) : pressed ? (primary ? Color.FromArgb(218, 218, 220) : Color.FromArgb(42, 46, 46)) : hovered ? (primary ? Color.FromArgb(238, 238, 240) : Color.FromArgb(38, 42, 42)) : BackColor;
            e.Graphics.Clear(background); using (var pen = new Pen(Enabled ? (primary ? BackColor : Color.FromArgb(83, 87, 88)) : Color.FromArgb(71, 76, 79))) e.Graphics.DrawRectangle(pen, 0, 0, Math.Max(0, ClientSize.Width - 1), Math.Max(0, ClientSize.Height - 1));
            if (Enabled && defaultButton) using (var pen = new Pen(primary ? Color.FromArgb(83, 87, 88) : Color.FromArgb(174, 178, 181))) e.Graphics.DrawRectangle(pen, 2, 2, Math.Max(0, ClientSize.Width - 5), Math.Max(0, ClientSize.Height - 5));
            var text = new Rectangle(5, 3, Math.Max(1, ClientSize.Width - 10), Math.Max(1, ClientSize.Height - 6));
            TextFormatFlags flags = TextFormatFlags.SingleLine | TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding;
            if (!UseMnemonic) flags |= TextFormatFlags.NoPrefix; else if (!ShowKeyboardCues) flags |= TextFormatFlags.HidePrefix;
            if (RightToLeft == RightToLeft.Yes) flags |= TextFormatFlags.RightToLeft;
            TextRenderer.DrawText(e.Graphics, Text, Font, text, CurrentTextColor, flags);
            if (Enabled && Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(e.Graphics, Rectangle.Inflate(ClientRectangle, -4, -4), CurrentTextColor, background);
        }
    }
    internal sealed class Ui : Form {
        private readonly Bundle bundle; private string target;
        private readonly Button install = new DarkButton(), cancel = new DarkButton(), browse = new DarkButton(); private readonly Label status = new Label();
        private readonly ProgressBar meter = new ProgressBar(); private readonly CheckBox launch = new DarkCheckBox(), createShortcuts = new DarkCheckBox(), optimizeDisk = new DarkCheckBox(); private readonly TextBox details = new TextBox(), destination = new TextBox();
        private readonly System.Windows.Forms.Timer watchdog = new System.Windows.Forms.Timer();
        private CancellationTokenSource cancellation; private bool busy, installed, committing; private DateTime lastProgress, lastUiProgress; private string currentPhaseMessage;
        internal static string Bytes(long value) { return value < 1000000 ? value.ToString(CultureInfo.InvariantCulture) + " B" : value < 1000000000 ? (value / 1000000.0).ToString("0.0", CultureInfo.InvariantCulture) + " MB" : (value / 1000000000.0).ToString("0.00", CultureInfo.InvariantCulture) + " GB"; }
        internal Ui(Bundle bundle) {
            this.bundle = bundle;
            string downloads; try { downloads = Native.Downloads(); } catch { downloads = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory); }
            destination.Text = String.IsNullOrWhiteSpace(downloads) ? "" : Path.Combine(downloads, "BelkaAvatarCam");
            Text = "安裝 Belka Avatar Cam · 安裝介面 3"; ClientSize = new Size(680, 720); MinimumSize = new Size(640, 600); StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft JhengHei UI", 10); BackColor = Color.FromArgb(13, 13, 13); ForeColor = Color.FromArgb(244, 244, 246); AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi;
            var outer = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(24), ColumnCount = 1, RowCount = 5 };
            outer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); outer.RowStyles.Add(new RowStyle(SizeType.Percent, 100)); outer.RowStyles.Add(new RowStyle(SizeType.AutoSize)); outer.RowStyles.Add(new RowStyle(SizeType.AutoSize)); outer.RowStyles.Add(new RowStyle(SizeType.AutoSize)); outer.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var body = new Panel { Dock = DockStyle.Fill, AutoScroll = true, Margin = new Padding(0) };
            var layout = new TableLayoutPanel { Dock = DockStyle.Top, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, ColumnCount = 1, RowCount = 8, Margin = new Padding(0) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            for (int row = 0; row < 8; row++) layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var title = new Label { Text = "安裝到你選的資料夾", AutoSize = true, Font = new Font(Font.FontFamily, 17, FontStyle.Bold), Margin = new Padding(0, 0, 0, 16) };
            var summary = new Label { AutoSize = true, MaximumSize = new Size(610, 0), Text = "主程式檔案合計 " + Bytes(bundle.Manifest.expandedBytes) + "；磁碟實際占用依最佳化結果而定。照片、設定、人物素材與元件保存在程式旁的 data；關閉後可以整個資料夾搬移。", Margin = new Padding(0, 0, 0, 16) };
            var storage = new Label { AutoSize = true, MaximumSize = new Size(610, 0), ForeColor = Color.FromArgb(205, 205, 205), Text = "第一次製作人物動態還需要運算元件。主程式會先檢查 GPU／CPU，列出所選方案的下載量、空間與等待時間，確認後才安裝。\r\n這裡只安裝主程式，不會開始製作動態。", Margin = new Padding(0, 0, 0, 16) };
            var location = new Label { AutoSize = true, MaximumSize = new Size(610, 0), Text = "安裝到：", Margin = new Padding(0, 0, 0, 8) };
            var destinationRow = new TableLayoutPanel { AutoSize = true, Dock = DockStyle.Top, ColumnCount = 2, Margin = new Padding(0, 0, 0, 16) };
            destinationRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); destinationRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            destination.Name = "destination"; destination.AccessibleName = "安裝資料夾"; destination.Dock = DockStyle.Fill; destination.Margin = new Padding(0, 7, 12, 0); destination.BackColor = Color.FromArgb(16, 17, 17); destination.ForeColor = ForeColor;
            browse.Name = "browse-destination"; browse.Text = "瀏覽(&B)…"; browse.Size = new Size(110, 38); destinationRow.Controls.Add(destination); destinationRow.Controls.Add(browse);
            optimizeDisk.Name = "optimize-disk"; optimizeDisk.Text = "減少主程式的磁碟占用(&O)"; optimizeDisk.AccessibleName = "減少主程式的磁碟占用"; optimizeDisk.AutoSize = true; optimizeDisk.Checked = true; optimizeDisk.Margin = new Padding(0, 0, 0, 8);
            var optimizeNote = new Label { AutoSize = true, MaximumSize = new Size(610, 0), ForeColor = Color.FromArgb(205, 205, 205), Text = "使用 Windows 透明壓縮，安裝會多花一些時間。只處理新主程式，照片與 data 保持原樣；不支援時照常完成安裝。", Margin = new Padding(0, 0, 0, 16) };
            var cameraNote = new Label { AutoSize = true, MaximumSize = new Size(610, 0), Text = "虛擬鏡頭仍需由主程式另外引導登錄到 Windows；刪除主程式資料夾不會自動移除已登錄的鏡頭。此候選版尚未數位簽章。", ForeColor = Color.FromArgb(156, 156, 157), Margin = new Padding(0, 0, 0, 16) };
            status.Name = "install-stage"; status.Text = "按「安裝」將程式安裝到你選的資料夾。升級時會保留原有 data。"; status.AutoSize = true; status.MaximumSize = new Size(610, 0); status.Margin = new Padding(0, 0, 0, 12);
            meter.Name = "install-meter"; meter.Dock = DockStyle.Top; meter.Height = 20; meter.Margin = new Padding(0, 0, 0, 12); meter.Visible = false;
            details.Name = "install-progress-detail"; details.ReadOnly = true; details.Multiline = true; details.Height = 48; details.Dock = DockStyle.Top; details.BackColor = BackColor; details.ForeColor = Color.FromArgb(205, 205, 205); details.BorderStyle = BorderStyle.None; details.TabStop = false; details.Visible = false;
            launch.Name = "launch-after-install"; launch.Text = "完成後開啟 Belka Avatar Cam"; launch.AutoSize = true; launch.Checked = true; launch.Margin = new Padding(0, 16, 0, 16);
            createShortcuts.Name = "create-shortcuts"; createShortcuts.Text = "建立桌面與開始功能表捷徑（選用）"; createShortcuts.AutoSize = true; createShortcuts.Checked = false; createShortcuts.Margin = new Padding(0, 12, 0, 0);
            var buttons = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.LeftToRight, Dock = DockStyle.Top };
            install.Name = "install-action"; install.Text = "安裝(&I)"; install.Size = new Size(180, 42); install.BackColor = Color.White; install.ForeColor = Color.Black; install.UseVisualStyleBackColor = false;
            cancel.Name = "cancel-action"; cancel.Text = "取消(&C)"; cancel.Size = new Size(120, 42); buttons.Controls.Add(install); buttons.Controls.Add(cancel);
            foreach (Control control in new Control[] { title, summary, storage, location, destinationRow, optimizeDisk, optimizeNote, cameraNote }) layout.Controls.Add(control);
            var progressPanel = new TableLayoutPanel { Name = "install-progress", AutoSize = true, Dock = DockStyle.Top, ColumnCount = 1, RowCount = 3, Margin = new Padding(0, 12, 0, 12) };
            progressPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            for (int row = 0; row < 3; row++) progressPanel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            progressPanel.Controls.Add(status); progressPanel.Controls.Add(meter); progressPanel.Controls.Add(details);
            body.Controls.Add(layout); outer.Controls.Add(body); outer.Controls.Add(createShortcuts); outer.Controls.Add(launch); outer.Controls.Add(progressPanel); outer.Controls.Add(buttons); Controls.Add(outer); AcceptButton = install; CancelButton = cancel;
            Action fitText = () => {
                int width = Math.Max(240, body.ClientSize.Width - 20);
                foreach (Label label in new[] { title, summary, storage, optimizeNote, cameraNote }) label.MaximumSize = new Size(width, 0);
                status.MaximumSize = new Size(Math.Max(240, progressPanel.ClientSize.Width), 0);
            };
            Resize += (sender, args) => fitText(); fitText();
            browse.Click += (sender, args) => {
                using (var dialog = new FolderBrowserDialog { Description = "選擇程式專用的安裝資料夾；其他未知檔案不會被覆寫。", ShowNewFolderButton = true }) {
                    try { string current = Policy.Destination(destination.Text); dialog.SelectedPath = Directory.Exists(current) ? current : Path.GetDirectoryName(current); } catch { dialog.SelectedPath = downloads; }
                    if (dialog.ShowDialog(this) == DialogResult.OK) destination.Text = dialog.SelectedPath;
                }
            };
            launch.CheckedChanged += (sender, args) => { if (installed) install.Text = launch.Checked ? "完成並開啟(&F)" : "完成(&F)"; };
            watchdog.Interval = 1000; watchdog.Tick += (sender, args) => {
                if (!busy || (DateTime.UtcNow - lastUiProgress).TotalSeconds < 15) return;
                int seconds = (int)(DateTime.UtcNow - lastUiProgress).TotalSeconds;
                status.Text = currentPhaseMessage + "（已 " + seconds + " 秒沒有新回報；" + (committing ? "正在完成最後步驟，請稍候。" : cancellation.IsCancellationRequested ? "正在取消並安全清理，請稍候。" : "可以繼續等待或取消。") + "）";
            }; watchdog.Start(); Disposed += (sender, args) => { watchdog.Stop(); watchdog.Dispose(); };
            install.Click += async (sender, args) => { if (installed) { Finish(); return; } await BeginInstallation(); };
            cancel.Click += (sender, args) => { if (busy) { cancellation.Cancel(); status.Text = "正在取消，請稍候；原有程式與照片會保留。"; cancel.Enabled = false; } else Close(); };
            FormClosing += (sender, args) => { if (busy) { args.Cancel = true; if (committing) status.Text = "正在完成檔案切換，請稍候。"; else { cancellation.Cancel(); status.Text = "正在取消並清理本次暫存，請稍候。"; } } };
        }
        private void ShowProgress(ProgressInfo value) {
            if (!busy) return;
            lastUiProgress = DateTime.UtcNow; currentPhaseMessage = value.Message; status.Text = value.Message;
            if (value.Phase == "activate" || value.Phase == "cleanup") { committing = true; cancel.Enabled = false; }
            meter.Visible = true; details.Visible = true;
            meter.Style = value.Total > 0 ? ProgressBarStyle.Continuous : ProgressBarStyle.Marquee;
            details.Text = value.Total > 0 ? Bytes(value.Done) + " / " + Bytes(value.Total) : "目前階段尚無可計算的進度，請稍候。";
            if (value.Total > 0) meter.Value = (int)Math.Min(100, value.Done * 100 / value.Total);
        }
        private async Task BeginInstallation() {
            try { target = Policy.Destination(destination.Text); destination.Text = target; } catch (Exception error) { status.Text = error.Message; destination.Focus(); return; }
            bool shortcuts = createShortcuts.Checked, optimize = optimizeDisk.Checked; destination.ReadOnly = true; browse.Enabled = false; createShortcuts.Enabled = false; optimizeDisk.Enabled = false;
            busy = true; committing = false; install.Enabled = false; cancel.Text = "取消(&C)"; cancellation = new CancellationTokenSource(); details.Visible = true; details.Clear(); lastProgress = DateTime.MinValue; lastUiProgress = DateTime.UtcNow;
            currentPhaseMessage = "正在檢查目的位置與既有程式"; status.Text = currentPhaseMessage; meter.Visible = true; meter.Style = ProgressBarStyle.Marquee;
            try {
                var progress = new Progress<ProgressInfo>(ShowProgress);
                Action<ProgressInfo> report = value => { if ((DateTime.UtcNow - lastProgress).TotalMilliseconds >= 100 || value.Done == value.Total || value.Total == 0) { lastProgress = DateTime.UtcNow; ((IProgress<ProgressInfo>)progress).Report(value); } };
                string outcome = await Task.Run(() => Installation.Install(bundle, target, cancellation.Token, report, shortcuts, optimize, null));
                installed = true; status.Text = outcome; details.Text = "目的資料夾：" + target; meter.Style = ProgressBarStyle.Continuous; meter.Value = 100; launch.Enabled = true; install.Text = launch.Checked ? "完成並開啟(&F)" : "完成(&F)";
            } catch (OperationCanceledException) { status.Text = "安裝已取消，原有程式與個人 data 保持原樣。可以再次按「安裝」。"; meter.Style = ProgressBarStyle.Continuous; meter.Value = 0; }
            catch (Exception error) { var failure = error as SetupFailure; status.Text = failure == null ? "安裝未完成，原有檔案已保留。請關閉程式並重試。" : failure.Message; details.Text = failure == null ? error.GetType().Name + ": " + error.Message : "錯誤代碼：" + failure.Code; meter.Style = ProgressBarStyle.Continuous; meter.Value = 0; }
            finally { busy = false; cancellation.Dispose(); cancellation = null; install.Enabled = true; cancel.Enabled = true; destination.ReadOnly = installed; browse.Enabled = !installed; createShortcuts.Enabled = !installed; optimizeDisk.Enabled = !installed; cancel.Text = installed ? "關閉(&C)" : "取消(&C)"; install.Focus(); }
        }
        private void Finish() { if (launch.Checked) { try { Policy.NoReparse(target); Process.Start(new ProcessStartInfo(Policy.Under(target, bundle.Manifest.executable)) { WorkingDirectory = target, UseShellExecute = true }); } catch { status.Text = "程式已安裝，請從目的資料夾開啟 Belka Avatar Cam.exe。"; return; } } Close(); }
    }
    internal static class Program {
        [STAThread] private static int Main(string[] args) {
            if (args.Length != 0) { try { Console.OutputEncoding = new UTF8Encoding(false); } catch { } }
            try {
#if SELFTEST
                if (args.Length == 2 && args[0] == "--selftest-package") return SelfTest.Run(args[1]);
#endif
                if (args.Length >= 1 && args[0] == "--verify-payload") {
                    if (args.Length > 2) throw new SetupFailure("arguments", "verify accepts at most one input path");
                    using (Bundle bundle = Bundle.Open(args.Length == 2 ? args[1] : Assembly.GetExecutingAssembly().Location)) {
                        bundle.VerifyArchive(CancellationToken.None, null, true);
                        Console.WriteLine(Policy.Json.Serialize(new { status = "pass", kind = Policy.Kind, bytes = new FileInfo(bundle.PathName).Length, payloadBytes = bundle.Manifest.payloadBytes, payloadSha256 = bundle.Manifest.payloadSha256, expandedBytes = bundle.Manifest.expandedBytes, entryCount = bundle.Manifest.files.Length, networkUsed = false, applicationExecuted = false, filesWritten = false })); return 0;
                    }
                }
                if (args.Length != 0) throw new SetupFailure("arguments", "不支援此安裝參數。");
                Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
                using (Bundle bundle = Bundle.Open(Assembly.GetExecutingAssembly().Location)) using (var form = new Ui(bundle)) Application.Run(form);
                return 0;
            } catch (Exception error) {
                var failure = error as SetupFailure; string code = failure == null ? error.GetType().Name : failure.Code;
                if (args.Length != 0) Console.WriteLine(Policy.Json.Serialize(new { status = "failed", code = code, message = error.Message }));
                else MessageBox.Show(failure == null ? "安裝程式無法讀取，請重新下載完整檔案。" : failure.Message, "Belka Avatar Cam", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }
}
