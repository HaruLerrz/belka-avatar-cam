# Generated packages bind this template to a fixed manifest SHA-256.
[CmdletBinding()]
param(
  [switch]$SelfTest,
  [string]$TestRoot,
  [ValidateSet('update', 'idempotent', 'reject-baseline', 'reject-extra', 'reject-payload', 'rollback', 'running', 'reparse')]
  [string]$TestScenario = 'update'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$script:ExpectedManifestSha256 = '__BELKA_MANIFEST_SHA256__'
$script:Revision = 'import-preview-shortcuts-v1'
$script:Manifest = $null
$script:TestActive = $false

function Assert-SafeRelative([string]$Relative) {
  if ([string]::IsNullOrWhiteSpace($Relative) -or $Relative.Length -gt 180 -or $Relative.Contains('\') -or $Relative -match '[<>:"|?*\x00-\x1f]' -or [IO.Path]::IsPathRooted($Relative)) { throw '更新包包含不安全路徑。' }
  foreach ($part in $Relative.Split('/')) {
    if ($part -eq '' -or $part -eq '.' -or $part -eq '..' -or $part -match '[. ]$' -or $part -match '^(?i:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)') { throw '更新包包含不安全路徑。' }
  }
  if ($Relative -ne 'package.json' -and -not $Relative.StartsWith('dist/', [StringComparison]::Ordinal)) { throw '更新範圍只允許 dist 與 package.json。' }
}
function Assert-NormalPath([string]$Path) {
  $full = [IO.Path]::GetFullPath($Path)
  if ($full -notmatch '^[A-Za-z]:\\' -or $full.StartsWith('\\')) { throw '請選擇本機磁碟上的程式資料夾。' }
  $cursor = [IO.Path]::GetPathRoot($full)
  foreach ($part in $full.Substring($cursor.Length).Split('\')) {
    if ($part -eq '') { continue }
    $cursor = [IO.Path]::Combine($cursor, $part)
    if (Test-Path -LiteralPath $cursor) {
      $item = Get-Item -LiteralPath $cursor -Force
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw '為保護資料，更新器不接受捷徑、junction 或其他重新解析路徑。' }
    }
  }
  return $full
}
function Get-Sha([string]$Path) {
  $hasher = [Security.Cryptography.SHA256]::Create()
  $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
  try { return ([BitConverter]::ToString($hasher.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
  finally { $stream.Dispose(); $hasher.Dispose() }
}
function Get-AppFiles([string]$Root) {
  $base = Assert-NormalPath $Root
  if (-not [IO.Directory]::Exists($base)) { throw '找不到應用程式資料夾。' }
  $pending = New-Object 'System.Collections.Generic.Queue[string]'
  $result = New-Object 'System.Collections.Generic.List[object]'
  $pending.Enqueue($base)
  while ($pending.Count -gt 0) {
    $directory = $pending.Dequeue()
    foreach ($item in @(Get-ChildItem -LiteralPath $directory -Force)) {
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw '應用程式包含重新解析點，已停止更新。' }
      $relative = $item.FullName.Substring($base.Length + 1).Replace('\', '/')
      if ($item.PSIsContainer) {
        if ($relative -ne 'dist' -and -not $relative.StartsWith('dist/', [StringComparison]::Ordinal)) { throw '應用程式含未知資料夾，已保留原樣並停止更新。' }
        Assert-SafeRelative ($relative + '/__directory_check__')
        $pending.Enqueue($item.FullName)
      } else {
        Assert-SafeRelative $relative
        if ($item.Length -gt 67108864 -or $result.Count -ge 2048) { throw '應用程式超過允許的更新大小。' }
        $result.Add([pscustomobject]@{ path = $relative; bytes = [long]$item.Length; sha256 = (Get-Sha $item.FullName) })
      }
    }
  }
  return $result.ToArray()
}
function Assert-AppFiles([string]$Root, $Expected) {
  $entries = @($Expected)
  if ($entries.Count -lt 4 -or $entries.Count -gt 2048) { throw '更新清單檔案數量不正確。' }
  $declared = New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::OrdinalIgnoreCase)
  [long]$total = 0
  foreach ($file in $entries) {
    Assert-SafeRelative ([string]$file.path)
    if ($file.sha256 -notmatch '^[0-9a-f]{64}$' -or $file.bytes -lt 0 -or $file.bytes -gt 67108864 -or $declared.ContainsKey($file.path)) { throw '更新清單包含重複或不合法檔案。' }
    $declared.Add($file.path, $file)
    $total += [long]$file.bytes
  }
  if ($total -gt 134217728) { throw '更新清單超過允許的展開大小。' }
  foreach ($required in @('package.json', 'dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js')) {
    if (-not $declared.ContainsKey($required)) { throw '更新清單缺少必要程式檔案。' }
  }
  $actual = @(Get-AppFiles $Root)
  if ($actual.Count -ne $entries.Count) { throw '程式檔案與允許的版本不符；包含未知、缺少或已修改的檔案。原檔保持不變。' }
  foreach ($file in $actual) {
    if (-not $declared.ContainsKey($file.path)) { throw '程式包含未知檔案，已停止更新。' }
    $expectedFile = $declared[$file.path]
    if ($file.bytes -ne [long]$expectedFile.bytes -or $file.sha256 -cne [string]$expectedFile.sha256) { throw ('檔案驗證失敗：' + $file.path + '。請確認選到原本的 dev.3 程式，或重新解壓更新包。') }
  }
}
function Read-AppMetadata([string]$Root) {
  $file = [IO.Path]::Combine($Root, 'package.json')
  if (-not [IO.File]::Exists($file) -or (Get-Item -LiteralPath $file).Length -gt 16384) { throw '缺少有效的程式版本資料。' }
  $meta = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($meta.name -cne 'belka-avatar-cam' -or $meta.version -cne '0.1.0-dev.3' -or $meta.main -cne 'dist/main.cjs' -or $meta.private -ne $true) { throw '此更新只適用 Belka Avatar Cam 0.1.0-dev.3 Windows 版。' }
  return $meta
}
function Assert-NotRunning([string]$Exe) {
  if ($script:TestActive) {
    if ($TestScenario -eq 'running') { throw 'Belka Avatar Cam 仍在執行。請先關閉程式，再重新執行這個更新器。' }
    return
  }
  $processes = @(Get-Process -Name 'Belka Avatar Cam' -ErrorAction SilentlyContinue)
  foreach ($process in $processes) {
    try { $runningPath = $process.Path } catch { throw '無法確認程式是否已關閉。請關閉所有 Belka Avatar Cam 視窗後重試。' }
    if ([string]::IsNullOrWhiteSpace($runningPath)) { throw '無法確認程式是否已關閉。請關閉所有 Belka Avatar Cam 視窗後重試。' }
    if ([string]::Equals([IO.Path]::GetFullPath($runningPath), $Exe, [StringComparison]::OrdinalIgnoreCase)) { throw 'Belka Avatar Cam 仍在執行。請先關閉程式，再重新執行這個更新器。' }
  }
}
function Invoke-AppUpdate([string]$SelectedExe, [bool]$FaultAfterBackup = $false) {
  $exe = Assert-NormalPath $SelectedExe
  if ([IO.Path]::GetFileName($exe) -cne 'Belka Avatar Cam.exe' -or -not [IO.File]::Exists($exe)) { throw '請選擇 Belka Avatar Cam.exe 或含有它的資料夾。' }
  $installRoot = [IO.Path]::GetDirectoryName($exe)
  $resources = Assert-NormalPath ([IO.Path]::Combine($installRoot, 'resources'))
  $app = Assert-NormalPath ([IO.Path]::Combine($resources, 'app'))
  if ([IO.File]::Exists([IO.Path]::Combine($resources, 'app.asar'))) { throw '此程式的封裝格式與更新包不符。' }
  $pathHash = [Security.Cryptography.SHA256]::Create()
  try { $mutexKey = ([BitConverter]::ToString($pathHash.ComputeHash([Text.Encoding]::UTF8.GetBytes($app.ToLowerInvariant())))).Replace('-', '') } finally { $pathHash.Dispose() }
  $mutex = New-Object Threading.Mutex($false, ('Local\BelkaDesktopUiUpdate-' + $mutexKey))
  $ownsMutex = $false
  try {
    try { $ownsMutex = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
    if (-not $ownsMutex) { throw '另一個更新器正在處理這個程式。請等待完成後重試。' }
    Assert-NotRunning $exe
    $meta = Read-AppMetadata $app
    $revisionProperty = $meta.PSObject.Properties['belkaUiRevision']
    if ($null -ne $revisionProperty -and $meta.belkaUiRevision -ceq $script:Revision) {
      Assert-AppFiles $app $script:Manifest.updated
      return [pscustomobject]@{ status = 'already-current'; app = $app; message = '已是這次 Windows 介面修正版，不需要重複更新。' }
    }
    Assert-AppFiles $app $script:Manifest.baseline
    $payload = Assert-NormalPath ([IO.Path]::Combine($PSScriptRoot, 'payload'))
    Assert-AppFiles $payload $script:Manifest.updated
    $newMeta = Read-AppMetadata $payload
    if ($newMeta.belkaUiRevision -cne $script:Revision) { throw '更新包的介面版本不正確。' }
    $suffix = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ') + '-' + [Guid]::NewGuid().ToString('N')
    $stage = [IO.Path]::Combine($resources, ('app.belka-ui-stage-' + $suffix))
    $backup = [IO.Path]::Combine($resources, ('app.belka-ui-backup-' + $suffix))
    $failed = [IO.Path]::Combine($resources, ('app.belka-ui-failed-' + $suffix))
    if ([IO.Directory]::Exists($stage) -or [IO.Directory]::Exists($backup) -or [IO.Directory]::Exists($failed)) { throw '更新暫存路徑已存在，請重試。' }
    [void][IO.Directory]::CreateDirectory($stage)
    $originalMoved = $false
    $installed = $false
    try {
      foreach ($file in @($script:Manifest.updated)) {
        $target = [IO.Path]::Combine($stage, $file.path.Replace('/', '\'))
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        [IO.File]::Copy([IO.Path]::Combine($payload, $file.path.Replace('/', '\')), $target, $false)
      }
      Assert-AppFiles $stage $script:Manifest.updated
      Assert-NotRunning $exe
      [void](Assert-NormalPath $app)
      Assert-AppFiles $app $script:Manifest.baseline
      [IO.Directory]::Move($app, $backup)
      $originalMoved = $true
      if ($FaultAfterBackup -and $script:TestActive) { throw 'SELF_TEST_FAULT_AFTER_BACKUP' }
      [IO.Directory]::Move($stage, $app)
      $installed = $true
      Assert-AppFiles $app $script:Manifest.updated
      return [pscustomobject]@{ status = 'updated'; app = $app; backup = $backup; message = 'Windows 介面更新完成。請自行開啟原本的 Belka Avatar Cam.exe。此更新只適用於 Windows。' }
    } catch {
      $failure = $_.Exception.Message
      if ($originalMoved) {
        try {
          if ($installed -and [IO.Directory]::Exists($app)) {
            [void](Assert-NormalPath $app)
            [IO.Directory]::Move($app, $failed)
          }
          if ([IO.Directory]::Exists($app) -or -not [IO.Directory]::Exists($backup)) { throw '無法安全放回備份；原檔備份已保留。' }
          [IO.Directory]::Move($backup, $app)
          Assert-AppFiles $app $script:Manifest.baseline
        } catch { throw ($failure + "`n自動回復未完成：" + $_.Exception.Message + "`n備份位置：" + $backup + "`n暫存位置：" + $stage) }
      }
      throw ($failure + "`n更新未完成；原程式已保留或回復。暫存位置：" + $stage)
    }
  } finally {
    if ($ownsMutex) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
  }
}
function Select-AppExe {
  Add-Type -AssemblyName System.Windows.Forms
  $form = New-Object Windows.Forms.Form
  $form.Text = 'Belka Avatar Cam：Windows 介面更新'
  $form.Width = 530; $form.Height = 210; $form.StartPosition = 'CenterScreen'
  $form.FormBorderStyle = 'FixedDialog'; $form.MaximizeBox = $false; $form.MinimizeBox = $false
  $form.Tag = $null
  $label = New-Object Windows.Forms.Label
  $label.Text = "請先關閉 Belka Avatar Cam，再選擇原本的程式。`n這次只更新 Windows 介面，保留模型、鏡頭元件及個人素材。"
  $label.Left = 18; $label.Top = 20; $label.Width = 480; $label.Height = 60
  $fileButton = New-Object Windows.Forms.Button
  $fileButton.Text = '選擇程式 (.exe)'; $fileButton.Left = 18; $fileButton.Top = 95; $fileButton.Width = 210; $fileButton.Height = 36
  $folderButton = New-Object Windows.Forms.Button
  $folderButton.Text = '選擇程式資料夾'; $folderButton.Left = 248; $folderButton.Top = 95; $folderButton.Width = 240; $folderButton.Height = 36
  $fileButton.Add_Click({
    $dialog = New-Object Windows.Forms.OpenFileDialog
    try {
      $dialog.Filter = 'Belka Avatar Cam.exe|Belka Avatar Cam.exe'
      $dialog.Title = '選擇原本的 Belka Avatar Cam.exe'
      if ($dialog.ShowDialog($form) -eq [Windows.Forms.DialogResult]::OK) { $form.Tag = $dialog.FileName; $form.Close() }
    } finally { $dialog.Dispose() }
  })
  $folderButton.Add_Click({
    $dialog = New-Object Windows.Forms.FolderBrowserDialog
    try {
      $dialog.Description = '選擇含有 Belka Avatar Cam.exe 的資料夾'
      $dialog.ShowNewFolderButton = $false
      if ($dialog.ShowDialog($form) -eq [Windows.Forms.DialogResult]::OK) { $form.Tag = [IO.Path]::Combine($dialog.SelectedPath, 'Belka Avatar Cam.exe'); $form.Close() }
    } finally { $dialog.Dispose() }
  })
  $form.Controls.AddRange(@($label, $fileButton, $folderButton))
  try { [void]$form.ShowDialog(); return $form.Tag } finally { $form.Dispose() }
}
try {
  $manifestPath = Assert-NormalPath ([IO.Path]::Combine($PSScriptRoot, 'update-manifest.json'))
  if ((Get-Item -LiteralPath $manifestPath).Length -gt 2097152 -or (Get-Sha $manifestPath) -cne $script:ExpectedManifestSha256) { throw '更新包清單驗證失敗，請重新取得完整更新包。' }
  $script:Manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($script:Manifest.schemaVersion -ne 1 -or $script:Manifest.product -cne 'belka-avatar-cam' -or $script:Manifest.version -cne '0.1.0-dev.3' -or $script:Manifest.target -cne 'win32-x64' -or $script:Manifest.uiRevision -cne $script:Revision) { throw '更新包版本或平台不相符。' }
  if ($SelfTest) {
    if ($script:Manifest.selfTestFixture -ne $true) { throw 'Self-test refuses production packages.' }
    $testBase = [IO.Path]::GetFullPath($TestRoot)
    $allowedTemp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if (-not $testBase.StartsWith($allowedTemp, [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($testBase) -notlike 'BelkaUiUpdaterSelfTest-*') { throw 'Self-test only accepts its dedicated temporary fixture.' }
    [void](Assert-NormalPath $testBase)
    $script:TestActive = $true
    $result = Invoke-AppUpdate ([IO.Path]::Combine($testBase, 'install\Belka Avatar Cam.exe')) ($TestScenario -eq 'rollback')
    $result | ConvertTo-Json -Compress
  } else {
    if ($script:Manifest.selfTestFixture -ne $false) { throw '測試資料不能更新正式程式。' }
    $selected = Select-AppExe
    if ($null -eq $selected) { Write-Output '已取消；沒有修改程式。'; exit 0 }
    $result = Invoke-AppUpdate $selected
    Write-Output $result.message
    $message = $result.message
    if ($result.PSObject.Properties['backup']) { $message += "`n`n舊版備份：" + $result.backup }
    [void][Windows.Forms.MessageBox]::Show($message, 'Belka Avatar Cam', 'OK', 'Information')
  }
  exit 0
} catch {
  if ($SelfTest) { [pscustomobject]@{ status = 'error'; message = $_.Exception.Message } | ConvertTo-Json -Compress }
  else {
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Belka Avatar Cam 更新未完成', 'OK', 'Error')
    [Console]::Error.WriteLine($_.Exception.Message)
  }
  exit 1
}
