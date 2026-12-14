// Independent console entry point. Compiled with /main and without SELFTEST.
// It reuses the exact production installer classes, never its GUI entry point.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace BelkaAvatarCam.BootstrapSetup {
    internal static class FullPackageProof {
        private const string GuardName = "FULL-PROOF-GUARD.txt", GuardText = "Belka bootstrap full package proof v1\n";
        private const long NewDataCap = 1000000000, ReserveBytes = 16777216;
        private static long outputBytes; private static DateTime lastProgress = DateTime.MinValue; private static string lastPhase;
        private static void Write(object value) {
            string line = Policy.Json.Serialize(value); long bytes = Encoding.UTF8.GetByteCount(line) + 1;
            if (outputBytes + bytes > 4 * 1024 * 1024) return;
            Console.WriteLine(line); outputBytes += bytes;
        }
        private static void Progress(ProgressInfo value) {
            if (value.Phase == lastPhase && (DateTime.UtcNow - lastProgress).TotalMilliseconds < 250 && value.Done != value.Total) return;
            lastPhase = value.Phase; lastProgress = DateTime.UtcNow;
            Write(new { eventType = "progress", phase = value.Phase, message = value.Message, completedBytes = value.Done, totalBytes = value.Total });
        }
        private static string Absolute(string value) {
            if (String.IsNullOrEmpty(value) || !Regex.IsMatch(value, "^[A-Za-z]:[\\\\/]")) throw new SetupFailure("arguments", "An explicit absolute local Windows path is required.");
            string path = Policy.Full(value); Policy.NoReparse(path); return path;
        }
        private static string GuardedRoot(string value) {
            string root = Absolute(value), temporary = Policy.Full(Path.GetTempPath());
            if (!String.Equals(Path.GetDirectoryName(root), temporary, StringComparison.OrdinalIgnoreCase) || !Regex.IsMatch(Path.GetFileName(root), "^BelkaBootstrapFullProof-[a-f0-9]{32}$"))
                throw new SetupFailure("guard", "Proof root must be a fresh direct Temp child named BelkaBootstrapFullProof-<32 lowercase hex>.");
            if (!Directory.Exists(root) || File.ReadAllText(Policy.Under(root, GuardName), Encoding.UTF8) != GuardText ||
                Directory.GetFileSystemEntries(root).Any(path => !String.Equals(Path.GetFileName(path), GuardName, StringComparison.Ordinal)))
                throw new SetupFailure("guard", "Proof root must contain only its exact guard; an existing target is never replaced or cleaned.");
            return root;
        }
        [STAThread] private static int Main(string[] args) {
            Console.OutputEncoding = new UTF8Encoding(false);
            try {
                if (args.Length != 7 || (args[0] != "--inspect" && args[0] != "--install") || args[1] != "--setup" || args[3] != "--sha256" || args[5] != "--root" || !Policy.HashPattern.IsMatch(args[4]))
                    throw new SetupFailure("arguments", "Use --inspect|--install --setup <absolute Setup.exe> --sha256 <lowercase SHA256> --root <fresh guarded Temp folder>.");
                bool install = args[0] == "--install"; string setup = Absolute(args[2]), root = GuardedRoot(args[6]);
                long setupBytes = new FileInfo(setup).Length;
                if (setupBytes < 4096 + Policy.FooterBytes || setupBytes > Policy.MaxSetupBytes) throw new SetupFailure("setup_size", "Setup must be a complete SFX below 200,000,000 bytes.");
                using (var pinnedInput = new FileStream(setup, FileMode.Open, FileAccess.Read, FileShare.Read)) using (var cancellation = new CancellationTokenSource()) {
                    Console.CancelKeyPress += (sender, eventArgs) => { eventArgs.Cancel = true; cancellation.Cancel(); };
                    string actualSha = Policy.HashStream(pinnedInput, setupBytes, cancellation.Token, null);
                    if (actualSha != args[4]) throw new SetupFailure("setup_sha", "Whole Setup.exe SHA256 does not match the explicit trusted value.");
                    using (Bundle bundle = Bundle.Open(setup)) {
                        PackageManifest manifest = bundle.Manifest;
                        if (manifest.version != Policy.CurrentVersion || manifest.target != "win32-x64" || manifest.expandedBytes + ReserveBytes >= NewDataCap)
                            throw new SetupFailure("proof_budget", "Proof accepts only dev.6 folder-install Windows x64 with new payload plus reserve strictly below 1 GB.");
                        long newDataUpperBound = manifest.expandedBytes + ReserveBytes;
                        if (new DriveInfo(Path.GetPathRoot(root)).AvailableFreeSpace < newDataUpperBound) throw new SetupFailure("proof_disk", "Insufficient free disk space for the bounded proof payload.");
                        string target = Policy.Under(root, "app"); string outcome = null;
                        if (install) {
                            // No shortcuts, application launch, camera registration or product code execution.
                            outcome = Installation.Install(bundle, target, cancellation.Token, Progress, false, null);
                            PackageManifest existing = Installation.Existing(target, cancellation.Token); // inventory + each file SHA256
                            if (Policy.ManifestIdentity(existing) != Policy.ManifestIdentity(manifest)) throw new SetupFailure("proof_receipt", "Installed receipt differs from the exact input package.");
                        } else bundle.VerifyArchive(cancellation.Token, Progress, true);
                        Write(new { eventType = "result", status = "PASS", mode = install ? "isolated-full-package-install" : "read-only-package-inspect", setupPath = setup,
                            setupBytes = setupBytes, setupSha256 = actualSha, payloadSha256 = manifest.payloadSha256, manifestSha256 = bundle.ManifestSha256,
                            version = manifest.version, target = manifest.target, entryCount = manifest.files.Length, appExpandedBytes = manifest.expandedBytes,
                            newPhysicalBytesUpperBound = newDataUpperBound, newPhysicalBytesCap = NewDataCap, proofRoot = root, installedTarget = install ? target : null,
                            existingReceiptVerified = install, everyInstalledFileSha256Verified = install, archiveContentsSha256Verified = true,
                            targetPreservedForParentSmoke = install, runnerFilesWritten = install, guiOpened = false, shortcutsCreated = false,
                            applicationExecuted = false, cameraUsed = false, networkUsed = false, realLocalAppDataUsed = false,
                            note = install ? "Only the application was installed into the guarded Temp folder; first-use runtime/model installation and product smoke are separate." : "Input was read and hashed; no application files were extracted." });
                        return 0;
                    }
                }
            } catch (Exception error) {
                var failure = error as SetupFailure;
                Write(new { eventType = "result", status = "FAIL", code = failure == null ? error.GetType().Name : failure.Code, message = error.Message,
                    guiOpened = false, applicationExecuted = false, cameraUsed = false, networkUsed = false, existingDataCleaned = false });
                return 1;
            }
        }
    }
}
