import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { createHash,randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import {inspectMacOBSHosts,type MacOBSHostState} from './mac-obs-host.js';

/** Fixed official stable release, checked against GitHub asset digests and release checksums on 2026-12-04. */
export const OBS_VERSION = '33.0.3';
export const OBS_RELEASE_URL = 'https://github.com/obsproject/obs-studio/releases/tag/33.0.3';
export const OBS_SOURCE_URL = 'https://github.com/obsproject/obs-studio/releases/download/33.0.3/OBS-Studio-33.0.3-Sources.tar.gz';
interface OBSInstaller { readonly name: string; readonly size: number; readonly sha256: string; readonly url: string }
const base = 'https://github.com/obsproject/obs-studio/releases/download/33.0.3/';
export const OBS_INSTALLERS: Readonly<Record<string, OBSInstaller>> = {
  'win32-x64': { name: 'OBS-Studio-33.0.3-Windows-x64-Installer.exe', size: 193809816, sha256: '700be33c01468c2a1e43820bbcc49ba914f570f0f82250022bb680fba43b2a67', url: base + 'OBS-Studio-33.0.3-Windows-x64-Installer.exe' },
  'darwin-arm64': { name: 'OBS-Studio-33.0.3-macOS-Apple.dmg', size: 209590030, sha256: '92212873b6f84c54285203cac3f846590ac00dfad76b312cf266100ff5edf0c8', url: base + 'OBS-Studio-33.0.3-macOS-Apple.dmg' },
  'darwin-x64': { name: 'OBS-Studio-33.0.3-macOS-Intel.dmg', size: 221815078, sha256: '45269723d1265563524cb3d635fe090a0b0e1104e3a2eb02ee5355bd16742903', url: base + 'OBS-Studio-33.0.3-macOS-Intel.dmg' },
};
export interface OBSSetupSignature { readonly state: 'verified'; readonly method: 'Windows Authenticode' | 'macOS codesign + Gatekeeper'; readonly publisher: string }
export interface OBSSetupSnapshot extends MacOBSHostState {
  readonly state: 'not-downloaded' | 'checking' | 'downloading' | 'verifying' | 'ready' | 'installer-opened' | 'error' | 'unsupported';
  readonly platform: string;
  readonly arch: string;
  readonly version: string;
  readonly installerName: string | null;
  readonly receivedBytes: number;
  readonly totalBytes: number;
  readonly sha256: string | null;
  readonly signature: OBSSetupSignature | null;
  readonly obsDetected: boolean;
  /** Registration is passive evidence; actual device-open/frames still belong to the virtualcam helper. */
  readonly cameraRegistration: 'registered' | 'approval-required' | 'not-found' | 'unknown';
  readonly message: string;
  readonly diagnostic?: string;
}
export interface OBSSetupOptions { getWindow: () => BrowserWindow | null | undefined; registerIPC?:boolean; canChange?:()=>boolean; onProgress?:(snapshot:OBSSetupSnapshot)=>void }
export interface OBSInstallerService { inspect():Promise<OBSSetupSnapshot>;download():Promise<OBSSetupSnapshot>;launch():Promise<OBSSetupSnapshot>;cancel():Promise<void>;dispose():void }
const runFile = promisify(execFile);
const detail = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 2000);

async function noReparsePath(filename:string,missing=false):Promise<void>{const parent=path.dirname(filename);if(parent!==filename)await noReparsePath(parent,missing);try{if((await lstat(filename)).isSymbolicLink())throw new Error('設定下載路徑不可使用替代連結，請改用正常的資料位置。');}catch(error){if(!missing||(error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}

async function digestFile(filename: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename, { highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Does not install, activate, re-register or request camera permissions. */
async function detectOBS(): Promise<MacOBSHostState & Pick<OBSSetupSnapshot,'cameraRegistration'>> {
  if (process.platform === 'win32') {
    const folders = [process.env.ProgramFiles, process.env['ProgramW6432']].filter((folder): folder is string => Boolean(folder));
    const obsDetected = folders.some(folder => existsSync(path.join(folder, 'obs-studio', 'bin', '64bit', 'obs64.exe')));
    const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
    try {
      const { stdout } = await runFile(executable, ['query', 'HKCR\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}\\InprocServer32', '/ve', '/reg:64'], { windowsHide: true, timeout: 5000, maxBuffer: 16384, encoding: 'utf8' });
      const registered = /REG_(?:EXPAND_)?SZ\s+(.+)/.exec(stdout)?.[1]?.trim();
      return { obsDetected, supportedHost:false,hostVersion:null,extensionPresent:false,cameraRegistration: registered && existsSync(registered.replace(/^"|"$/g, '')) ? 'registered' : 'not-found' };
    } catch { return { obsDetected, supportedHost:false,hostVersion:null,extensionPresent:false,cameraRegistration: 'not-found' }; }
  }
  if (process.platform === 'darwin') {
    const {appPath:_appPath,...host}=await inspectMacOBSHosts(app.getPath('home'));
    try {
      const { stdout } = await runFile('/usr/bin/systemextensionsctl', ['list'], { timeout: 5000, maxBuffer: 65536, encoding: 'utf8' });
      const line = stdout.split('\n').find(value => value.includes('2MMRE5MTB8') && value.includes('com.obsproject.obs-studio.mac-camera-extension'));
      return { ...host,cameraRegistration: line?.includes('[activated enabled]') ? 'registered' : line ? 'approval-required' : 'not-found' };
    } catch { return { ...host,cameraRegistration: 'unknown' }; }
  }
  return {obsDetected:false,supportedHost:false,hostVersion:null,extensionPresent:false,cameraRegistration:'unknown'};
}

async function verifyPublisher(filename: string): Promise<OBSSetupSignature> {
  if (process.platform === 'win32') {
    const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    // The path is passed only via a process-local environment variable, never inserted into shell source.
    const script = "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$s=Get-AuthenticodeSignature -LiteralPath $env:BELKA_OBS_INSTALLER;[PSCustomObject]@{status=$s.Status.ToString();publisher=$s.SignerCertificate.Subject;thumbprint=$s.SignerCertificate.Thumbprint}|ConvertTo-Json -Compress";
    const { stdout } = await runFile(executable, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000, maxBuffer: 65536, encoding: 'utf8', env: { ...process.env, PSModulePath: path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'Modules'), BELKA_OBS_INSTALLER: filename } });
    const value: unknown = JSON.parse(stdout.trim().replace(/^\uFEFF/, ''));
    if (!value || typeof value !== 'object' || !('status' in value) || value.status !== 'Valid' || !('publisher' in value) || typeof value.publisher !== 'string' || !value.publisher.startsWith('CN="OBS Project, LLC",') || !('thumbprint' in value) || value.thumbprint !== '178EB178111547B52B3821A278653EEDC3E5B1F7') {
      throw new Error('Windows 無法確認 OBS 官方數位簽章，請檢查網路與系統時間後重試。');
    }
    return { state: 'verified', method: 'Windows Authenticode', publisher: value.publisher };
  }
  if (process.platform === 'darwin') {
    await runFile('/usr/bin/codesign', ['--verify', '--strict', '--verbose=2', filename], { timeout: 30000, maxBuffer: 65536, encoding: 'utf8' });
    const { stderr } = await runFile('/usr/bin/codesign', ['--display', '--verbose=4', filename], { timeout: 30000, maxBuffer: 65536, encoding: 'utf8' });
    const team = /^TeamIdentifier=(.+)$/m.exec(stderr)?.[1]?.trim();
    const publisher = /^Authority=(Developer ID Application:.+)$/m.exec(stderr)?.[1]?.trim();
    if (team !== '2MMRE5MTB8' || !publisher || !/(?:Wizards of OBS LLC|OBS Project, LLC)/.test(publisher)) throw new Error('Mac 無法確認 OBS 官方發行者，請重新下載或開啟官方支援說明。');
    await runFile('/usr/sbin/spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose=2', filename], { timeout: 60000, maxBuffer: 65536, encoding: 'utf8' });
    return { state: 'verified', method: 'macOS codesign + Gatekeeper', publisher };
  }
  throw new Error('請依 OBS 官方說明設定這台電腦。');
}

/** Register after app.whenReady(). Native actions accept no renderer-provided URL or filename. */
export function registerOBSSetup(options:OBSSetupOptions):OBSInstallerService {
  const {getWindow}=options;
  const installer = OBS_INSTALLERS[`${process.platform}-${process.arch}`];
  const folder = path.join(app.getPath('userData'), 'setup-downloads', `obs-${OBS_VERSION}`);
  const destination = installer ? path.join(folder, installer.name) : '';
  let snapshot: OBSSetupSnapshot = {
    state: installer ? 'not-downloaded' : 'unsupported', platform: process.platform, arch: process.arch, version: OBS_VERSION,
    installerName: installer?.name ?? null, receivedBytes: 0, totalBytes: installer?.size ?? 0, sha256: installer?.sha256 ?? null,
    signature: null, obsDetected: false,supportedHost:false,hostVersion:null,extensionPresent:false, cameraRegistration: 'unknown', message: installer ? '第一次使用需安裝 OBS 虛擬鏡頭元件。' : '請依 OBS 官方說明設定這台電腦。',
  };
  let active: Promise<OBSSetupSnapshot> | undefined;
  let inspection: Promise<OBSSetupSnapshot> | undefined;
  let controller: AbortController | undefined;
  let cachedFingerprint: string | undefined;
  let disposed = false;
  const fromMain = (event: IpcMainInvokeEvent): void => {
    const win = getWindow();
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame?.url.startsWith('belka://app/') !== true) throw new Error('無效的設定操作來源。');
  };
  const publish = (value: Partial<OBSSetupSnapshot>): OBSSetupSnapshot => {
    snapshot = { ...snapshot, ...value };
    const win = getWindow();
    if(!disposed){if(options.onProgress)options.onProgress(snapshot);else if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('setup:progress',snapshot);}
    return snapshot;
  };
  const verifyFile = async (): Promise<OBSSetupSignature | null> => {
    if (!installer) return null;
    await noReparsePath(destination,true);
    let file;
    try { file = await lstat(destination); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
    if (!file.isFile() || file.isSymbolicLink() || file.size !== installer.size) return null;
    if (await digestFile(destination) !== installer.sha256) return null;
    return verifyPublisher(destination);
  };
  const inspect = async (): Promise<OBSSetupSnapshot> => {
    if (!installer || active) return snapshot;
    const found = await detectOBS();
    let fingerprint: string | undefined;
    try { const file = await lstat(destination); fingerprint = `${file.size}:${file.mtimeMs}`; } catch { /* No cached installer. */ }
    if (fingerprint && fingerprint === cachedFingerprint && snapshot.signature !== null) return publish(found);
    const signature = await verifyFile();
    if (signature) {
      const file = await lstat(destination); cachedFingerprint = `${file.size}:${file.mtimeMs}`;
      return publish({ ...found, state: 'ready', receivedBytes: installer.size, signature, message: 'OBS 官方安裝檔已核對完成，可開啟安裝程式。' });
    }
    cachedFingerprint = undefined;
    return publish({ ...found, state: 'not-downloaded', receivedBytes: 0, signature: null, message: found.cameraRegistration === 'registered' ? '已找到虛擬鏡頭登記，可回到預覽測試輸出。' : found.cameraRegistration === 'approval-required' ? '請依 macOS 提示核准 OBS Camera Extension，再回來重新檢查。' : '第一次使用需安裝 OBS 虛擬鏡頭元件。' });
  };
  const getStatus = (): Promise<OBSSetupSnapshot> => {
    if (active) return Promise.resolve(snapshot);
    inspection ??= inspect().catch(error => publish({ state: 'error', message: '無法確認元件狀態，請重試或查看診斷資訊。', diagnostic: detail(error) })).finally(() => { inspection = undefined; });
    return inspection;
  };
  const performDownload = async (): Promise<OBSSetupSnapshot> => {
    if (!installer) throw new Error('請從 OBS 官方網站選擇適用於這台電腦的安裝檔。');
    const signature = await verifyFile();
    if (signature) return publish({ state: 'ready', signature, receivedBytes: installer.size, message: 'OBS 官方安裝檔已核對完成，可開啟安裝程式。' });
    await noReparsePath(folder,true);await mkdir(folder, { recursive: true });await noReparsePath(folder);
    const pending = destination + '.partial-'+randomUUID();let ownsPending=false;
    controller = new AbortController();
    const timer = setTimeout(() => controller?.abort(new Error('下載逾時，請檢查網路後重試。')), 10 * 60 * 1000);
    try {
      publish({ state: 'downloading', receivedBytes: 0, signature: null, message: `正在下載 OBS ${OBS_VERSION} 官方安裝檔…` });
      const response = await fetch(installer.url, { signal: controller.signal, redirect: 'follow' });
      const finalURL = new URL(response.url);
      if (!response.ok || !response.body || finalURL.protocol !== 'https:' || (finalURL.hostname !== 'github.com' && !finalURL.hostname.endsWith('.githubusercontent.com'))) throw new Error(`官方下載失敗：HTTP ${response.status}`);
      const length = response.headers.get('content-length');
      if (length !== null && Number(length) !== installer.size) throw new Error('安裝檔大小與官方固定版本不符。');
      await noReparsePath(pending,true);const file = await open(pending, 'wx', 0o600);ownsPending=true;
      const hash = createHash('sha256'); let received = 0, lastProgressAt = 0;
      try {
        for await (const chunk of response.body) {
          if (controller.signal.aborted) throw new Error('下載已取消。');
          received += chunk.byteLength;
          if (received > installer.size) throw new Error('安裝檔超過官方固定大小，已停止下載。');
          hash.update(chunk);
          let offset = 0;
          while (offset < chunk.byteLength) { const result = await file.write(chunk, offset, chunk.byteLength - offset); if (result.bytesWritten === 0) throw new Error('無法寫入安裝檔，請檢查可用空間。'); offset += result.bytesWritten; }
          if (Date.now() - lastProgressAt >= 200) { publish({ receivedBytes: received }); lastProgressAt = Date.now(); }
        }
        await file.sync();
      } finally { await file.close(); }
      if (received !== installer.size || hash.digest('hex') !== installer.sha256) throw new Error('安裝檔完整性檢查失敗，請重新下載。');
      publish({ state: 'verifying', receivedBytes: received, message: '正在核對 OBS 官方數位簽章…' });
      const publisher = await verifyPublisher(pending);
      if(controller.signal.aborted)throw new Error('下載已取消。');
      // Preserve an existing rejected cache for diagnosis instead of treating it as a verified installer.
      if (existsSync(destination)) await rename(destination, `${destination}.rejected-${Date.now()}`);
      await rename(pending, destination);ownsPending=false;
      const finished = await lstat(destination); cachedFingerprint = `${finished.size}:${finished.mtimeMs}`;
      return publish({ state: 'ready', signature: publisher, message: 'OBS 官方安裝檔與發行者已核對完成，可開啟安裝程式。' });
    } finally { clearTimeout(timer); controller?.abort(); controller = undefined;if(ownsPending){await noReparsePath(pending,true);await rm(pending,{force:true});} }
  };
  const download = (): Promise<OBSSetupSnapshot> => {
    if(options.canChange?.()===false)return Promise.reject(new Error('請先停止鏡頭輸出，再下載或開啟設定。'));
    active ??= performDownload().catch(error => {
      publish({ state: 'error', signature: null, message: '下載或驗證失敗，請按重試；仍無法完成時可查看診斷資訊。', diagnostic: detail(error) });
      throw error;
    }).finally(() => { active = undefined; });
    return active;
  };
  const launch=async():Promise<OBSSetupSnapshot>=>{
    if(options.canChange?.()===false)throw new Error('請先停止鏡頭輸出，再開啟安裝程式。');
    if(active)throw new Error('請先等候安裝檔下載與驗證完成。');
    const signature=await verifyFile();if(!signature)throw new Error('請先下載並驗證 OBS 官方安裝檔。');
    const result=await shell.openPath(destination);if(result){publish({state:'error',message:'無法開啟安裝程式，請重試或查看診斷資訊。',diagnostic:result});throw new Error('無法開啟 OBS 官方安裝程式，請重試。');}
    return publish({state:'installer-opened',signature,message:process.platform==='darwin'?'已開啟官方磁碟映像，請將 OBS 拖入應用程式，完成後回來重新檢查。':'已開啟官方 OBS 安裝程式，請由本人完成安裝與系統授權，再回來重新檢查。'});
  };
  if(options.registerIPC!==false){
    ipcMain.handle('setup:status',async event=>{fromMain(event);return getStatus();});
    ipcMain.handle('setup:download',async event=>{fromMain(event);return download();});
    ipcMain.handle('setup:launch',async event=>{fromMain(event);return launch();});
  }
  const abort = (): void => { controller?.abort(new Error('程式正在關閉，下載已取消。')); };
  app.on('before-quit', abort);
  return {inspect:getStatus,download,launch,cancel:async()=>{abort();await active?.catch(()=>{});},dispose:()=>{disposed=true;abort();app.removeListener('before-quit',abort);if(options.registerIPC!==false)for(const channel of ['setup:status','setup:download','setup:launch'])ipcMain.removeHandler(channel);}};
}