#if LIFECYCLE_TEST
using System;
using System.Collections.Generic;
using System.Linq;
namespace BelkaAvatarCam.CameraSetup {
    internal static class LifecycleSelfTest {
        private sealed class Host : ICameraRemovalHost {
            internal bool registered = true, arp = true, scheduled;
            internal string fail;
            internal readonly HashSet<string> files = new HashSet<string> { "broker", "source", "private-note" };
            internal readonly List<string> events = new List<string>();
            public bool Registered { get { return registered; } }
            public void Preflight() { events.Add("preflight"); if (new[] { "foreign-clsid", "reparse", "foreign-receipt", "occupied", "foreign-arp" }.Contains(fail)) throw new Exception(fail); }
            public void Unregister() { events.Add("unregister"); if (fail == "worker") throw new Exception(fail); if (fail != "still-registered") registered = false; }
            public void VerifyUnregistered() { events.Add("verify-unregistered"); if (registered) throw new Exception("still-registered"); }
            public void DeleteKnownPayloads() {
                events.Add("delete-payloads");
                files.Remove("broker");
                if (fail == "delete-source") throw new Exception(fail);
                files.Remove("source");
            }
            public bool RemoveOwnedArp() { events.Add("remove-arp"); if (fail == "delete-arp") throw new Exception(fail); bool had = arp; arp = false; return had; }
            public void RestoreOwnedArp() { events.Add("restore-arp"); arp = true; }
            public bool ScheduleKnownManagementCleanup() { events.Add("schedule-known"); if (fail == "schedule") throw new Exception(fail); scheduled = true; return true; }
        }
        private static void Require(bool condition) { if (!condition) throw new Exception("Assertion failed"); }
        private static void Refused(Host host) { bool refused = false; try { CameraRemovalTransaction.Run(host); } catch { refused = true; } Require(refused); }
        internal static int Run(string[] args) {
            if (args.Length != 1 || args[0] != "--self-test") return 2;
            List<object> results = new List<object>(); bool passed = true;
            Action<string, Action> test = delegate(string name, Action action) {
                try { action(); results.Add(new { name = name, passed = true }); }
                catch (Exception error) { passed = false; results.Add(new { name = name, passed = false, error = error.Message }); }
            };
            test("registered ownership removed in safe order", delegate {
                Host h = new Host(); Require(CameraRemovalTransaction.Run(h));
                Require(String.Join(",", h.events) == "preflight,unregister,verify-unregistered,delete-payloads,remove-arp,schedule-known");
                Require(!h.registered && !h.arp && h.scheduled);
            });
            test("already-unregistered retry omits broker call", delegate {
                Host h = new Host { registered = false }; CameraRemovalTransaction.Run(h); Require(!h.events.Contains("unregister") && h.scheduled);
            });
            foreach (string cause in new[] { "foreign-clsid", "reparse", "foreign-receipt", "occupied", "foreign-arp" }) {
                string expected = cause;
                test("preflight " + expected + " preserves every owned and unknown item", delegate {
                    Host h = new Host { fail = expected }; Refused(h);
                    Require(h.registered && h.arp && !h.scheduled && h.files.Count == 3 && h.events.SequenceEqual(new[] { "preflight" }));
                });
            }
            test("worker failure keeps files and recovery ARP", delegate {
                Host h = new Host { fail = "worker" }; Refused(h);
                Require(h.registered && h.arp && h.files.Count == 3 && !h.scheduled);
            });
            test("false broker success cannot delete while registration remains", delegate {
                Host h = new Host { fail = "still-registered" }; Refused(h);
                Require(h.files.Count == 3 && h.arp && !h.events.Contains("delete-payloads"));
            });
            test("partial known-file deletion retains recovery and retry tolerates missing own file", delegate {
                Host h = new Host { fail = "delete-source" }; Refused(h);
                Require(!h.registered && !h.files.Contains("broker") && h.files.Contains("source") && h.arp && !h.scheduled);
                h.fail = null; CameraRemovalTransaction.Run(h); Require(!h.arp && !h.files.Contains("source"));
            });
            test("ARP removal failure cannot schedule manager deletion", delegate {
                Host h = new Host { fail = "delete-arp" }; Refused(h); Require(h.arp && !h.scheduled && !h.events.Contains("schedule-known"));
            });
            test("reboot scheduler failure restores owned recovery entry", delegate {
                Host h = new Host { fail = "schedule" }; Refused(h);
                Require(h.arp && !h.scheduled && h.events.Last() == "restore-arp");
                h.fail = null; CameraRemovalTransaction.Run(h); Require(!h.arp && h.scheduled);
            });
            test("legacy installation without ARP does not fabricate recovery entry on scheduling failure", delegate {
                Host h = new Host { arp = false, fail = "schedule" }; Refused(h);
                Require(!h.arp && !h.events.Contains("restore-arp"));
            });
            test("unknown personal or backup file survives successful removal", delegate {
                Host h = new Host(); CameraRemovalTransaction.Run(h);
                Require(h.files.SetEquals(new[] { "private-note" }));
            });
            test("repeating completed logical removal remains scoped and idempotent", delegate {
                Host h = new Host(); CameraRemovalTransaction.Run(h); h.events.Clear();
                CameraRemovalTransaction.Run(h); Require(!h.events.Contains("unregister") && h.files.SetEquals(new[] { "private-note" }));
            });
            Func<CameraOwnership> receipt = delegate {
                CameraOwnership value = CameraOwnershipPolicy.Legacy("C:\\Program Files\\BelkaAvatarCam\\native");
                value.files = value.files.Concat(new[] { new CameraOwnedFile { name = "BelkaAvatarCamCameraSetup.exe", bytes = 512, sha256 = new string('a', 64) } }).ToArray(); return value;
            };
            test("actual receipt parser accepts only complete fixed ownership", delegate {
                CameraOwnership value = receipt(); CameraOwnershipPolicy.Validate(value, value.installRoot);
                CameraOwnershipPolicy.Observed(value.files[0], value.files[0].bytes, value.files[0].sha256);
            });
            foreach (string mutation in new[] { "foreign-root", "foreign-class", "traversal", "duplicate", "missing-manager", "bad-sha", "oversize" }) {
                string cause = mutation;
                test("actual ownership parser rejects " + cause, delegate {
                    CameraOwnership value = receipt(); string expectedRoot = value.installRoot;
                    if (cause == "foreign-root") value.installRoot = "C:\\other";
                    if (cause == "foreign-class") value.classId = "{other}";
                    if (cause == "traversal") value.files[0].name = "../private.txt";
                    if (cause == "duplicate") value.files[1].name = value.files[0].name;
                    if (cause == "missing-manager") value.files = value.files.Take(2).ToArray();
                    if (cause == "bad-sha") value.files[0].sha256 = new string('z', 64);
                    if (cause == "oversize") value.files[0].bytes = 33554433;
                    bool refused = false; try { CameraOwnershipPolicy.Validate(value, expectedRoot); } catch (SetupFailure) { refused = true; } Require(refused);
                });
            }
            test("legacy dev4 plan needs no receipt ARP or installed manager and binds embedded two hashes", delegate {
                CameraOwnership legacy = CameraOwnershipPolicy.Legacy("C:\\Program Files\\BelkaAvatarCam\\native");
                Require(legacy.files.Length == 2 && legacy.files[0].sha256 == PayloadManifest.BrokerSha256 && legacy.files[1].sha256 == PayloadManifest.SourceSha256);
                foreach (CameraOwnedFile file in legacy.files) CameraOwnershipPolicy.Observed(file, file.bytes, file.sha256);
                Host h = new Host { arp = false }; CameraRemovalTransaction.Run(h); Require(!h.registered && !h.arp && h.files.SetEquals(new[] { "private-note" }));
            });
            test("legacy embedded SHA mismatch is refused before removal", delegate {
                CameraOwnership value = CameraOwnershipPolicy.Legacy("C:\\Program Files\\BelkaAvatarCam\\native");
                bool refused = false; try { CameraOwnershipPolicy.Observed(value.files[0], value.files[0].bytes, new string('0', 64)); } catch (SetupFailure) { refused = true; } Require(refused);
            });
            Console.WriteLine(Constants.Json.Serialize(new { status = passed ? "PASS" : "FAIL", checks = results.Count, cases = results,
                realRegistration = false, realFileWrites = false, realProcesses = false, realRebootScheduling = false, guiShown = false }));
            return passed ? 0 : 1;
        }
    }
}
#endif
