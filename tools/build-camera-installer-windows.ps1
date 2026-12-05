param(
 [string]$NativeBinDirectory='',
 [string]$OutputDirectory='',
 [string]$ExpectedBrokerSha256='',
 [string]$ExpectedSourceSha256='',
 [switch]$NoPublish
)
$ErrorActionPreference='Stop'
$taskRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if(!$NativeBinDirectory){$NativeBinDirectory=Join-Path $taskRoot 'artifacts\local\native-windows\bin'}
if(!$OutputDirectory){$OutputDirectory=$NativeBinDirectory}
$taskBin=[IO.Path]::GetFullPath($NativeBinDirectory)
$taskOutput=[IO.Path]::GetFullPath($OutputDirectory)
$taskSource=Join-Path $taskRoot 'native\windows\installer'
$taskBuildBase=Join-Path $taskRoot 'artifacts\local\native-windows\installer-build'
$taskStamp=[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8)
$taskBuild=Join-Path $taskBuildBase $taskStamp
[IO.Directory]::CreateDirectory($taskBuild)|Out-Null
$taskWindows=[Environment]::GetFolderPath([Environment+SpecialFolder]::Windows)
$taskCompiler=Join-Path $taskWindows 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $taskCompiler)){throw '.NET Framework x64 C# compiler not found'}
function Get-BelkaHash([string]$Path){return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function Assert-BelkaX64([string]$Path,[bool]$Dll){
 $taskBytes=[IO.File]::ReadAllBytes($Path)
 if($taskBytes.Length-lt 512-or$taskBytes.Length-gt 33554432-or[BitConverter]::ToUInt16($taskBytes,0)-ne 0x5a4d){throw "Invalid bounded PE file: $Path"}
 $taskPe=[BitConverter]::ToInt32($taskBytes,60)
 if($taskPe-lt 64-or$taskPe+26-gt$taskBytes.Length-or[BitConverter]::ToUInt32($taskBytes,$taskPe)-ne 0x4550-or[BitConverter]::ToUInt16($taskBytes,$taskPe+4)-ne 0x8664){throw "PE is not Windows x64: $Path"}
 if((([BitConverter]::ToUInt16($taskBytes,$taskPe+22)-band 0x2000)-ne 0)-ne $Dll){throw "Unexpected DLL/EXE PE characteristic: $Path"}
}
$taskBroker=Join-Path $taskBin 'BelkaAvatarCamBroker.exe'
$taskDll=Join-Path $taskBin 'BelkaAvatarCamSource.dll'
foreach($taskFile in @($taskBroker,$taskDll)){
 $taskInfo=Get-Item -LiteralPath $taskFile
 if($taskInfo.PSIsContainer-or($taskInfo.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'Native payload must be a regular production file'}
}
Assert-BelkaX64 $taskBroker $false
Assert-BelkaX64 $taskDll $true
$taskBrokerHash=Get-BelkaHash $taskBroker
$taskDllHash=Get-BelkaHash $taskDll
if($ExpectedBrokerSha256-and$ExpectedBrokerSha256.ToLowerInvariant()-ne$taskBrokerHash){throw 'Production broker SHA mismatch'}
if($ExpectedSourceSha256-and$ExpectedSourceSha256.ToLowerInvariant()-ne$taskDllHash){throw 'Production source SHA mismatch'}
$taskPayloadBroker=Join-Path $taskBuild 'BelkaAvatarCamBroker.exe'
$taskPayloadDll=Join-Path $taskBuild 'BelkaAvatarCamSource.dll'
Copy-Item -LiteralPath $taskBroker -Destination $taskPayloadBroker
Copy-Item -LiteralPath $taskDll -Destination $taskPayloadDll
if((Get-BelkaHash $taskPayloadBroker)-ne$taskBrokerHash-or(Get-BelkaHash $taskPayloadDll)-ne$taskDllHash){throw 'Payload changed while snapshotting'}
$taskBrokerBytes=(Get-Item -LiteralPath $taskPayloadBroker).Length
$taskDllBytes=(Get-Item -LiteralPath $taskPayloadDll).Length
$taskGenerated=Join-Path $taskBuild 'PayloadManifest.g.cs'
$taskGeneratedText=@"
namespace BelkaAvatarCam.CameraSetup {
 internal static class PayloadManifest {
  internal const long BrokerBytes = ${taskBrokerBytes}L;
  internal const long SourceBytes = ${taskDllBytes}L;
  internal const string BrokerSha256 = "$taskBrokerHash";
  internal const string SourceSha256 = "$taskDllHash";
 }
}
"@
[IO.File]::WriteAllText($taskGenerated,$taskGeneratedText,[Text.UTF8Encoding]::new($false))
$taskExe=Join-Path $taskBuild 'BelkaAvatarCamCameraSetup.exe'
$taskVerify=Join-Path $taskBuild 'BelkaAvatarCamCameraSetup.Verify.exe'
$taskLifecycle=Join-Path $taskBuild 'BelkaAvatarCamCameraSetup.LifecycleTest.exe'
function Invoke-BelkaCsc([string]$Name,[string[]]$Arguments){
 $taskRsp=Join-Path $taskBuild ($Name+'.rsp')
 [IO.File]::WriteAllText($taskRsp,($Arguments-join[Environment]::NewLine),[Text.UTF8Encoding]::new($true))
 & $taskCompiler "@$taskRsp" 2>&1 | Tee-Object -FilePath (Join-Path $taskBuild ($Name+'.log'))
 if($LASTEXITCODE-ne 0){throw "C# build failed: $Name (logs preserved at $taskBuild)"}
}
$taskCommon=@('/nologo','/platform:x64','/optimize+','/checked+','/langversion:5','/codepage:65001','/reference:System.dll','/reference:System.Core.dll','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll','/reference:System.Web.Extensions.dll',('"'+(Join-Path $taskSource 'CameraSetup.cs')+'"'),('"'+(Join-Path $taskSource 'Lifecycle.cs')+'"'),('"'+(Join-Path $taskSource 'LifecycleSelfTest.cs')+'"'),('"'+$taskGenerated+'"'),('/resource:"'+$taskPayloadBroker+'",BelkaAvatarCam.Embedded.Broker'),('/resource:"'+$taskPayloadDll+'",BelkaAvatarCam.Embedded.Source'))
Invoke-BelkaCsc 'installer' (@('/target:winexe',('/out:"'+$taskExe+'"'),('/win32manifest:"'+(Join-Path $taskSource 'require-admin.manifest')+'"'))+$taskCommon)
Invoke-BelkaCsc 'verify' (@('/target:exe','/define:VERIFY_ONLY',('/out:"'+$taskVerify+'"'),('/win32manifest:"'+(Join-Path $taskSource 'verify-as-invoker.manifest')+'"'))+$taskCommon)
Invoke-BelkaCsc 'lifecycle-test' (@('/target:exe','/define:VERIFY_ONLY,LIFECYCLE_TEST',('/out:"'+$taskLifecycle+'"'),('/win32manifest:"'+(Join-Path $taskSource 'verify-as-invoker.manifest')+'"'))+$taskCommon)
$taskLifecycleText=& $taskLifecycle --self-test 2> (Join-Path $taskBuild 'lifecycle-stderr.log')
if($LASTEXITCODE-ne 0){throw "Non-mutating lifecycle tests failed; see $taskBuild"}
$taskLifecycleText|Set-Content -LiteralPath (Join-Path $taskBuild 'lifecycle-result.json') -Encoding utf8
$taskLifecycleResult=($taskLifecycleText-join[Environment]::NewLine)|ConvertFrom-Json
if($taskLifecycleResult.status-ne 'PASS'-or$taskLifecycleResult.realRegistration-or$taskLifecycleResult.realFileWrites-or$taskLifecycleResult.realProcesses-or$taskLifecycleResult.realRebootScheduling-or$taskLifecycleResult.guiShown){throw 'Unsafe lifecycle test receipt'}
Assert-BelkaX64 $taskExe $false
Assert-BelkaX64 $taskVerify $false
$taskWindowsPowerShell=Join-Path $taskWindows 'System32\WindowsPowerShell\v1.0\powershell.exe'
$taskStaticText=& $taskWindowsPowerShell -NoProfile -NonInteractive -File (Join-Path $taskSource 'InspectInstaller.ps1') -Installer $taskExe -Verifier $taskVerify -BrokerSha256 $taskBrokerHash -SourceSha256 $taskDllHash -BrokerBytes $taskBrokerBytes -SourceBytes $taskDllBytes
if($LASTEXITCODE -ne 0){throw "Static installer resource audit failed; no installer was executed. See $taskBuild"}
$taskStaticText | Set-Content -LiteralPath (Join-Path $taskBuild 'static-audit.json') -Encoding utf8
$taskStatic=($taskStaticText -join [Environment]::NewLine) | ConvertFrom-Json
if($taskStatic.installerExecuted -or $taskStatic.uacInvoked -or $taskStatic.registrationInvoked -or !$taskStatic.verifierInstallerTypesAbsent){throw 'Unexpected static inspection receipt'}

# ONLY the separately compiled asInvoker verifier is run. It contains no Installer/SetupForm/registration code.
$taskVerifyText=& $taskVerify --verify-only 2> (Join-Path $taskBuild 'verify-stderr.log')
$taskVerifyExit=$LASTEXITCODE
$taskVerifyText|Set-Content -LiteralPath (Join-Path $taskBuild 'verify-result.json') -Encoding utf8
if($taskVerifyExit-ne 0){throw "Readonly verifier failed; no installer/UAC/registration was invoked. See $taskBuild"}
$taskVerified=($taskVerifyText-join[Environment]::NewLine)|ConvertFrom-Json
if($taskVerified.mutated-or$taskVerified.registrationInvoked-or$taskVerified.brokerSha256-ne$taskBrokerHash-or$taskVerified.sourceSha256-ne$taskDllHash){throw 'Readonly verifier receipt mismatch'}
if((Get-BelkaHash $taskBroker)-ne$taskBrokerHash-or(Get-BelkaHash $taskDll)-ne$taskDllHash){throw 'Production native inputs changed during installer build; final artifact not published'}
$taskInputHashes=@(Get-ChildItem -LiteralPath $taskSource -File|Where-Object{$_.Extension-in'.cs','.manifest','.ps1'}|ForEach-Object{[ordered]@{name=$_.Name;sha256=Get-BelkaHash $_.FullName}})
$taskCommit=(& git -C $taskRoot rev-parse HEAD 2>$null)-join''
$taskManifest=[ordered]@{
 protocolVersion=1;installerName='BelkaAvatarCamCameraSetup.exe';installerSha256=Get-BelkaHash $taskExe;installerBytes=(Get-Item -LiteralPath $taskExe).Length;
 brokerName='BelkaAvatarCamBroker.exe';brokerSha256=$taskBrokerHash;brokerBytes=$taskBrokerBytes;
 sourceName='BelkaAvatarCamSource.dll';sourceSha256=$taskDllHash;sourceBytes=$taskDllBytes;
 platform='win32';architecture='x64';version='0.1.0-dev.5';installRoot='%ProgramFiles%\BelkaAvatarCam\native';
 buildProvenance=[ordered]@{builtAtUtc=[DateTime]::UtcNow.ToString('o');sourceCommit=$taskCommit;compiler=$taskCompiler;compilerVersion=(Get-Item -LiteralPath $taskCompiler).VersionInfo.FileVersion;compilerSha256=Get-BelkaHash $taskCompiler;sourceFiles=$taskInputHashes;buildDirectory=$taskBuild;verifierResult=$taskVerified;lifecycleMockResult=$taskLifecycleResult;staticAudit=$taskStatic;buildScriptSha256=Get-BelkaHash $PSCommandPath;installerExecuted=$false;uacInvoked=$false;registrationPerformed=$false;authenticode='unsigned; package manifest pins bytes'}
}
$taskManifestPath=Join-Path $taskBuild 'camera-installer-manifest.json'
[IO.File]::WriteAllText($taskManifestPath,($taskManifest|ConvertTo-Json -Depth 12)+[Environment]::NewLine,[Text.UTF8Encoding]::new($false))
if(!$NoPublish){
 [IO.Directory]::CreateDirectory($taskOutput)|Out-Null
 $taskArchive=Join-Path $taskRoot ('artifacts\local\native-windows\installer-previous\'+$taskStamp)
 foreach($taskName in @('BelkaAvatarCamCameraSetup.exe','camera-installer-manifest.json')){ $taskExisting=Join-Path $taskOutput $taskName; if(Test-Path -LiteralPath $taskExisting){[IO.Directory]::CreateDirectory($taskArchive)|Out-Null;Copy-Item -LiteralPath $taskExisting -Destination (Join-Path $taskArchive $taskName)} }
 Copy-Item -LiteralPath $taskExe -Destination (Join-Path $taskOutput 'BelkaAvatarCamCameraSetup.exe') -Force
 Copy-Item -LiteralPath $taskManifestPath -Destination (Join-Path $taskOutput 'camera-installer-manifest.json') -Force
}
$taskManifest|ConvertTo-Json -Depth 12
