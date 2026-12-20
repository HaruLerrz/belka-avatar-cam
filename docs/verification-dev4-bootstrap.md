# dev.4 輕量安裝與首次準備驗證

## 1. 交付檔與範圍

Windows 11 x64 主程式來源：`d049a55b4b8a0130fbfe90c061388a8f59b4b667`。本機正式檔名：`Belka-Avatar-Cam-0.1.0-dev.4-20261204T235424Z-win32-x64-Setup.exe`；這是獨立安裝程式，不需要已刪除的舊版資料夾。

| 項目 | 實測 bytes |
| --- | ---: |
| Setup.exe | 195,029,214 |
| 內嵌主程式 ZIP | 194,932,678 |
| 主程式安裝檔案 | 433,223,455 |
| 首次另下載的 CPU 元件與模型 | 789,711,373 |
| AI 元件安裝 payload | 1,395,437,567 |
| AI 元件首次安裝暫存上界 | 2,189,343,244 |

Setup SHA-256：`af4115e8df5b0741137525172db164aec7d673dbfc2aa9b92b89c7782dfa73f0`。主程式加首次元件總下載約 985 MB；沒有將總量改寫成 195 MB。主程式與依賴分開，首次由同一介面說明並取得元件，之後沿用。MB／GB 採十進位；主程式、照片與人物資料不包含在 AI 元件尖峰內。

安裝檔未數位簽章。這次在 Windows 的專用暫存位置實際安裝並啟動，不修改使用者目前的程式、不建立測試捷徑或安裝鏡頭。Mac 沒有可交付安裝包；來源與 Windows 結果不能代替 Mac 編譯、簽章／公證、對應元件及真機驗證。PR 保持 draft，未合併、未發佈 GitHub Release。

## 2. 實作與介面

- 選照片先顯示原照；內容需要整理時，三步複製 AI 指令、儲存附件、匯入單張完整不透明 PNG，無須 JSON 或改名。側面、去背、白底等需要的整理由同一指令處理人物、表情與固定背景；沒有共用隨機背景。
- 輕量分析不默默下載大型元件或啟動數十分鐘運算；使用者按下明示大小的操作後才開始。介面顯示真實階段、數量、等候時間、可用時的 ETA 與取消；沒有數量的載入階段不顯示假百分比。
- 下載取消後，即使 main 晚回元件 ready，也不會自動接著啟動動態。最後儲存／載入預覽階段明示進行中並暫停取消，避免未完成畫面提前開放輸出。
- 固定版本 CPython、18 個 CPU wheels、五個模型，全部大小與 SHA 綁定；沒有 pip resolver、系統 Python、私人下載 token、付費 API 或自建雲端服務。公開模型用於推論，沒有訓練使用者照片。
- 日常播放器不逐幀載入神經模型。預設 320×180，每次開始在 4–8 FPS 獨立抽選內容更新率，與接收軟體協商的裝置格式 FPS 分開。快捷鍵顯示實際 Ctrl／Alt 或 Mac 鍵帽。

三份設計技能的實際閱讀及映射見 [DESIGN.md 第 6 節](../DESIGN.md)：Raycast 視覺層級、Fluent／Apple 真實進度與狀態、open-design 的狀態覆蓋及繁體中文排版，保留原技術棧與離線字型。

## 3. 驗證結果

| 層級 | 已完成內容 | 證據 |
| --- | --- | --- |
| 型別與建置 | tsc、Electron main／preload／renderer 建置通過 | 本機 build／check 與下列 build SHA |
| Node 回歸 | 139／139，0 fail／skip | `artifacts/local/dev4-on-demand-tests-final.log` |
| Python 安裝器 | 15／15 小型邊界測試；18 個真 wheel metadata 稽核 | `artifacts/local/runtime-bootstrap-proof/` |
| 主程式封裝 | 317 檔，全 CRC／SHA、Electron／原生 x64、固定模型與鏡頭綁定 | 同名 bootstrap `.receipt.json` |
| 正式 SFX 完整實裝 | 原 production 安裝演算法實際展開 433 MB，Existing 與每檔 SHA 全通過 | `artifacts/local/bootstrap-full-package-proof/20261204T235754Z-1b66a103/evidence.json` |
| 真實封裝程式啟動 | 7／7；新 profile、主程式自身 models／bootstrap、缺元件的 790 MB 提示，無 developer runtime 借用 | `artifacts/local/packaged-start-proof/2026-12-04T23-58-36-575Z/evidence.json` |
| 真實主程式照片流程 | 12／12；實際 main／preload／renderer／MediaPipe、原照、來源綁定 AI 內容 | `artifacts/local/desktop-start-proof/2026-12-04T23-43-04-655Z/evidence.json` |
| 隱藏 renderer UI | 42／42；真輕量分析、原照、透明照、下一步、進度、兩種取消，重元件／ML 為 mock | `artifacts/local/renderer-import-ui-proof/2026-12-04T23-39-22-503Z/evidence.json` |
| 元件真實安裝與重用 | production Node＋Python 實際完成逐檔驗證、真 CPU imports、CURRENT 發布；最新版 Node 0 spawn／0 download 重用 | `artifacts/local/runtime-bootstrap-proof/final-20261204T235543218157Z/evidence.json` |
| 新 CPU 成品的實際 renderer | 280／280；4／8 FPS 各 16 秒，幀數／尺寸／CPU 解碼通過，與已接受 B 各 atlas 最大 RGB 差 1–2／255 | `artifacts/local/neutral-motion-proof/renderer-cpu-first-run-20261204T235919471589Z/` |
| 公開下載來源 | 24／24 HEAD 200、大小一致；新 manifest 的相同下載條目逐筆核對 | `artifacts/local/runtime-bootstrap-public-url-proof/` |

元件真安裝使用已下載且 SHA 完整的本機官方快取，並在同一 pending 內恢復；Node／Python 外連 attempt 均為 0。這證明真安裝、啟動與重試，沒有宣稱重新透過網路完整抓過 790 MB。網址 metadata 可達性另測；正式 downloader 的取消／Range／SHA 等邊界另有小型測試。

## 4. 完整 CPU 真人動態

使用具名公開 Pexels 8499301 中性真人來源，沒有使用或上傳使用者私人照片。使用剛經新 installer 安裝的 CPython 3.11.18、Torch 2.14.1+cpu、NumPy 1.26.4 及五個固定模型，呼叫 production `createMotionPreparation`，實際 `requestedDevice=cpu`、`actualDevice=cpu`。

- 完整四段、196 格，來源 12 FPS，recipe `lp-neutral-bank-v2b`；沒有笑容／張嘴控制。
- 完成耗時 **1,393.80 秒，約 23 分 14 秒**，是本機這張公開照片的結果，不能當所有同學電腦的固定時間。
- 峰值 working set **1,768,951,808 bytes**；peak commit **3,104,444,416 bytes**。
- 成品 ZIP **8,529,630 bytes**，SHA `72caa587c2ee0ec1d6ccb972abea0181be8c3d6d4d0c356a09f45b1f922a4fcd`。
- 共用中性首尾、圖集 SHA、來源綁定與六檔契約通過；完成後已清除此 job 的 75,479,576 bytes 逐幀暫存。

證據：`artifacts/local/neutral-motion-proof/cpu-first-run-2026-12-04T23-26-59-923Z/evidence.json`、`worker-evidence.json`、`progress.jsonl`、`motion.zip` 與 `bank/`。正式 renderer 播放、影片與比對通過；已檢視動作與眨眼連續圖，未見新的笑容或變形。這只支持同張公開來源相對 B 沒有 CPU 回歸，仍與本人素材自然度、OS／會議軟體驗收分開判讀。4 FPS 可能略過很短的閉眼格，8 FPS 可見；沒有把量化縮圖或像素差當成人類自然度驗收。

## 5. 失敗與修正保留

第一次真元件安裝在 NumPy native import 停住。相同 payload 對照確證：阻塞 stdin listener 會造成互等，移除後約 5.23 秒可完成 CPU imports。production 已移除該 listener，取消由 Node 終止自有子程序並保留可重試 pending。失敗 stack、對照與成功收據均保留，沒有以換模型或使用 GPU 掩蓋。

第一次完整 SFX 實裝在 420 MB 處觸發長路徑安全限制。量測確認原暫存名稱會使長使用者路徑失敗，已改短隨機 stage／backup，並在寫入前預檢所有路徑。修後 20／20 小型檢查，以及相同深度測試位置的完整實裝通過；未放寬安全長度或縮短測試位置。舊失敗證據 `artifacts/local/bootstrap-full-package-proof/20261204T234641Z-7356f057/evidence.json` 保留。

## 6. 驗收界線與容量

這輪沒有開啟實體攝影機、麥克風、虛擬鏡頭接收端或會議軟體，也未加入會議；主程式僅做既有元件的唯讀 probe。歷史會議軟體收到 NASA 只證當時通路，外觀已被使用者退回，不當成新版通過。所有同學可用的 Windows／Mac 首版仍未達成，尤其 Mac 沒有可安裝套件，不能以此 Windows 檔替代。

GitHub Actions 工作設為不配置 runner，沒有執行或合併 PR #2，沒有購買簽章帳號或啟動付費服務。使用者自己的生成式 AI 依原帳號方案；程式不代扣或代付同學費用。

release 預算鎖定 1.2 GB，交付檔 200 MB；中間 ZIP 不與最終 SFX 同時保留作一般入口。舊版大 ZIP、展開副本及新增測試 runtime 的實際清理另留 inventory、SHA、程序核對與清理紀錄；必要來源、原 runtime、模型快取、使用者照片及 CPU 成品保留。
## 7. 最終容量整理

已依完整 inventory 與程序／reparse／SHA guard，實際移除舊 dev.3 展開副本、938 MB ZIP、新增測試 runtime 與 owned CURRENT：25,232 檔、2,916 空目錄，內容 4,160,447,017 bytes。C 槽該次量測可用空間增加 4,197,064,704 bytes；原 runtime、模型／下載快取與 CPU 成品保留。執行證據 `artifacts/local/stage-retirement-proof/executed-20261205T000200Z/evidence.json`。

另外清除 628,301,734 bytes 的完整測試 app／測試 guard 與被取代 SFX，兩份中間 ZIP 均已移除。29 份舊 metadata 完整移至 `artifacts/local/release-history/dev4-20261205T000908Z/`；私人 AI 照片附件移至忽略的 `local-data/ai-workpacks/`，不混在可轉交同學的資料夾。最終 release 只留一份195.03MB Setup、收據、SHA與開始使用文字，合計 195032201 bytes。

可隨原始碼檢視的小型數字摘要：[dev4-bootstrap-summary.json](evidence/dev4-bootstrap-summary.json)。沒有上傳私人照片或將安裝檔發布到雲端。
