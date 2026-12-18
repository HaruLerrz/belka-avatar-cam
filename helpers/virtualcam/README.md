# 鏡頭影格協定與 helper

## 1. 範圍與啟動

`virtualcam_helper.py` 每個程序只擁有一個輸出 session。正式模式只開啟 `pyvirtualcam` 的 `obs` 虛擬鏡頭後端；實體攝影機與麥克風均不參與。開發模擬模式不需要第三方 Python 套件：

```powershell
python helpers/virtualcam/virtualcam_helper.py --session 12345678-1234-4234-8234-123456789abc --width 640 --height 360 --fps 15 --buffer-ms 0 --simulate
python -m unittest discover -s helpers/virtualcam -p "test_*.py"
```

父程序傳入非零 UUID `--session` 與可選的 `--request-id`，收到 `device_opened` 後送入完整 BGRA8 影格。只有收到 `first_frame` 才能顯示已送幀；`device_opened` 只表示裝置已開啟。`--simulate` 的每個回覆皆帶有 `evidence: simulated`，裝置名稱為 `simulation://null-sink`，無法證明作業系統鏡頭或 會議軟體 收到畫面。

原生依賴固定於 `requirements.txt`，上游為 [pyvirtualcam 0.15.0](https://pypi.org/project/pyvirtualcam/0.15.0/)（GPL-2.0）與 [NumPy 2.2.6](https://pypi.org/project/numpy/2.2.6/)（BSD-3-Clause 及其 wheel 所附第三方授權）。正式套件須打包符合 OS／CPU 架構的 Python、相依 wheel 與兩個相鄰的 `.py` 檔案，不要求使用者自己安裝 Python。

## 2. BVC1 wire format

所有數字使用 little-endian；magic 是固定 ASCII。每個 packet 都是 **48 bytes header + payload**，不得以 stdin chunk 當作影格邊界。

| 位移 | 長度 | 欄位 |
| --- | --- | --- |
| 0 | 4 | `BVC1` magic |
| 4 | 1 | 版本 `1` |
| 5 | 1 | kind：`1` 完整影格、`2` 停止 |
| 6 | 1 | 格式：影格 `1` = BGRA8；停止 `0` |
| 7 | 1 | 保留值 `0` |
| 8 | 16 | UUID 的 network-order 位元組，與字串去掉連字號後相同 |
| 24 | 4 | uint32 序號，session 內嚴格遞增，溢位前重新開始 session |
| 28 | 2 | 寬度 |
| 30 | 2 | 高度 |
| 32 | 4 | stride，固定寬度 × 4 |
| 36 | 4 | payload 長度，固定 stride × 高度 |
| 40 | 8 | uint64 來源單調時間戳，微秒；同 session 不可倒退 |

影格尺寸必須是偶數，介於 2×2 與 1280×720。最大單幀 3,686,400 bytes；協定僅接受完整、緊密排列 BGRA8，所有 header 欄位在配置 payload 記憶體前驗證。STOP 的位移 24–47 及格式欄均須為零，沒有 payload。無效版本、異 session 或截斷 EOF 會終止該輸出 session，無法靜默重新同步。

來源時間戳可用 Node `process.hrtime.bigint() / 1000n`。JS 與 Python 的單調時鐘起點不同，短緩衝以 **helper 收到影格的本機單調時間** 排程，不將來源時間戳直接當 Python 時鐘使用。alpha 非完全不透明時，OBS adapter 明確將 BGRA 合成到黑底，再以 BGR 傳入 pyvirtualcam。

## 3. 容量、回執與生命週期

待送佇列最多八幀，另保留最後送出的一幀供固定 FPS 重送。0／100／200 ms 設定選擇最近一張已達延遲門檻的影格，丟棄更舊的候選；無新畫面時按節奏重送最近有效幀。`sentFrames`、`newFrames`、`repeatedFrames` 分開記錄。這些緩衝值不代表 會議接收端的端到端延遲。

stdout 每行只有一筆 JSON，包含 `protocolVersion`、`sessionId`、`requestId`、`evidence`、`pid`、`monotonicMs`。事件依序為 `helper_started`、`device_opened`、`first_frame`、週期 `frames` 與 `stopped`；錯誤另發出 `error`。回覆包含實際送幀、重複幀、丟棄與拒絕數；第三方診斷與 exception 原因走 stderr。無法確定鏡頭未安裝、被占用或未授權時，回報 `camera_unavailable` 並提供各項檢查步驟。

STOP、乾淨 EOF 或 signal 都清理佇列並關閉裝置。尚無第一幀時預設十秒逾時。讀取 stdin 的 daemon thread 以 `os.read` 等待，停止時最多 join 100 ms。原生相機 open／send／close 可能受底層元件影響；父程序必須在啟動／停止逾時後終止 helper，並等到 child exit 才重啟，避免重複占用鏡頭。送端必須遵守 Node stream backpressure，僅留一個待送最新影格，避免 OS pipe 前出現無界積壓。

## 4. 驗證邊界

單元與 subprocess 測試涵蓋 header golden vector、分段、多包、長度拒絕、舊 session、序號、佇列上限、固定短緩衝、重複幀、停止、EOF、截斷 EOF、第一幀逾時及重新啟動。`--simulate` 通過僅支持 simulated 層級。原生 OBS 鏡頭、macOS Camera Extension、會議軟體 接收與跨架構套件都需要另外實測與記錄。
