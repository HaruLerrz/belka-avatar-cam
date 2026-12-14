param(
 [Parameter(Mandatory=$true)][string]$Installer,
 [Parameter(Mandatory=$true)][string]$Verifier,
 [Parameter(Mandatory=$true)][string]$BrokerSha256,
 [Parameter(Mandatory=$true)][string]$SourceSha256,
 [Parameter(Mandatory=$true)][long]$BrokerBytes,
 [Parameter(Mandatory=$true)][long]$SourceBytes
)
$ErrorActionPreference='Stop'
# Neither target entry point is executed. Run with Windows PowerShell (.NET Framework).
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class BelkaManifestResource {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr LoadLibraryEx(string path,IntPtr reserved,uint flags);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool FreeLibrary(IntPtr module);
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr FindResource(IntPtr module,IntPtr name,IntPtr type);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint SizeofResource(IntPtr module,IntPtr resource);
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr LoadResource(IntPtr module,IntPtr resource);
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr LockResource(IntPtr resource);
 public static string Read(string path) {
  // AS_DATAFILE | AS_IMAGE_RESOURCE: no DllMain, CLR startup or application code.
  IntPtr module=LoadLibraryEx(path,IntPtr.Zero,0x22); if(module==IntPtr.Zero)throw new Win32Exception();
  try { IntPtr resource=FindResource(module,new IntPtr(1),new IntPtr(24)); if(resource==IntPtr.Zero)throw new Win32Exception(); uint length=SizeofResource(module,resource); if(length<1||length>65536)throw new Exception("Invalid bounded executable manifest"); IntPtr data=LockResource(LoadResource(module,resource)); if(data==IntPtr.Zero)throw new Win32Exception(); byte[] bytes=new byte[length]; Marshal.Copy(data,bytes,0,bytes.Length); return Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF').TrimEnd('\0'); }
  finally { FreeLibrary(module); }
 }
}
'@
function Assert-BelkaManifest([string]$Path,[string]$Level){
 [xml]$taskXml=[BelkaManifestResource]::Read([IO.Path]::GetFullPath($Path))
 $taskNode=$taskXml.SelectSingleNode('//*[local-name()="requestedExecutionLevel"]')
 if($null -eq $taskNode -or $taskNode.level -ne $Level -or $taskNode.uiAccess -ne 'false'){throw "Unexpected execution level in $Path"}
 $taskIdentity=$taskXml.SelectSingleNode('/*[local-name()="assembly"]/*[local-name()="assemblyIdentity"]')
 if($taskIdentity.processorArchitecture -ne 'amd64'){throw 'Expected amd64 embedded application manifest'}
 return $taskXml.OuterXml
}
function Get-BelkaResources([string]$Path){
 $taskAssembly=[Reflection.Assembly]::ReflectionOnlyLoadFrom([IO.Path]::GetFullPath($Path))
 $taskNames=@($taskAssembly.GetManifestResourceNames() | Sort-Object)
 if(($taskNames -join ',') -ne 'BelkaAvatarCam.Embedded.Broker,BelkaAvatarCam.Embedded.Source'){throw 'Unexpected embedded payload resource set'}
 $taskReceipts=@()
 foreach($taskName in $taskNames){
  $taskStream=$taskAssembly.GetManifestResourceStream($taskName)
  try{
   $taskSha=[Security.Cryptography.SHA256]::Create()
   try{$taskDigest=([BitConverter]::ToString($taskSha.ComputeHash($taskStream))).Replace('-','').ToLowerInvariant()}finally{$taskSha.Dispose()}
   $taskIsBroker=$taskName -eq 'BelkaAvatarCam.Embedded.Broker'
   $taskExpected=if($taskIsBroker){$BrokerSha256}else{$SourceSha256}
   $taskLength=if($taskIsBroker){$BrokerBytes}else{$SourceBytes}
   if($taskDigest -ne $taskExpected -or $taskStream.Length -ne $taskLength){throw 'Static embedded payload digest/size mismatch'}
   $taskReceipts+=@{name=$taskName;sha256=$taskDigest;bytes=$taskStream.Length}
  }finally{$taskStream.Dispose()}
 }
 return @{assembly=$taskAssembly;resources=$taskReceipts}
}
$taskMainManifest=Assert-BelkaManifest $Installer 'requireAdministrator'
$taskVerifyManifest=Assert-BelkaManifest $Verifier 'asInvoker'
$taskMain=Get-BelkaResources $Installer
$taskVerifier=Get-BelkaResources $Verifier
foreach($taskType in @('Installer','SetupForm','InstallationLock','CameraManagement','CameraManagement+NativeRemovalHost','CameraRemovalTransaction','LifecycleSelfTest')){
 if($null -ne $taskVerifier.assembly.GetType('BelkaAvatarCam.CameraSetup.'+$taskType,$false)){throw "Noninstalling verifier contains forbidden type $taskType"}
}
if(@($taskVerifier.assembly.GetReferencedAssemblies() | Where-Object{$_.Name -eq 'System.Windows.Forms'}).Count -ne 0){throw 'Verifier unexpectedly references installer UI assembly'}
@{mode='static-resource-reflection-only';installerExecuted=$false;uacInvoked=$false;registrationInvoked=$false;installerExecutionLevel='requireAdministrator';verifierExecutionLevel='asInvoker';architecture='amd64';installerResources=$taskMain.resources;verifierResources=$taskVerifier.resources;verifierInstallerTypesAbsent=$true;installerManifest=$taskMainManifest;verifierManifest=$taskVerifyManifest}|ConvertTo-Json -Depth 8 -Compress
