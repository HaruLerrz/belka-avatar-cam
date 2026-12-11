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
        private static void WaitForOwnedParent() {
            string name = Environment.GetEnvironmentVariable("BELKA_PROOF_START_GATE");
            if (!Regex.IsMatch(name ?? "", "^Local\\\\BelkaBootstrapProof-[a-f0-9]{32}$", RegexOptions.CultureInvariant)) throw new SetupFailure("proof_process_gate", "Launch this proof through tools/bootstrap-full-package-proof.py so its complete process tree is owned.");
            using (var gate = EventWaitHandle.OpenExisting(name)) if (!gate.WaitOne(30000)) throw new SetupFailure("proof_process_gate", "Owned proof parent did not release its start gate; no disk or child work started.");
        }
        [STAThread] private static int Main(string[] args) {
            Console.OutputEncoding = new UTF8Encoding(false);
            try {
                WaitForOwnedParent();
                if (args.Length != 7 || (args[0] != "--inspect" && args[0] != "--install" && args[0] != "--install-upgrade-optimized") || args[1] != "--setup" || args[3] != "--sha256" || args[5] != "--root" || !Policy.HashPattern.IsMatch(args[4]))
                    throw new SetupFailure("arguments", "Use --inspect|--install|--install-upgrade-optimized --setup <absolute Setup.exe> --sha256 <lowercase SHA256> --root <fresh guarded Temp folder>.");
                bool optimizeUpgrade = args[0] == "--install-upgrade-optimized", install = args[0] != "--inspect"; string setup = Absolute(args[2]), root = GuardedRoot(args[6]);
                long setupBytes = new FileInfo(setup).Length;
                if (setupBytes < 4096 + Policy.FooterBytes || setupBytes > Policy.MaxSetupBytes) throw new SetupFailure("setup_size", "Setup must be a complete SFX below 200,000,000 bytes.");
                using (var pinnedInput = new FileStream(setup, FileMode.Open, FileAccess.Read, FileShare.Read)) using (var cancellation = new CancellationTokenSource()) {
                    Console.CancelKeyPress += (sender, eventArgs) => { eventArgs.Cancel = true; cancellation.Cancel(); };
                    string actualSha = Policy.HashStream(pinnedInput, setupBytes, cancellation.Token, null);
                    if (actualSha != args[4]) throw new SetupFailure("setup_sha", "Whole Setup.exe SHA256 does not match the explicit trusted value.");
                    using (Bundle bundle = Bundle.Open(setup)) {
                        PackageManifest manifest = bundle.Manifest;
                        long newDataUpperBound = checked(manifest.expandedBytes * (optimizeUpgrade ? 2 : 1) + ReserveBytes);
                        if (manifest.version != Policy.CurrentVersion || manifest.target != "win32-x64" || newDataUpperBound >= NewDataCap)
                            throw new SetupFailure("proof_budget", "Proof accepts only dev.6 folder-install Windows x64 with new payload plus reserve strictly below 1 GB.");
                        if (new DriveInfo(Path.GetPathRoot(root)).AvailableFreeSpace < newDataUpperBound) throw new SetupFailure("proof_disk", "Insufficient free disk space for the bounded proof payload.");
                        string target = Policy.Under(root, "app"); string outcome = null; long allocatedBefore = 0, allocatedAfter = 0; bool syntheticDataPreserved = false, syntheticFileIdentityPreserved = false; DiskOptimizationReceipt optimization = null;
                        if (install) {
                            // No shortcuts, application launch, camera registration or product code execution.
                            outcome = Installation.Install(bundle, target, cancellation.Token, Progress, false, null);
                            PackageManifest existing = Installation.Existing(target, cancellation.Token); // inventory + each file SHA256
                            if (Policy.ManifestIdentity(existing) != Policy.ManifestIdentity(manifest)) throw new SetupFailure("proof_receipt", "Installed receipt differs from the exact input package.");
                            if (optimizeUpgrade) {
                                foreach (FileRow row in manifest.files) allocatedBefore = checked(allocatedBefore + DiskOptimization.AllocatedBytes(Policy.Under(target, row.path)));
                                string data = Policy.Under(target, "data"); Directory.CreateDirectory(data);
                                string fixture = Policy.Under(target, "data/BAC02-SYNTHETIC-PRESERVATION.txt");
                                byte[] synthetic = Encoding.UTF8.GetBytes("Belka synthetic user data preservation proof; no private photograph or settings.\n");
                                using (var output = new FileStream(fixture, FileMode.CreateNew, FileAccess.Write, FileShare.None)) { output.Write(synthetic, 0, synthetic.Length); output.Flush(true); }
                                Native.FileInformation before, after;
                                using (var input = new FileStream(fixture, FileMode.Open, FileAccess.Read, FileShare.Read)) if (!Native.GetFileInformationByHandle(input.SafeFileHandle, out before)) throw new SetupFailure("proof_file_id", "Cannot identify synthetic preservation file");
                                outcome = Installation.Install(bundle, target, cancellation.Token, Progress, false, true, null);
                                Installation.Existing(target, cancellation.Token);
                                syntheticDataPreserved = File.ReadAllBytes(fixture).SequenceEqual(synthetic);
                                using (var input = new FileStream(fixture, FileMode.Open, FileAccess.Read, FileShare.Read)) if (!Native.GetFileInformationByHandle(input.SafeFileHandle, out after)) throw new SetupFailure("proof_file_id", "Cannot identify preserved synthetic file");
                                syntheticFileIdentityPreserved = before.volume == after.volume && before.indexHigh == after.indexHigh && before.indexLow == after.indexLow;
                                if (!syntheticDataPreserved || !syntheticFileIdentityPreserved) throw new SetupFailure("proof_data", "Synthetic private data was changed or copied instead of preserved");
                                optimization = Policy.Json.Deserialize<InstallReceipt>(File.ReadAllText(Policy.Under(target, Policy.Receipt), Encoding.UTF8)).diskOptimization;
                                foreach (FileRow row in manifest.files) allocatedAfter = checked(allocatedAfter + DiskOptimization.AllocatedBytes(Policy.Under(target, row.path)));
                            }
                        } else bundle.VerifyArchive(cancellation.Token, Progress, true);
                        Write(new { eventType = "result", status = "PASS", mode = optimizeUpgrade ? "isolated-install-and-optimized-upgrade" : install ? "isolated-full-package-install" : "read-only-package-inspect", setupPath = setup,
                            setupBytes = setupBytes, setupSha256 = actualSha, payloadSha256 = manifest.payloadSha256, manifestSha256 = bundle.ManifestSha256,
                            version = manifest.version, target = manifest.target, entryCount = manifest.files.Length, appExpandedBytes = manifest.expandedBytes,
                            newPhysicalBytesUpperBound = newDataUpperBound, newPhysicalBytesCap = NewDataCap, proofRoot = root, installedTarget = install ? target : null,
                            existingReceiptVerified = install, everyInstalledFileSha256Verified = install, archiveContentsSha256Verified = true,
                            targetPreservedForParentSmoke = install, runnerFilesWritten = install, guiOpened = false, shortcutsCreated = false,
                            applicationExecuted = false, cameraUsed = false, networkUsed = false, realLocalAppDataUsed = false,
                            requestedOptimizedUpgrade = optimizeUpgrade, syntheticDataPreserved, syntheticFileIdentityPreserved, allocatedBytesBefore = allocatedBefore, allocatedBytesAfter = allocatedAfter, diskReductionObserved = optimizeUpgrade && allocatedAfter < allocatedBefore, diskOptimization = optimization,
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
