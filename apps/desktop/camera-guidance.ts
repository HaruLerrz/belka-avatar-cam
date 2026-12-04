import type { NativeCameraBackend } from './virtualcam-supervisor.js';

/** Stable application prefix; Windows localizes the suffix in its camera picker. */
export const CAMERA_NAME_PREFIX = 'Belka Avatar Cam';

export function cameraSelectionGuidance(backend: NativeCameraBackend | null): string {
  if (backend === 'native-mf') {
    return '開始輸出後，在 Webex 選擇名稱以「'+CAMERA_NAME_PREFIX+'」開頭的鏡頭；後綴會依 Windows 系統語言顯示。';
  }
  return '開始輸出後，在 Webex 選擇「'+CAMERA_NAME_PREFIX+'」鏡頭。';
}
