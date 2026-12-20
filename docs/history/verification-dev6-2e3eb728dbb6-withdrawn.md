# dev.6 2e3eb728dbb6 驗證基準（已撤交付）

**本頁記錄已完成技術檢查的 2e3eb728dbb6 基準。使用者指出生成牙齒不自然，這份候選已移出 release，正在依新的真實說話參考修正；不是目前可交付版本。** Windows／Mac 正式版尚未完成。此輪已修照片可見性、三步 AI 整理、安裝與 GPU／CPU 選擇、ETA、版本識別、安靜待機與手動說話。程式測試及作者本機檢視不代表使用者已接受自然度，也不代表新版會議接收端已驗收。

## 同一份交付來源

- 版本 `0.1.0-dev.6`；標題雜湊 `2e3eb728dbb6`。
- Production commit `ac72760aee8609fe0148f6f6223b641e43f074ff`；完整 source fingerprint `2e3eb728dbb63ba1fd914cde2e827756da88bba0d55b88cf141547f8339686b9`。
- Renderer SHA256 `f26a594d30d3a2cd2bc6ee920e88ab3d78a48e12caf17e5d757f58c22c82e7e9`；原生標題、頁面標題、版本 badge 與封裝收據一致。
- 完整 Setup **197,012,771 bytes**，SHA256 `9c2ba157d82ea176aa14ed23deb8c14a9e62f783f7d6fb4fc9cc6398ba474ea5`；323 個 payload 項目，展開 **438,145,692 bytes**。

## 照片、構圖及安靜待機

普通照片先顯示，再本機分析。依神經 worker 真正的 16:9 crop 計算人物佔比及位置；太近、偏上、裁臉時，保留原圖並進入同一個三步 AI 工作流。AI 指令一次處理同一身份、中性閉嘴、人物較遠偏下、完整且固定的普通室內場景；一般只需回傳一張不透明 PNG，無須 JSON、ZIP、改檔名或手動找背景。沒有共用隨機背景。

本機 jaw score 低不代表嘴巴閉合。照片階段另使用與固定 worker 相同的 pixel-distance 嘴縫／眼睛門檻，避免進入耗時推論後才發現來源不能用。偵測器錯誤或損毀座標仍屬技術錯誤，不推給使用者重新生成照片。

新 `lp-neutral-speaking-v2` 替換待機：16 秒、193 格中 187 格逐 RGBA 與中性錨點相同，僅兩次短眨眼共六格使用三個真神經眼皮狀態。固定眼區以外像素不變；頭、身體、視線、嘴型與笑容不自動改動。手動說話只小幅改嘴形，不附帶擺頭；5 開始／停止，4 或其他動作也停止，無麥克風或音訊同步。舊 speaking v1 不會跳過待機更新；相同 PNG SHA 與尺寸可沿用三個手動動作。外部 PNG 經 canvas 重編碼後 SHA 不同時會保守重新準備，不聲稱所有相同視覺照片都能免算。

同一個完整場景先在 320×180 做輕度 luma softening、半尺寸 chroma、微量灰階 grain，再放大輸出；不造景深、晃動背景或統一壓暗。Seed 與共用內容時間決定 grain，最高 4 Hz；同時刻的 preview／output 像素相同，無反覆累積模糊。來源構圖仍須先正確，濾鏡不能補出照片不存在的房間或透視。

## 安裝、裝置及容量

對外用語統一為安裝；可選資料夾，程式旁 `data` 跟隨搬移。內部 portable marker 保持相容。相容 NVIDIA 建議 GPU；AMD／Intel 顯示實際卡名並明說本版採較慢 CPU，不冒充支援該卡加速。混合內顯／獨顯不會漏掉 NVIDIA。安裝前列出所選方式的下載量與空間，按鈕旁只有一組進度、主要 ETA、次要已用時間及取消。原始 wheel 名稱留診斷。成功、失敗、取消及重查會同步清除舊安裝訊息。

CPU 的原 installer、manifest 及五個既有 neural workers SHA 保持不變。GPU 使用分離的 PyTorch 2.0.1+cu118／CPython 3.11 runtime，主程式只包小清單及入口，不包大型模型。

| 全新首次元件 | 下載 bytes | 安裝後 bytes | 安裝時預留 bytes |
| --- | ---: | ---: | ---: |
| CPU | 789,711,373 | 1,395,437,567 | 2,189,343,244 |
| NVIDIA GPU | 3,284,885,731 | 5,838,967,820 | 9,128,047,855 |

這是現成模型推論，不訓練使用者照片。沒有程式代付的 API、伺服器或 CI。工作流仍為手動且 job `if:false`，本輪沒有 dispatch、merge 或啟動付費服務。

## 程式及實際渲染檢查

| 檢查 | 結果與實際範圍 |
| --- | --- |
| TypeScript、build | PASS；同一 source fingerprint |
| Node | 232/232；包含 framing、神經幾何 preflight、安裝狀態、shortcut、cancel、strict bundle、sensor |
| Python 動作／輸出契約 | 10/10；無模型或裝置 |
| Build fingerprint | 3/3；跨位置、production 變更、換行及檔案排序 |
| 真 main/preload/renderer | 17/17；隱藏隔離 profile 的原照／AI 工作包交接，未開輸出 |
| 真 renderer 介面＋mock bridge | 97/97；framing 三步、ETA、錯誤重試／取消、AMD 提示、talk、第五鍵、舊素材更新 |
| 真 GPU base＋v2 | 同 runtime 實算；公開 bank 及私人合格寬景 source 都通過七檔 strict import，無重新下載模型 |
| Sensor browser canvas | 4/4；Node 與 Chromium 同 pixels、時基、無累積處理；本機 median 2.7 ms/p95 4.6 ms，不保證低階機同效能 |
| 真 renderer 寬景整合 | 432/432；真 MediaPipe source gate、DOM/5/4、4/8 FPS、同秒 raw／processed、output firstdraw、preview/output seed+epoch、一次 native320 處理及640放大 |
| 完整 Setup 解包 | 323 項逐 SHA；無 GUI、捷徑或系統登記 |
| 真封裝 App 啟動／搬移／副本隔離 | 44/44；測試 App 及資料已在無程序／無未知檔／雙 SHA 後清理 |

97 項介面測試的下載、硬體選項與橋接回報屬受控 mock；不等同真安裝或 OS 全域鍵。最後錄鍵只驗 DOM focus/blur handler 模擬，不把離屏環境的 focus 當實際鍵盤接受證據。

真 CUDA 推論使用本機 RTX 2080 Super Max-Q；一般公開 base196 約109秒。私人寬景單張來源的 base196 約83.3秒，後續 calm／speaking 約31.3秒，均為暖機／本機數字，非通用 ETA。新版 CPU v2 未另做一次完整大型重算；前版 v1 49格曾在真 CPU 完成約622秒，不能直接拿來宣稱 v2 全平台效能。

## 本機證據與隱私

證據只在 ignored `artifacts/local`；公開程式庫不含來源照片、私人人臉點、影片、權重或生成圖集。

- `calm-import-proof/root-final-node-tests.log`：232 項整合結果；先前 fixture 失敗保留。
- `calm-service-proof/2026-12-05T05-34-10-679Z`：公開真 v2 coordinator／strict import。
- `renderer-import-ui-proof/2026-12-05T05-46-36-403Z`：97項及三張已實看公開素材截圖，合計450,569 bytes；私人 positive 只文字/hash/rect。
- `desktop-start-proof/2026-12-05T05-39-11-417Z`：真主程式17項。
- `bootstrap-full-package-proof/20261205T054218Z-f254d8ab`、`packaged-start-proof/2026-12-05T05-42-43-575Z`：同一完整包與44項；清理收據保留。

私人真鏡頭影片只在本機分析，取一個確實通過原 worker 閉嘴／睜眼幾何的單張影格測試。沒有訓練、上傳、包入安裝包或當共用 motion driver。最後寬景影片是這張真實鏡頭 still 的新渲染；**不是沙龍照已經由 AI 拓寬的證據**。舊 raw-atlas 492項證據保留為歷史；本輪432項另外核對 sensor 後輸出，不混算同一版驗收。

## 尚未涵蓋

Mac 仍無可安裝交付包；沒有新增 Apple Developer 或付費 CI。新版系統鏡頭安裝／移除／重啟、原生會議接收端及會議軟體沒有自動操作，遵守使用者限制。Windows 既有鏡頭曾由使用者確認可收到舊測試像，不能據此宣稱這輪自然度或 Mac 已完成。候選尚未數位簽章。
