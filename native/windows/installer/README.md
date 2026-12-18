# Windows camera component installer

Builds the x64 .NET Framework camera manager for the Windows 11 native camera component.
It embeds only BelkaAvatarCamBroker.exe and BelkaAvatarCamSource.dll production files;
the test DLL and native smoke executables are excluded.

## Build and safe checks

From the repository root run tools/build-camera-installer-windows.ps1 with
-ExpectedBrokerSha256 and -ExpectedSourceSha256 set to the frozen production hashes.
Use -NoPublish to retain a candidate without publishing it.

The helper snapshots bounded x64 PE inputs, generates compile-time SHA-256/length
constants, compiles the x64 GUI, audits its actual embedded manifests/resources,
then runs a separately compiled asInvoker noninstalling verifier. The verifier
contains no Installer, SetupForm or InstallationLock type and no Windows Forms
assembly reference. Its 11 in-memory ACL cases and read-only fixed-path inspection
create no files, invoke no Media Foundation, register no COM and launch no process.

Never run the production installer as a safe verifier: Windows evaluates its
requireAdministrator manifest before the entry point. It accepts no custom path
or command. The build helper never executes it.

Default outputs:
- artifacts/local/native-windows/bin/BelkaAvatarCamCameraSetup.exe
- artifacts/local/native-windows/bin/camera-installer-manifest.json

Each timestamped installer-build directory retains compiler response files/logs,
payload snapshots, generated constants, static audit and verifier result. Previous
published installer/manifest bytes are copied to installer-previous before
replacement. Existing packages are not deleted.

The manifest binds the installer, broker and source bytes; it records compiler,
source-file and build-helper hashes, HEAD, static audit and safe verifier receipt.
Per-file hashes describe actual working-tree inputs; HEAD alone does not describe
uncommitted files. Build requirements are Microsoft's Framework64 v4 compiler,
.NET Framework and Windows PowerShell for reflection-only resource inspection.
LoadLibraryEx AS_DATAFILE | AS_IMAGE_RESOURCE reads application manifests without
running the target entry point, CLR startup or DllMain.

## Installation boundary

Opening camera management from the app requests Windows UAC approval. The GUI waits for an explicit Install/Repair or Remove choice; it never installs from Shown. Removal has a separate confirmation with Cancel as the default. The only
destination is the x64 ProgramFiles known folder plus BelkaAvatarCam\native.
Environment variables and caller-supplied paths cannot change the destination.

Before placement every existing path is checked by handle: matching final canonical
path, no reparse point, trusted owner (SYSTEM, Administrators or TrustedInstaller),
present non-null DACL, and no write-capable Allow ACE for another SID. Inherit-only
ACEs grant no access on the checked object. Unknown ACL forms fail closed. Held
parent handles deny delete sharing through placement and registration.

New own directories/files use protected ACLs: SYSTEM/Administrators FullControl;
BuiltinUsers and LocalService ReadAndExecute. Existing directory ACLs are never
changed. The fixed native-directory setup lock allows SYSTEM/Administrators only,
uses FileShare.None and validates existing ownership, DACL, canonical path,
reparse points and hardlinks. It is held through placement and broker registration,
preventing concurrent setup processes from replacing/registering together.

Only fixed own filenames may be replaced. The two embedded native files are joined by a protected manager copy and a bounded ownership receipt; the package hash still binds the manager itself. Unknown filenames are never recursively deleted. Existing protected files must
allow exclusive read/write opening, otherwise the GUI asks the user to stop Belka
output, close meeting applications and retry. New bytes are securely staged,
flushed and hashed. Previous files remain in a protected previous-* directory.
A placement failure restores moved previous files; deletion is restricted to
known new filenames whose hashes match this build. Unknown files are untouched.
Stage/backup directories remain available for support.

After repeated path/hash checks the GUI launches only the protected broker with
the fixed --install argument. Stdout/stderr are drained with 16 KiB limits per
stream; a 30-second timeout plus bounded kill/cleanup prevents indefinite waiting.
The exact installed receipt and HKLM64 CLSID path are checked. Registration failure
keeps verified new files and prior backups; it never uninstalls an unknown entry.
The GUI then tells the user to return to Belka and start output; registration
alone does not claim the camera is already sending frames.

## Verification limits

Build/static inspection and the noninstalling verifier have run. Actual elevation,
protected-file creation, concurrent elevated GUI use, loaded-DLL replacement,
COM registration, Frame Server activation and meeting-app use require a separately
authorized installed-system acceptance run. The build helper does none of these.

This development installer is unsigned. Package hash binding detects unexpected
bytes; it does not establish publisher identity or replace Authenticode. Release
distribution should use the release signing process.

Primary references:
- https://learn.microsoft.com/en-us/windows/win32/sbscs/application-manifests
- https://learn.microsoft.com/en-us/windows/win32/secauthz/well-known-sids
- https://learn.microsoft.com/en-us/windows/win32/fileio/reparse-points

## dev.5 management and removal lifecycle

The manager persists its verified own executable as BelkaAvatarCamCameraSetup.exe
in the fixed protected native directory. camera-ownership.json binds exactly the
broker, DLL and manager filenames, lengths and SHA-256 values. A component-only
HKLM64 Uninstall entry named BelkaAvatarCamCamera displays "Belka 虛擬鏡頭元件"
and points to this protected manager, never the portable application directory.
Only its exact known values are accepted; foreign values/subkeys are preserved
by refusal. The main portable application does not receive an ARP entry here.

Removal validates all protected parents, ownership, the exact own CLSID/COM
shape, the bounded receipt and every existing known file. It checks broker/DLL
exclusive access before changing registration. It invokes only the verified
protected broker with --uninstall, requires the exact successful receipt and
checks registration is absent before deleting known payloads. It never kills
meeting applications or traverses unknown directories/backups. Missing own files
after a partial cleanup are tolerated only when COM registration is absent.
The original dev.4 no-receipt baseline is accepted only through the embedded
broker/DLL sizes and SHA-256 values; it does not require a preliminary repair.

Installation additionally recognizes the exact pair shipped in the previous
Windows QA payload when the protected registration points here and there is
no receipt, management program, pending removal or uninstall entry. Both
file lengths and SHA-256 values must match as a pair. This exception applies
only to upgrade preflight. It cannot authorize removal or running a legacy
broker. Existing ACL, path, lock, exclusive access and backup checks remain
in force. A successful repair creates the current ownership receipt.

After payload cleanup, Windows MoveFileEx with DELAY_UNTIL_REBOOT is limited to
the fixed verified pending marker, ownership receipt, zero-length protected lock
and manager. The manager is scheduled last. An owned ARP entry is restored if
scheduling fails, and a pending-reboot marker blocks installation/repair into
paths awaiting deletion. The GUI explicitly requests a manual Windows restart
for final management-file cleanup. It does not restart the system or execute
a helper from user-writable Temp. Empty/unknown directories may remain.

Lifecycle.cs contains the production ownership checks and an I/O-free removal
transaction. LifecycleSelfTest.cs is compiled ONLY into a separate asInvoker
test executable. Its 25 cases cover transaction ordering, refusal/preservation,
worker failure, partial cleanup/retry, ARP recovery, actual receipt-policy
negatives and the pinned legacy baseline. The production-only native registry,
file deletion and reboot-scheduling host is absent from both the readonly
verifier and test executable. Tests do not register/remove a camera, write the
real filesystem/registry, launch processes, schedule a reboot or show a GUI.

Local compilation, embedded resource binding, safe verifier and lifecycle mock
tests have passed. Production GUI, actual install/remove/ARP behavior, occupied
DLL handling and post-restart cleanup have NOT been run in this change.
