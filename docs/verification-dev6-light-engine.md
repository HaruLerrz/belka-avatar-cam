# dev.6 可選輕量引擎與相機質感返修

版本 **0.1.0-dev.6 / de358f06474d**，source `16c2dc953051732a2940cd96f3a17b4cb96dc0cd`，102 個 production inputs。fingerprint `de358f06474dd768ca0a0829b2bfa73b616bd30a36f252f338e1c84dd3eba3ce`。main SHA256 `54a02e3a850b3faec79f1d0cabed8f7c321d39cf9688476074bf961f6d0a29fd`，renderer SHA256 `707b8e7aa4bd80f43c7589f36fc1b4d71eb34a3e8b348a55cfdd2af5e69c8e6e`。

## 1. 可選製作方式

Windows 新增輕量模式，與原版 NVIDIA GPU、原版 CPU 並列。全新 Windows 優先提供輕量模式；已有可用元件或明確選擇時沿用該選擇。切換不會自動下載、訓練照片或改用雲端服務。

輕量模式使用 ONNX Runtime DirectML 與七個 LivePortrait 圖，權重以半精度儲存、實際計算仍為 FP32。無 PyTorch／CUDA 套件；這是同一人像模型的轉換與執行環境精簡，不宣稱更換模型後自然度自動改善。DirectML 的不支援節點允許 CPU 執行，並非整張計算圖全在 GPU。無相容裝置或 session 啟動失敗時明確顯示 CPU 原因。AMD／Intel 尚未做實機全流程驗證。

七圖實際合計 **321,782,067 bytes**；manifest SHA256 `1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33`。完整元件另包含 Python、影像函式庫與 DirectML：ZIP 381,790,103 bytes，展開 580,705,648 bytes，2771 檔。不能把模型大小當成整套安裝大小。Mac 暫保留既有 CPU 候選路線；輕量選項不顯示，CoreML 研究不等於 Mac 實機驗證。

## 2. 實際完整照片製作

本輪使用當時實際選取的 1280×720 canonical，來源 SHA256 `d5ee54e669cc066cccce3dbbfcefc041e4449fe859c8b05bf1cfb45888c14392`。舊 `b74…` 僅為歷史資料，不冒充目前照片。照片與 478 點資料只保留本機，不提交或上傳。

實際 app-bound worker、v5 recipe 與輕量 renderer 已完整生成 108 格資源（idle 8、手動動作各 17、說話 49），99 次神經出圖，**78.860 秒**。自動 DXGI 選擇本機 RTX 2080 Super Max-Q、索引 1；未硬寫 GPU 索引。Torch／InsightFace／203 模型匯入均為 false。這次使用既有 Python＋獨立 DirectML engine，不能代替精簡元件包首次安裝證據。

八檔結果 ZIP **18,477,161 bytes**，SHA256 `20ad13dd23298570b406b5e0df4e04589f60e41f54b4fc4d10501bdce8f50c4d`；解碼資料 **76,740,288 bytes**，低於 96 MiB。私人完整證據：`artifacts/local/light-motion-proof/d5ee-native-v5-full-20261205T1400Z/evidence.json`；該名稱不是執行時間，實際開始 UTC 13:26:30。

與原始 Torch 參考比較：三個代表狀態（中性、轉頭兼眨眼、張嘴）原生 DML FP32 輸出最大 RGB 差 1；半精度儲存版本最大差 2、raw512 平均絕對差約 0.054–0.057／255。半精度儲存有資訊損失，沒有宣稱 bit-exact。

## 3. 眨眼、嘴型與濾鏡

v5 眨眼改採實際時間取樣；4–8 FPS 不會為了保證顯示閉眼而強制停留一格。準備短眨眼所需的中間狀態，新增自然眨眼開關；關閉只停眨眼。低 FPS 仍可能漏過短眨眼，這符合連續時間取樣的限制，不保證每次完整可見。

說話沿用局部嘴部 mask，依目前照片量測 lip baseline；正常 peak 上限 0.14、增量上限 0.09。沒有手繪牙齒或自動微笑，模型可能重建不正確牙齒，仍須本人預覽。沒有音訊同步，也不開麥克風。

新增可選相機質感：關閉／一般／明顯。採空間相關雜訊、陰影較明顯與少量色彩雜訊，維持原生 720p，沒有額外縮成 320p、掃描線、VHS 色偏或背景替換。舊 light／medium 核心保留相容行為；新介面明確選 camera preset。以實際來源在 530px 預覽縮放後，雜訊 RMS 一般約 2.11、明顯約 2.95；亮度與細節基本保留。這是可見訊號與效能證據，無法證明視訊一定被視為真人攝影。

參考：[glsl-film-grain 作者實作](https://github.com/mattdesl/glsl-film-grain) 的粒度及亮度響應、[OBS shaderfilter noise shader](https://github.com/exeldro/obs-shaderfilter/blob/master/data/examples/noise.shader) 的尺度與通道控制。採獨立 TypeScript 實作，沒有加入 OBS 濾鏡依賴或複製 GPL 程式碼。

## 4. 容量與介面

實際舊安裝共 7,732,991,981 logical bytes，製作元件 7,238,164,067 bytes：CPU 約 1.40 GB、CUDA 約 5.84 GB。多數是 Torch／CUDA 函式庫，非只有模型。部分有外部 hardlink，不能把資料夾 logical bytes 當成可釋放實體容量。

新增原版元件釋放：目前照片的 v5 人物完成並保存後，才允許移除已驗證的原版 CPU／CUDA 元件；照片、人物播放檔與輕量元件會保留。不認識的檔案與連結拒絕刪除。沒有自動刪除使用者既有 runtime。

安裝 ZIP 由 app-bound 清單限定 archive 與逐檔 hash、大小、CRC 及安全路徑；解開後的安裝完成代表檔案驗證，`firstInference: NOT_RUN` 不冒充模型出圖成功。選檔、檢查、展開、完成分階段顯示在操作按鈕旁；展開大型檔案時依 bytes 更新，不只依檔案數。

UI 沿用 DESIGN.md 已查閱的三個技能：awesome-design-md 的 Raycast 資訊層級；awesome-design-systems 的 Apple HIG 鍵盤與具體狀態；open-design 的繁中排版及逐步操作。沒有新增字型、框架或另一套視覺風格。

## 5. 驗證與交付狀態

- 全套 Node **349／349** 通過，含 light preference 切換與 roundtrip；0 fail、0 skip。
- native worker 14 項小測試、LightRenderer 10 項、輕量 installer 19 項通過；TypeScript 通過。
- 真實元件 ZIP → production installer → 封包內 Python／DirectML → production motion coordinator／最終 app-bound worker →完整 v5 bank → 真 PNG strict parser → 有界清理 **PASS**。2784 項檢查無失敗；首次安裝 82.102 秒、完整製作 83.492 秒（worker 82.484 秒）。後續安裝沿用已驗元件。
- 真實安裝收據保留 `firstInference: NOT_RUN` 的安裝含義；測試完成後另記 `firstInference: PASS`，不把 hash 核對當推論。此次輸出 18,477,161 bytes、ZIP SHA `a20a0c4a421461edc36010556e956358e2f3f18e7171b1c493207dd3468f23b5`；ZIP 中 PNG 與之前完整出圖一致，ZIP bytes會因時間戳不同。strict importer 解碼 76,740,288 bytes；說話 33 個不同像素狀態，首尾與 padding 通過。
- 私人證據 `artifacts/local/light-real-package-proof/2026-12-05T13-52-02-952Z-aeb68f8d/evidence.json`；全 99 次模型呼叫、actualDevice DirectML，Torch／InsightFace／203 imported false。精準核對 OWNER、兩次 SHA inventory 與 Windows metadata 後清除 622,897,097 bytes／2793 檔／308 目錄；guard 不再存在，沒有留下另一份 581MB runtime。
- 最終未改 dist renderer 的隱藏 mock-bridge 驗證 **77／77 PASS、33 個真實720p樣本**：質感 off／standard／strong、4／6／8 FPS、預覽／輸出hash、眨眼關閉、原版釋放按鈕、實際light-device訊息跨影格持續、ZIP檢查／展開／完成階段 bytes進度與取消通過。其橋接與進度為明確替身，不冒充產品 main／系統鏡頭。
- 最終兩張既有設定卡截圖已親自檢視，共104,353bytes；為避免截圖捲動座標歧義，只在測試中暫時把原卡定位視窗頂部再還原，並非整頁版面驗收。過程中錯誤截圖保留原因收據，909,708bytes失效PNG已逐SHA刪除。所有自有Electron Temp已清。小型來源守衛9／9、4個工具語法檢查通過。
- 未操作前景、實體攝影機、麥克風或會議軟體；未觸發 CI／付費服務。
- Mac 實機、Gatekeeper、模型推論與會議軟體待驗證；不列為完整跨平台交付驗收通過。


## 6. 本機交付檔

Windows完整Setup **197,789,299 bytes**，SHA256 `30693ef796c367add7508a7af38ceb66cdda660d04cffa379dfb332286c6d4bf`；payload 327 檔，展開 439,684,384 bytes，純archive驗證與無GUI installer verifier通過。沒有啟動使用者產品或替換既有 data。

輕量元件ZIP **381,790,103 bytes**，SHA256 `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338`。Windows兩份全新下載合計 **579,579,402 bytes**；主程式＋輕量元件展開合計約 **1.02GB**，另加人物及照片。不能把主程式198MB說成首次全部需求198MB，也不把382MB模型元件說成20MB。原版CUDA仍可選，非預設必裝。

| 本機檔案 | bytes | SHA256 |
| --- | ---: | --- |
| Windows Setup `Belka-Avatar-Cam-0.1.0-dev.6-de358f06474d-SetupUI1-win32-x64-Setup.exe` | 197789299 | 30693ef796c367add7508a7af38ceb66cdda660d04cffa379dfb332286c6d4bf |
| Mac Apple `belka-avatar-cam-0.1.0-dev.6-de358f06474d-macOS-Apple-arm64-candidate.zip` | 159914669 | fcc7047a14b61dfac369f2cd08684cc6e586059ee7df820414115c354cb9fc35 |
| Mac Intel `belka-avatar-cam-0.1.0-dev.6-de358f06474d-macOS-Intel-x64-candidate.zip` | 164370363 | 9ec545a293d3ecf93964c41d41bc51e4f908eadd6986d36e654af316c5723f06 |
| Windows輕量元件 `Belka-Light-win32-x64-onnx-v1-8d95d0d36c26.zip` | 381790103 | 2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338 |

兩Mac候選各383項／14條內部相對symlink，逐CRC／SHA／Mach-O與mode通過；不代表Mac已執行成功。三平台都含相同新版main／renderer／v5 worker，Windows Light選項在Mac隱藏，Mac保留既有CPU路徑。

舊8ebee三平台binary＋本輪中間WindowsZIP按預先核對的確切大小／SHA移除 **718,284,251 bytes**，實體unique bytes同量。只保存小收據；新EXE與唯一LightZIP從cache搬入release，沒有再複製382MB元件或保留大型舊版備份。release最後約904MB（所有平台＋可選元件），低於1.2GB；每個主程式低於200MB。每人只取自己平台，Windows輕量首次兩份約580MB，Mac不下載Windows輕量ZIP。

[機器可讀驗證摘要](evidence/dev6-light-engine-summary.json)分別列出軟體、真實本機模型、封包與目標OS驗收範圍。這些檔案只在本機提供，未上傳GitHub Release或觸發CI。
