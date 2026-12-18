import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import { inspectWindowsCamera, nativeFilesPresent, resolveNativeCamera, type CameraLocations, type CameraSetupSnapshot, type NativeCameraCommand } from './camera-backend.js';
import { verifiedCameraInstaller } from './camera-installer.js';
import { cameraSelectionGuidance } from './camera-guidance.js';

interface MacHostStatus { teamID: string; platform: string; state: string; hostBundleID: string; extensionBundleID: string; cameraName: string; extensionEmbedded: boolean; hostInApplications: boolean; activationState: string; requiresSystemApproval: boolean }
interface MacRequestReceipt { state: string; operation: string; requestId: string; terminal: boolean; error?: { code: string; message: string } }
interface MacHostBridge { status(): MacHostStatus; request(operation: 'activate' | 'deactivate', callback: (value: MacRequestReceipt) => void): {requestId: string; operation: string; accepted: boolean} }
const run = promisify(execFile);
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 1500);
export interface NativeSetupOptions { getWindow: () => BrowserWindow | null; canChange: () => boolean; locations: CameraLocations; cameraConfigurationError?:string }

export function registerNativeSetup(options: NativeSetupOptions): { inspect: () => Promise<CameraSetupSnapshot>; command: () => NativeCameraCommand | null } {
  let snapshot: CameraSetupSnapshot = { state: 'checking', backend: null, cameraName: 'Belka Avatar Cam', message: '正在檢查 Belka 鏡頭元件…', canInstall: false };
  let inspection: Promise<CameraSetupSnapshot> | undefined;
  let activationPending = false;
  let windowsInstallerLaunchedAt: number | undefined;
  let activationLaunch: Promise<CameraSetupSnapshot> | undefined;
  let macBridge: MacHostBridge | undefined;
  const command = (): NativeCameraCommand | null => options.cameraConfigurationError?null:resolveNativeCamera(options.locations);
  const emit = (value: CameraSetupSnapshot): CameraSetupSnapshot => { snapshot = value; options.getWindow()?.webContents.send('setup:progress', value); return value; };
  const trusted = (event: IpcMainInvokeEvent): void => {
    if (event.sender !== options.getWindow()?.webContents || !event.senderFrame?.url.startsWith('belka://app/')) throw new Error('無效的操作來源。');
  };
  const bridge = (camera: NativeCameraCommand): MacHostBridge => {
    if (!camera.bridgePath) throw new Error('Mac 鏡頭授權元件不完整。');
    if (!macBridge) {
      const loaded: unknown = createRequire(path.join(options.locations.root, 'package.json'))(camera.bridgePath);
      if (!loaded || typeof loaded !== 'object' || typeof (loaded as MacHostBridge).status !== 'function' || typeof (loaded as MacHostBridge).request !== 'function') throw new Error('Mac 鏡頭授權元件版本不符。');
      macBridge = loaded as MacHostBridge;
    }
    return macBridge;
  };
  const inspectNow = async (): Promise<CameraSetupSnapshot> => {
    if(options.cameraConfigurationError)return emit({state:'error',backend:null,cameraName:'Belka Avatar Cam',canInstall:false,message:options.cameraConfigurationError});
    const camera = command();
    if (!camera) return emit({ state: 'unsupported', backend: null, cameraName: 'Belka Avatar Cam', message: '這一版尚未支援這個作業系統或 CPU，請使用對應的 Windows／Mac 安裝包。', canInstall: false });
    if (!nativeFilesPresent(camera)) return emit({ state: 'component-missing', backend: camera.backend, cameraName: camera.cameraName, message: '這個版本缺少 Belka 鏡頭元件，請使用包含原生鏡頭元件的完整安裝包。', canInstall: false });
    if (camera.backend === 'native-mf') {
      const result = await inspectWindowsCamera(camera);
      const managerFolder = options.locations.packaged ? path.join(options.locations.resourcesPath, 'native-windows') : path.join(options.locations.root, 'artifacts', 'local', 'native-windows', 'bin');
      if(result.state!=='unsupported'){try{await verifiedCameraInstaller(managerFolder);result.canManage=true;}catch{result.canManage=false;}}
      if (result.state === 'ready') windowsInstallerLaunchedAt = undefined;
      if (result.state === 'not-installed' && windowsInstallerLaunchedAt !== undefined) {
        let running = performance.now() - windowsInstallerLaunchedAt < 1500;
        if (!running) {
          try {
            const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe');
            const { stdout } = await run(executable, ['/FI', 'IMAGENAME eq BelkaAvatarCamCameraSetup.exe', '/FO', 'CSV', '/NH'], { timeout: 3000, maxBuffer: 16384, encoding: 'utf8', windowsHide: true, shell: false });
            running = stdout.split('\n').some(line => /^"BelkaAvatarCamCameraSetup\.exe",/i.test(line.trim()));
          } catch { /* The installer's protected single-owner lock remains authoritative. */ }
        }
        if (running) return emit({ ...result, state: 'installing', canInstall: false, canManage:false, message: 'Belka 鏡頭管理程式仍在執行。完成後請按「重新檢查」。' });
        windowsInstallerLaunchedAt = undefined;
      }
      if (result.state === 'not-installed') {
        try {
          const bundledFolder = options.locations.packaged ? path.join(options.locations.resourcesPath, 'native-windows') : path.join(options.locations.root, 'artifacts', 'local', 'native-windows', 'bin');
          await verifiedCameraInstaller(bundledFolder);
          return emit({ ...result, canInstall: true, message: '第一次使用需安裝 Belka 鏡頭元件。按「安裝鏡頭元件」後，依 Windows 提示允許這次安裝。' });
        } catch { return emit(result); }
      }
      return emit(result);
    }
    const info = bridge(camera).status();
    if (!/^[A-Z0-9]{10}$/.test(info.teamID) || info.platform !== 'darwin' || info.hostBundleID !== 'tw.belka.avatar-cam' || info.extensionBundleID !== 'tw.belka.avatar-cam.camera-extension' || info.cameraName !== camera.cameraName) throw new Error('Mac 鏡頭授權元件識別不符。');
    if (info.state !== 'component-present' || !info.extensionEmbedded || !info.hostInApplications) return emit({ state: 'not-installed', backend: camera.backend, cameraName: camera.cameraName, canInstall: false, message: '請先將完整的 Belka App 放進「應用程式」資料夾，再開啟鏡頭授權。', details: { ...info } });
    const { stdout } = await run('/usr/bin/systemextensionsctl', ['list'], { timeout: 5000, maxBuffer: 65536, encoding: 'utf8' });
    const line = stdout.split('\n').find(value => {const tokens=value.trim().split(/\s+/);return tokens.includes(info.teamID)&&tokens.includes(info.extensionBundleID)&&value.includes('[activated enabled]');});
    return emit({ state: line ? 'ready' : activationPending ? 'waiting-user-approval' : 'not-installed', backend: camera.backend, cameraName: camera.cameraName,
      canInstall: !line && !activationPending, message: line ? 'Belka 鏡頭元件已啟用。'+cameraSelectionGuidance(camera.backend)
        : activationPending ? '請依 macOS 提示允許 Belka 鏡頭延伸功能，完成後按「重新檢查」。' : '第一次使用請按「啟用鏡頭元件」，並依 macOS 提示允許 Belka 鏡頭延伸功能。', details: { ...info, registered: Boolean(line) } });
  };
  const inspect = (): Promise<CameraSetupSnapshot> => {
    if (!inspection) inspection = inspectNow().catch(error => emit({ ...snapshot, state: 'error', message: '無法檢查 Belka 鏡頭元件，請重新檢查或重新安裝完整版本。', canInstall: false, details: { error: errorMessage(error) } })).finally(() => { inspection = undefined; });
    return inspection;
  };
  ipcMain.handle('setup:status', event => { trusted(event); return inspect(); });
  const activate = async (): Promise<CameraSetupSnapshot> => {
    if (!options.canChange()) throw new Error('請先停止鏡頭輸出，再安裝或啟用鏡頭元件。');
    const current = await inspect();
    if (!options.canChange()) throw new Error('請先停止鏡頭輸出，再安裝或啟用鏡頭元件。');
    const camera = command();
    if (!camera || !current.canInstall || activationPending) return current;
    if (camera.backend === 'native-mf') {
      const folder = options.locations.packaged ? path.join(options.locations.resourcesPath, 'native-windows') : path.join(options.locations.root, 'artifacts', 'local', 'native-windows', 'bin');
      const installer = await verifiedCameraInstaller(folder);
      if (!options.canChange()) throw new Error('請先停止鏡頭輸出，再安裝鏡頭元件。');
      const result = await shell.openPath(installer);
      if (result) throw new Error('Windows 無法開啟鏡頭安裝程式：'+result);
      windowsInstallerLaunchedAt = performance.now();
      return emit({ ...current, state: 'installing', canInstall: false, message: 'Belka 鏡頭管理程式已開啟。選擇安裝／修復並完成 Windows 授權後，請按「重新檢查」。' });
    }
    activationPending = true;
    emit({ ...current, state: 'installing', canInstall: false, message: '正在向 macOS 申請啟用 Belka 鏡頭元件…' });
    try {
      let requestId: string | undefined;
      const request = bridge(camera).request('activate', receipt => {
        if (receipt.requestId !== requestId || receipt.operation !== 'activate' || typeof receipt.requestId !== 'string' || !['waiting-user-approval', 'completed', 'reboot-required', 'error'].includes(receipt.state)) {
          activationPending = false; emit({ ...snapshot, state: 'error', canInstall: false, message: '鏡頭授權回報格式不符，請重新開啟 Belka。' }); return;
        }
        if (receipt.terminal) activationPending = false;
        if (receipt.state === 'completed') { void inspect(); return; }
        emit({ ...snapshot, state: receipt.state === 'reboot-required' ? 'restart-required' : receipt.state as 'waiting-user-approval' | 'error', canInstall: receipt.state === 'error',
          message: receipt.state === 'waiting-user-approval' ? '請依 macOS 提示允許 Belka 鏡頭延伸功能，完成後按「重新檢查」。'
            : receipt.state === 'reboot-required' ? 'macOS 要求重新啟動電腦，完成後再開啟 Belka。' : 'macOS 未完成鏡頭授權，請重新嘗試啟用。', details: { ...receipt } });
      });
      if (!request.accepted || request.operation !== 'activate' || typeof request.requestId !== 'string') throw new Error('鏡頭授權請求格式不符。');
      requestId = request.requestId;
      return snapshot;
    } catch (error) { activationPending = false; throw new Error('無法啟用 Belka 鏡頭元件：'+errorMessage(error)); }
  };
  const manageWindows = async ():Promise<CameraSetupSnapshot> => {
    if(options.locations.platform!=='win32')throw new Error('此按鈕用於 Windows 鏡頭元件；請使用這個平台的系統設定。');
    if(!options.canChange())throw new Error('請先停止鏡頭輸出，再管理或移除鏡頭元件。');
    const current=await inspect();
    if(current.state==='installing')return current;
    if(!current.canManage)throw new Error('本機沒有可用的鏡頭管理程式，請重新取得完整綠色版。');
    const folder=options.locations.packaged?path.join(options.locations.resourcesPath,'native-windows'):path.join(options.locations.root,'artifacts','local','native-windows','bin');
    const manager=await verifiedCameraInstaller(folder);
    if(!options.canChange())throw new Error('請先停止鏡頭輸出，再管理或移除鏡頭元件。');
    const error=await shell.openPath(manager);if(error)throw new Error('Windows 無法開啟鏡頭管理程式：'+error);
    windowsInstallerLaunchedAt=performance.now();
    return emit({...current,state:'installing',canInstall:false,canManage:false,message:'鏡頭管理視窗已開啟。選擇安裝／修復或移除，完成後按「重新檢查」。'});
  };
  ipcMain.handle('setup:manage',event=>{trusted(event);if(!activationLaunch)activationLaunch=manageWindows().finally(()=>{activationLaunch=undefined;});return activationLaunch;});
  ipcMain.handle('setup:activate', event => {
    trusted(event);
    if (!activationLaunch) activationLaunch = activate().finally(() => { activationLaunch = undefined; });
    return activationLaunch;
  });
  app.on('will-quit', () => { ipcMain.removeHandler('setup:status'); ipcMain.removeHandler('setup:activate');ipcMain.removeHandler('setup:manage'); });
  return { inspect, command };
}
