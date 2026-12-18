import type { NativeCameraBackend } from './virtualcam-supervisor.js';

/** Stable application prefix; Windows localizes the suffix in its camera picker. */
export const CAMERA_NAME_PREFIX = 'Belka Avatar Cam';

export function cameraSelectionGuidance(backend: NativeCameraBackend | 'obs-cmioextension' | null): string {
  if(backend==='obs-cmioextension')return '開始輸出後，在會議軟體的攝影機設定選擇「OBS Virtual Camera」。macOS、會議軟體或組織政策可能限制虛擬鏡頭；若未列出，先重新開啟會議軟體並確認權限，必要時詢問管理員。';
  if (backend === 'native-mf') {
    return '開始輸出後，在會議軟體的攝影機設定選擇名稱以「'+CAMERA_NAME_PREFIX+'」開頭的鏡頭；後綴會依 Windows 系統語言顯示。';
  }
  return '開始輸出後，在會議軟體的攝影機設定選擇「'+CAMERA_NAME_PREFIX+'」鏡頭。';
}
