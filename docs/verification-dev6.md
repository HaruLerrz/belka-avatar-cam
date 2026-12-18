> 此文件保留先前候選的歷史證據；最新8ebee20返修及封裝見[原生720p驗證](verification-dev6-native720.md)。

# dev.6 46f88690713e Windows 候選驗證

目前本機交付為 **Windows 11 x64 完整安裝檔，197.05 MB**。使用者已肯定普通房間 AI prompt 的方向，仍指出人物光影像合成；本輪沿用同一房間修光並加入即時成像 B。這不代表最終動態自然度、這版會議軟體或 Mac 已驗收。

## 同一份交付來源

- 版本 `0.1.0-dev.6`，標題 hash `46f88690713e`。
- Production commit `b105d62171c81c6d21aecfdb53891e10b8eb6fb8`，82 個 production 檔 fingerprint `46f88690713e09d28b0983488dfe73fc6488b3d5e950174954470fe1002c69dd`。
- Renderer SHA256 `75a52a9ed105de3bef1041953a3c94a04f3afa0f4d69aa99ea73382ca9b7894e`；原生／頁面標題、badge、封裝及證據一致。
- `Belka-Avatar-Cam-0.1.0-dev.6-46f88690713e-win32-x64-Setup.exe`：**197,047,866 bytes**，SHA256 `b01954fa1583518d34c6c8653c59736ad0bc4e9187adba4cfa89ad121f5fa060`；323 個 payload 項目，展開 **438,198,493 bytes**。
- release 只留一份完整 Setup 與小指南／收據；中間 ZIP 已核 SHA 移除。原始建置收據的 cache staging 敘述保留為歷史，最新位置以 `delivery.json` 為準。

一般照片流程的「儲存參考照片」現在直接匯出來源 PNG，附給 AI 即可，不需解壓縮；進階 eyelid 素材仍保留 ZIP。Save dialog 開啟後若來源變更會拒絕舊來源匯出。8 項實際 production IPC handler＋mock Electron 邊界檢查通過；真 main 的17項不開儲存對話框，兩者分開記錄。本次沿用已驗 v3 圖集，不重跑推論或重抓模型。

## 亮色 AI 照片是主線

實際測試「使用者端正亮色 AI 人像＋完整 prompt → 一張不透明 PNG → 程式分析 → 本機 neural v3 → 真 renderer」，沒有用真鏡頭 still 冒充 AI 拓寬成果，也不要求先錄影片。

Prompt 要求稍廣的普通筆電鏡頭、保留上半身與房間、一般整潔實用環境，避免沙龍照、景深、室內設計展示間與刻意雜亂。人物及房間共用光線方向、曝光、白平衡與陰影；保留身份與明亮程度，不強保留與房間不合的棚拍光。既有房間修光保留家具與構圖。使用者肯定第二版方向，第三版沿用同房間修光。

來源檢查依 worker 真正的16:9 crop 擋過近、裁臉、極端偏上，不把私人影片的頭部位置、臉比例、暗度或背景當全體規格。jaw score 低仍另驗 pixel 嘴縫／眼睛；技術錯誤提供重試，不推給使用者換圖。

## 安靜待機、說話與即時成像

`lp-neutral-speaking-v3` 待機16秒193格中187格逐 RGBA 等於中性錨點；其餘六格為兩次短眨眼的三個真 neural 眼皮狀態。固定眼區外像素相同，不自動擺頭、掃視、微笑或動嘴。

說話正常 peak 依照片本身嘴縫為 `min(.10, sourceBaseline + .04)`，不拿個人影片精確口型當通用目標。仍由 neural 模型生成，不塗黑口腔或2D拉伸。5切換說話、4或其他動作停止，無麥克風及音訊同步。v1／v2會更新；只在 PNG SHA及尺寸完全一致時沿用既有手動圖集，PNG重編碼不保證免算。

Preview/output 共用 epoch、speakingSince、seed 與 sensor B：320×180 → 中心對齊240×135 → 320×180，半尺寸色度、微量灰階grain、Y/C量化及4Hz時基。不疊 Gaussian blur、不整體壓暗、不造景深／晃動，不反覆處理前一幀；320處理後才放大。濾鏡不能補出來源缺少的房間、透視或一致光線。

## 安裝、硬體及費用

對外統一稱安裝，可選資料夾，旁邊data跟隨搬移。相容 NVIDIA建議GPU；AMD／Intel顯示實際卡名並明說使用較慢CPU。混合內顯／獨顯不漏掉 NVIDIA。容量先揭露；操作旁一組進度，主要ETA、次要已用時間及取消；成功／失敗／重查同步清除舊訊息。

| 全新首次元件 | 下載 bytes | 安裝後 bytes | 安裝時預留 bytes |
| --- | ---: | ---: | ---: |
| CPU | 789,711,373 | 1,395,437,567 | 2,189,343,244 |
| NVIDIA GPU | 3,284,885,731 | 5,838,967,820 | 9,128,047,855 |

主程式、人物及OS開銷另計。CPU installer／manifest及五個既有neural workers未改。既有GPU runtime逐SHA搬入使用者data，沒有複製第二份或重抓模型。

使用現成模型推論、不訓練照片。沒有啟動付費API、伺服器或CI；工作流只手動且job `if:false`，未dispatch或merge。外部AI依使用者自己的平台方案；本次QA曾明確透過內建imagegen處理這張AI人像，不能概稱所有QA圖片均未傳給生成服務。

## 分別驗證的範圍

| 檢查 | 結果與範圍 |
| --- | --- |
| TypeScript／build | PASS，同一fingerprint |
| Node | 241/241；v3、B、framing、來源綁定、安裝與快捷鍵 |
| Python動作契約 | 12/12，無模型／裝置 |
| Build fingerprint | 3/3，跨位置、內容、換行／排序 |
| 真main/preload/renderer | 17/17，原照與AI附件交接，未開輸出 |
| 真renderer UI＋mock bridge | 98/98；真PNG分析；下載／硬體橋接為mock，不是OS安裝或全域鍵驗收 |
| 真AI照片GPU base＋v3 | base196 84.723秒、calm／speaking29.673秒，七檔strict import；本機RTX2080 Super Max-Q，無新增模型下載 |
| Sensor B | 13語意、13browser／pixel、3Node parity；本機software全pipeline median13ms／p95 16.5ms，不保證低階機同效能 |
| 真AI照片renderer | 977/977；4／8FPS、talk／stop／nod、來源gate、firstdraw、共用seed／epoch、raw／processed及320→640 |
| 完整Setup解包 | 323項逐SHA，未開安裝GUI或系統登記 |
| 真封裝App啟動／搬移／副本隔離 | 44/44、3次exit0；自有測試App／data經逐SHA、程序及reparse檢查後清除 |

Renderer fixture使用mock主橋接及受控內容時鐘。影片證明真renderer畫面，不代表OS／會議軟體收到或低階機效能。新版v3未另做完整CPU／Mac大型重算；前版CPU耗時不能冒稱本版效能。檢查數量不等於自然度接受。

完整 Node 檢查曾有一次 negative-archive fixture 的 Windows teardown ENOTEMPTY，語意 assertions 已通過；保留失敗 log，僅為自有測試 rm 加有界重試後完整241/241通過。封裝測試器也曾在啟動產品前遇 Node18／WindowsApps 模組解析 EPERM，保留失敗，改用既有 Node24 測試器後同 guard 44項通過；沒有改 ACL 或產品來源。

## 本機證據與隱私

以下皆在ignored `artifacts/local`，不提交本人圖片、影片、478點、生成圖集或權重。

- `asset-reference-export-proof/2026-12-05T07-22-35-563Z`：8項直接PNG匯出／取消／來源與進階相容。
- `ai-bright-photo-proof/full-node-tests-direct-png-retry.log`：241項；stale fixture失敗另留。
- `ai-bright-photo-proof/source3-full-v3-service/2026-12-05T06-37-38-885Z`：真v3推論。
- `ai-bright-photo-proof/ai-photo-renderer-sensor-20261205T072506981722Z-cba1cedf`：977項、16秒calm→talk→stop及8秒talk→stop→nod實際影片；preview/output分別128/128、64/64逐像素相同。
- `renderer-import-ui-proof/2026-12-05T07-23-25-727Z`：98項、三張已查看公開UI截圖；profile已清。
- `desktop-start-proof/2026-12-05T07-23-23-656Z`：17項。
- `bootstrap-full-package-proof/20261205T072831Z-67737ff6`、`packaged-start-proof/2026-12-05T07-30-01-756Z`：同包323項與44項，清理收據保留。

私人真鏡頭影片只在本機QA比較，不上傳、不訓練、不作必要輸入或出貨driver。舊still432項、raw atlas492項及撤回2e版屬歷史，不混算。fixture的 `privateSource:false` 指未啟用舊私人webcam模式，不表示AI人像可公開。

## 平台狀態

Windows本機完整候選未數位簽章；新版系統鏡頭安裝／移除／重啟及會議軟體未自動操作。使用者曾確認舊測試像可被會議軟體接收，不能外推新版外觀已合格。

Mac免費路線已整合，並封裝Apple Silicon／Intel首測候選159.34／163.80MB：官方OBS Camera Extension＋pyvirtualcam0.15.0。首次須macOS本人核准及一次OBS啟用，之後Belka直接送幀；既有官方鏡頭元件不需另買Apple Developer帳號。工件結構已驗證，Belka自身Gatekeeper、Mac CPU推論、CMIO及會議軟體仍未真機驗證，不能稱完整跨平台驗收完成。詳見[Mac候選實測範圍](verification-macos-candidate.md)。

撤回基準保留於 `docs/history/verification-dev6-2e3eb728dbb6-withdrawn.md`。
