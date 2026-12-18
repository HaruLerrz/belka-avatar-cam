# Windows 離屏影格尺寸驗證

## 1. 實際故障與修正

本輪在 Windows x64、Electron 45.6.1／Chromium 156.0.8078.129／內嵌 Node 24.23.0 驗證；OS 回報 `Microsoft Windows NT 10.0.26300.0`。主顯示器縮放為 1.25，離屏 renderer 回報 DPR 1。

輸出視窗要求 640×360，使用 `show:false`、`frame:false`、`useContentSize:true`、`offscreen:true`、`backgroundThrottling:false`。預設 Windows thick frame 下，renderer 實際為 **642×362**，`NativeImage.getSize()`、`getSize(1)` 都回報 642×362，`toBitmap()` 與 `toBitmap({scaleFactor:1})` 都是 **929,616 bytes**，目標 BGRA8 則需 921,600 bytes。後續 dirty rect 可以回報 640×360，但 bitmap 仍是完整 642×362。直接拿 dirty rect 當 bitmap 的完整尺寸，會錯判影格。

獨立 synthetic canvas 每次三秒皆持續產生畫面，無須呼叫 `startPainting()` 或 `invalidate()` 才開始。因此這次「helper 已開啟但沒有第一幀」可由尺寸分支全部拒收解釋；隱藏視窗本身並未停止 painting。

| 對照設定 | renderer／bitmap 尺寸 | BGRA8 bytes | 約三秒 paint 數 |
| --- | --- | --- | --- |
| 預設 thick frame | 642×362 | 929,616 | 46 |
| 建構後與載入後各執行 `setContentSize(640,360)` | 641×362 | 928,168 | 45 |
| `resizable:false` | 642×362 | 929,616 | 46 |
| **`thickFrame:false`** | **640×360** | **921,600** | **46** |

本機已驗證的最小修正為在輸出用 frameless `BrowserWindow` 加上 `thickFrame:false`。Electron 官方說明此 Windows 選項控制 `WS_THICKFRAME`，預設開啟；關閉後會移除陰影、視窗動畫及邊緣拖曳調整大小，適合這個隱藏的固定輸出視窗。[官方 BaseWindow 選項](https://www.electronjs.org/docs/latest/api/base-window)

## 2. 捕捉邊界

輸出 canvas 的 CSS 與 backing size 應使用已選定的輸出尺寸。收到 renderer 就緒回報後，另外驗證 viewport、DPR、stage rect 與 backing size，避免用假定的視窗尺寸處理原生像素。

完整 viewport bitmap 可按已驗證的 stage rect 擷取，並在必要時正規化實際 DPR；dirty region 要更新已存在的完整 frame buffer。未知的 bitmap 尺寸應回報具體診斷，不任意把 dirty bitmap 縮放成全畫面。最終仍須驗證完整 BGRA8 長度等於 width×height×4，才交給影格協定。

`getSize(1)` 選擇最接近的 image representation，`toBitmap({scaleFactor:1})` 也不等於強制取得要求的輸出解析度。這次 NativeImage 只有 scale factor `[1]`，兩種讀法都無法消除額外邊界。[官方 NativeImage API](https://www.electronjs.org/docs/latest/api/native-image)

Electron 文件指出 offscreen 沒有內容更新時不會自動產生新 paint，也提供 painting 啟停及 invalidate。因此 helper 仍須按設定節奏重送最近有效幀；新動畫幀與重複幀分開計數。[離屏渲染說明](https://www.electronjs.org/docs/latest/tutorial/offscreen-rendering)、[webContents painting API](https://www.electronjs.org/docs/latest/api/web-contents)

## 3. 重現指令與證據

在 repo 根目錄使用 Node 啟動獨立 probe。它不載入正式 app，不修改 main／preload／renderer 或 dist，不接觸任何鏡頭或照片。每個模式建立自己的 ignored profile 與結果目錄。

```powershell
node -e "const {spawnSync}=require('node:child_process');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const r=spawnSync(require('electron'),['tools/offscreen-probe.cjs','--probe-mode=thick-frame-false'],{env,stdio:'inherit',windowsHide:true});process.exitCode=r.status??1"
```

其他對照模式為 `default`、`set-content`、`fixed`。結果寫入 `artifacts/local/offscreen-probe/<mode>-run-<時間>/evidence.json`，包含 source hash、版本、DPI、painting 狀態、dirty rect、各 representation 尺寸／長度、renderer viewport 與原始及正規化 sample PNG。

保留的本輪原始結果：

- 預設失敗：`artifacts/local/offscreen-probe/run-2026-12-04T09-53-07-463Z/evidence.json`。
- `setContentSize` 對照：`artifacts/local/offscreen-probe/set-content-run-2026-12-04T09-54-39-494Z/evidence.json`。
- 固定大小對照：`artifacts/local/offscreen-probe/fixed-run-2026-12-04T09-54-43-237Z/evidence.json`。
- `thickFrame:false` 首次成功：`artifacts/local/offscreen-probe/thick-frame-false-run-2026-12-04T09-54-46-856Z/evidence.json`。
- 加入 nonce CSP 與 probe source hash 後再次成功：`artifacts/local/offscreen-probe/thick-frame-false-run-2026-12-04T09-56-03-563Z/evidence.json`。

所有 probe 都保留 `sandbox:true`、`contextIsolation:true`、`nodeIntegration:false`，未使用 `--no-sandbox`、關閉 web security 或關閉 GPU 的參數。最後一輪 stderr 為空，GPU 初始化完成後 `gpu_compositing`、WebGL 均為 enabled，硬體加速設定為 true。ready 當下的早期 GPU 狀態可能尚未初始化，不把該快照單獨當成硬體加速失敗。

這些證據只支持本機 Electron 隱藏離屏影格與尺寸處理，不代表原生虛擬鏡頭、macOS／Retina 或會議軟體接收已通過。正式 app 的全流程另由 desktop smoke 與對應 OS／會議軟體實測記錄支持。
