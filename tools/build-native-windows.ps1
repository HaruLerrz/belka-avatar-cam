param([string]$OutputDirectory = '')
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (!$OutputDirectory) { $OutputDirectory = Join-Path $taskRoot 'artifacts\local\native-windows\bin' }
$taskOut = [IO.Path]::GetFullPath($OutputDirectory)
$taskWork = Join-Path $taskRoot 'artifacts\local\native-windows'
$taskCache = Join-Path $taskWork 'packages'
$taskObjects = Join-Path $taskWork 'obj'
foreach ($taskDir in @($taskOut,$taskCache,$taskObjects)) { [IO.Directory]::CreateDirectory($taskDir) | Out-Null }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskPackages = @(
 @{id='microsoft.windows.cppwinrt';version='3.0.260520.1';sha256='D22E2E26133D63217AE26E91B1685FB024B03A508A78AF645F8347A3126C8435'},
 @{id='microsoft.windows.implementationlibrary';version='1.0.260126.7';sha256='7D67BC71DD0EDC342DB44EA0334AC9B6A1776514F81694B0B5B3C7AC9D608E42'}
)
foreach($taskPackage in $taskPackages) {
 $taskName = "$($taskPackage.id).$($taskPackage.version)"
 $taskArchive = Join-Path $taskCache "$taskName.nupkg"
 if (!(Test-Path -LiteralPath $taskArchive)) {
  Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/$($taskPackage.id)/$($taskPackage.version)/$taskName.nupkg" -OutFile $taskArchive
 }
 if ((Get-FileHash -LiteralPath $taskArchive -Algorithm SHA256).Hash -ne $taskPackage.sha256) { throw "Dependency checksum mismatch: $taskName" }
 $taskDestination = Join-Path $taskCache $taskName
 if (!(Test-Path -LiteralPath $taskDestination)) { [IO.Compression.ZipFile]::ExtractToDirectory($taskArchive,$taskDestination) }
}
$taskGenerated = Join-Path $taskWork 'generated'
$taskCppWinRT = Join-Path $taskCache 'microsoft.windows.cppwinrt.3.0.260520.1\bin\cppwinrt.exe'
& $taskCppWinRT -base -output $taskGenerated
if ($LASTEXITCODE -ne 0) { throw 'C++/WinRT base header generation failed' }
$taskVswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$taskVS = & $taskVswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$taskVS) { throw 'Visual Studio C++ Build Tools are required' }
$taskVcvars = Join-Path $taskVS 'VC\Auxiliary\Build\vcvarsall.bat'
$taskWil = Join-Path $taskCache 'microsoft.windows.implementationlibrary.1.0.260126.7\include'
$taskSource = Join-Path $taskRoot 'native\windows\media-source'
$taskCommon = @('/nologo','/std:c++17','/EHsc','/O2','/MT','/W3','/utf-8','/permissive-','/DUNICODE','/D_UNICODE','/D_WIN32_WINNT=0x0A00','/DNTDDI_VERSION=0x0A00000B',"/I`"$taskGenerated`"","/I`"$taskWil`"","/I`"$taskSource`"")
$taskStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
function Invoke-BelkaCompile([string]$Name,[string[]]$Arguments) {
 $taskRsp = Join-Path $taskWork "$Name.rsp"
 [IO.File]::WriteAllText($taskRsp,($Arguments -join " "),[Text.UTF8Encoding]::new($false))
 $taskLog = Join-Path $taskWork "$Name-$taskStamp.log"
 $taskCommand = "call `"$taskVcvars`" x64 10.0.26100.0 >nul && cl.exe @`"$taskRsp`""
 & cmd.exe /d /c $taskCommand 2>&1 | Tee-Object -FilePath $taskLog
 if ($LASTEXITCODE -ne 0) { throw "Native build failed; retained log: $taskLog" }
}
$taskDllSources = @('SimpleMediaSource.cpp','SimpleMediaStream.cpp','SimpleFrameGenerator.cpp','VirtualCameraMediaSourceActivate.cpp','winrtCommon.cpp','dllmain.cpp') | ForEach-Object { "`"$(Join-Path $taskSource $_)`"" }
$taskDllArgs = $taskCommon + @('/LD',"/Fe`"$(Join-Path $taskOut 'BelkaAvatarCamSource.dll')`"","/Fo`"$taskObjects/`"") + $taskDllSources + @('/link',"/OUT:`"$(Join-Path $taskOut 'BelkaAvatarCamSource.dll')`"","/DEF:`"$(Join-Path $taskSource 'VirtualCameraMediaSource.def')`"","/IMPLIB:`"$(Join-Path $taskOut 'BelkaAvatarCamSource.lib')`"",'ole32.lib','advapi32.lib','mfplat.lib','mf.lib','mfuuid.lib','mfsensorgroup.lib','windowsapp.lib','shell32.lib','advapi32.lib')
Invoke-BelkaCompile 'source' $taskDllArgs
$taskTestArgs = @($taskDllArgs | ForEach-Object { $_.Replace('BelkaAvatarCamSource.dll','BelkaAvatarCamSource.Test.dll') })
$taskTestArgs = @('/DBELKA_TEST_BUILD') + $taskTestArgs
Invoke-BelkaCompile 'source-test' $taskTestArgs
$taskBroker = Join-Path $taskRoot 'native\windows\broker.cpp'
if (!(Test-Path -LiteralPath $taskBroker)) { throw 'broker.cpp is not ready' }
$taskBrokerArgs = $taskCommon + @("/Fo`"$taskObjects\broker.obj`"","`"$taskBroker`"",'/link',"/OUT:`"$(Join-Path $taskOut 'BelkaAvatarCamBroker.exe')`"",'ole32.lib','advapi32.lib','shell32.lib','mfplat.lib','mfuuid.lib')
Invoke-BelkaCompile 'broker' $taskBrokerArgs
$taskSmoke = Join-Path $taskRoot 'native\windows\tests\source-smoke.cpp'
if (Test-Path -LiteralPath $taskSmoke) {
 $taskSmokeArgs = $taskCommon + @("/Fo`"$taskObjects\source-smoke.obj`"","`"$taskSmoke`"",'/link',"/OUT:`"$(Join-Path $taskOut 'BelkaNativeSourceSmoke.exe')`"",'ole32.lib','mfplat.lib','mf.lib','mfuuid.lib','windowsapp.lib','shell32.lib','advapi32.lib')
 Invoke-BelkaCompile 'source-smoke' $taskSmokeArgs
}
$taskReceipt = [ordered]@{
 schemaVersion=1; builtAtUtc=[DateTime]::UtcNow.ToString('o'); configuration='Release x64 /MT'; sdk='10.0.26100.0';
 compilerInstallation=$taskVS; dependencies=$taskPackages; noRegistrationPerformed=$true;
 binaries=@(Get-ChildItem -LiteralPath $taskOut -File | Where-Object {$_.Extension -in '.dll','.exe'} | ForEach-Object {
  [ordered]@{name=$_.Name;bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}
 })
}
$taskReceipt | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $taskWork "build-$taskStamp.json") -Encoding utf8
$taskReceipt | ConvertTo-Json -Depth 6
