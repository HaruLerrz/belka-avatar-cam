import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { NativeCameraBackend } from './virtualcam-supervisor.js';
import { cameraSelectionGuidance } from './camera-guidance.js';

export interface CameraLocations {
  platform: string;
  arch: string;
  packaged: boolean;
  root: string;
  resourcesPath: string;
  programFiles?: string;
}
export interface NativeCameraCommand {
  backend: NativeCameraBackend;
  executablePath: string;
  componentPath: string;
  bridgePath?: string;
  cameraName: string;
}
export interface CameraSetupSnapshot {
  state: 'checking' | 'component-missing' | 'not-installed' | 'ready' | 'installing' | 'waiting-user-approval' | 'restart-required' | 'error' | 'unsupported';
  backend: NativeCameraBackend | 'obs-cmioextension' | null;
  cameraName: string;
  message: string;
  canInstall: boolean;
  canManage?: boolean;
  details?: Record<string, unknown>;
}
const run = promisify(execFile);
const missing = '鏡頭元件尚未包含在這個版本中，請使用完整的 Belka 安裝包。';

/** Only main-process constants decide locations. No command, path or URL comes from IPC. */
export function resolveNativeCamera(options: CameraLocations): NativeCameraCommand | null {
  if (options.platform === 'win32' && options.arch === 'x64') {
    const installed = path.join(options.programFiles ?? 'C:\\Program Files', 'BelkaAvatarCam', 'native');
    const bundled = options.packaged ? path.join(options.resourcesPath, 'native-windows')
      : path.join(options.root, 'artifacts', 'local', 'native-windows', 'bin');
    const folder = existsSync(path.join(installed, 'BelkaAvatarCamBroker.exe')) ? installed : bundled;
    return { backend: 'native-mf', executablePath: path.join(folder, 'BelkaAvatarCamBroker.exe'),
      componentPath: path.join(folder, 'BelkaAvatarCamSource.dll'), cameraName: 'Belka Avatar Cam Windows Virtual Camera' };
  }
  if (options.platform === 'darwin' && ['arm64', 'x64'].includes(options.arch)) {
    const folder = options.packaged ? path.join(options.resourcesPath, 'native-macos')
      : path.join(options.root, 'build', 'native-macos', options.arch);
    return { backend: 'native-cmio', executablePath: path.join(folder, 'belka-camera-producer'),
      componentPath: options.packaged ? path.resolve(options.resourcesPath, '..', 'Library', 'SystemExtensions', 'tw.belka.avatar-cam.camera-extension.systemextension')
        : path.join(folder, 'tw.belka.avatar-cam.camera-extension.systemextension'),
      bridgePath: path.join(folder, 'belka-camera-host.node'), cameraName: 'Belka Avatar Cam' };
  }
  return null;
}
export function nativeFilesPresent(command: NativeCameraCommand | null): boolean {
  return command !== null && [command.executablePath, command.componentPath, ...(command.bridgePath ? [command.bridgePath] : [])].every(existsSync);
}

/** Reject malformed/foreign probe receipts instead of reporting that a camera is ready. */
export function parseWindowsProbe(stdout: string, command: NativeCameraCommand): CameraSetupSnapshot {
  if (stdout.length > 16384 || stdout.trim().split('\n').length !== 1) throw new Error('鏡頭檢查的回報格式無效。');
  const value: unknown = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('鏡頭檢查的回報格式無效。');
  const probe = value as Record<string, unknown>;
  if (probe.event !== 'probe' || probe.protocolVersion !== 1 || probe.backend !== 'native-mf' || probe.evidence !== 'readonly'
    || typeof probe.installed !== 'boolean' || typeof probe.supported !== 'boolean'
    || (probe.registeredPath !== null && typeof probe.registeredPath !== 'string')
    || typeof probe.installPath !== 'string' || probe.cameraName !== command.cameraName) throw new Error('鏡頭檢查的識別或版本不符。');
  if (!path.isAbsolute(probe.installPath) || path.resolve(probe.installPath).toLowerCase() !== path.resolve(command.componentPath).toLowerCase()
    || (probe.installed && (typeof probe.registeredPath !== 'string' || path.resolve(probe.registeredPath).toLowerCase() !== path.resolve(command.componentPath).toLowerCase()))) throw new Error('鏡頭元件的安裝位置不符。');
  if (!probe.supported) return { state: 'unsupported', backend: command.backend, cameraName: command.cameraName, canInstall: false,
    message: '這一版 Belka 原生鏡頭需要 Windows 11。', details: probe };
  return { state: probe.installed ? 'ready' : 'not-installed', backend: command.backend, cameraName: command.cameraName, canInstall: false,
    message: probe.installed ? 'Belka 鏡頭元件已就緒。'+cameraSelectionGuidance(command.backend)
      : '尚未安裝 Belka 鏡頭元件，請使用包含鏡頭元件的 Belka 安裝包。', details: probe };
}

export async function inspectWindowsCamera(command: NativeCameraCommand): Promise<CameraSetupSnapshot> {
  if (!nativeFilesPresent(command)) return { state: 'component-missing', backend: command.backend, cameraName: command.cameraName, canInstall: false, message: missing };
  const { stdout } = await run(command.executablePath, ['--probe'], { timeout: 5000, maxBuffer: 16384, encoding: 'utf8', windowsHide: true, shell: false });
  return parseWindowsProbe(stdout, command);
}
