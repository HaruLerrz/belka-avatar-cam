# 架構與選型

## 完整場景與輸出取景

來源照片完整保存至內容定址的 source-scenes，再以完整場景參考執行兩階段 AI 工作流。階段 1 只取得完整不透明場景、由使用者確認；階段 2 只從已確認場景拆出 F/B。SceneReference 同時指向 layers scene ID、approved photo ID 與共用 FrameView。新人物的 `full-scene-v1` 將完整人物層和背景等比放入同一張 1280×720 模型畫布。保留原圖，必要時等比縮小給 AI 的整張 PNG。模型畫布的補邊不屬於可用取景。

小窗透過限定的 preload 讀取目前場景縮圖與機位。主程序驗證視窗、工作階段、場景代次及操作欄位。移動只廣播含序號與時間的取景值。主預覽與輸出共用單調時鐘，依時間取樣，同步移動已合成的畫面，最後套用鏡頭質感。縮放時只把有效場景放入取樣畫布，避免邊緣內插混入模型畫布的補邊。同一個合成幀只需上傳一次，人物貼片或姿勢有變化便更新。直接拖曳立即取代舊指令。切換機位從當前位置開始，在 0.5 秒內平滑內插中心及倍率倒數，連點只保留最新目標。

`scene.view` 是人物備份中的原構圖。即時位置只在本次工作階段使用。三個命名機位另存於本機 `camera-shots`，以分層素材、已確認場景及人物來源三個識別值的組合雜湊分組。只有儲存、改名、更新或清除會寫入此檔案。已變更或無法辨識的檔案保留原狀。

主程序在 motion:prepare、avatar:set、output:start 都查三張原圖，不以介面按鈕停用作唯一門檻。固定位置的 WORKFLOW.json 保存 scene/layers 階段，重啟可續作。人物備份包含 motion.zip、完整場景、透明人物、無人房間與取景參照，來源 SHA 逐張驗證。舊 zip 可讀，缺少 approved scene 時請補上已確認的完整場景。下方早期單照片／遮罩架構保留為歷史背景。

本文說明各元件在照片準備、播放和鏡頭輸出中的分工。作業系統與接收端的測試結果分開記錄。

## 1. 共用核心

| 區塊 | 初版方向 | 邊界 |
| --- | --- | --- |
| 桌面介面與生命週期 | Electron＋TypeScript | 自訂快捷鍵、檔案選取、輸出狀態與 helper 管理 |
| 一次性臉部定位 | MediaPipe Tasks Vision 的 Web IMAGE mode | 圖片定位，產生固定座標資料；不開啟實體攝影機 |
| 動畫 | WebGL renderer，優先驗證 Mesh Avatar Studio runtime | 真人照片分層與自然度是首個技術驗證項目 |
| 動作控制 | 共用控制器＋renderer adapter | 待機、一次動作、toggle、幅度限制與平順轉換 |
| 鏡頭輸出 | Windows MF source＋原生 broker／Mac 官方 OBS Camera Extension＋pyvirtualcam | 原生元件與授權橋接隨 OS／CPU 架構打包 |
| 高品質備料 | 可替換的一次性素材產生 adapter | 核對模型與偵測器授權後使用；播放不逐幀依賴大型生成模型 |

先用既有引擎完成真人照片樣片，記錄可重用部分及差距。只有觀察到具體限制時才提出替換 renderer 的工程決策。

## 2. 資料流

1. 本機選圖 → EXIF 轉正 → 保存完整場景與兩層原圖 → 等比對齊模型畫布並記錄 SHA-256。
2. 偵測器 → 人臉與眼口區域 → 確定性的座標換算 → 分層／遮罩與 rig。
3. 需要補素材時 → 生成 asset plan／遮罩工作包 → 驗證回覆 → 產生實際圖片 → 尺寸與幾何檢查 → 預覽確認。
4. avatar 素材 → 動作控制器 → WebGL 離屏渲染 → 完整影格 → 有界 BVC1 IPC → 原生 broker／producer → 自有虛擬鏡頭。
5. helper 回報本機裝置、影格尺寸、實際送幀與錯誤 → UI。會議軟體是否收到畫面由目標應用實測確認。

avatar 素材快取鍵包含 canonical source hash、模型版本、rig 版本與準備參數；版本不同時明確失效並重新準備。

## 3. 畫面輸出與程序通訊

- 初版沿用 WebGL 的 GPU 渲染，透過 Electron offscreen bitmap 取得畫面。GPU 到 CPU 的複製成本列入量測。
- 使用二進位 buffer 傳遞影格，避免逐幀 PNG／base64。協定需記錄版本、序號、時間戳、寬高、像素格式、stride 與 payload 長度。
- Node stream 的 chunk 不能當作完整影格。接收端依 header 與長度組裝，驗證不合法尺寸／長度，並限制最大記憶體。
- 固定明確的像素格式，例如 BGRA8 或 RGB24；由 adapter 處理 channel order、alpha 合成與 Retina 尺寸。
- 每次送往鏡頭的是完整畫面。若收到 dirty region，先更新完整 frame buffer。
- 渲染與送幀各自計時。每次輸出由已驗證的 FPS 上下限獨立抽選目標值，同一設定交給離屏 renderer 與 helper；動畫按單調時間推進。畫面未更新時，helper 仍按設定節奏送最近一張有效畫面，統計新輸入幀與重複幀。
- 關閉背景節流並驗證最小化行為；只在輸出期間維持必要渲染，停止後釋放資源。
- 佇列採固定上限。預設選最新有效影格；啟用短緩衝時按時間戳選幀並淘汰過期資料。
- 啟動握手區分 helper 已啟動、裝置已開啟、第一幀已送出、正在送幀。訊息具有 request/session ID，重試不重複啟動占用鏡頭。
- stdout 僅供結構化 helper 回覆，診斷走 stderr。停止含逾時與有界清理，退出後檢查 helper 已結束。
- IPC 數值、檔案與動作指令須驗證；renderer 透過有限 preload API 使用原生功能，保持 context isolation。

## 4. 鍵盤與動畫

- Electron globalShortcut 用於背景一次動作／toggle；不能假設它提供全域 keyup。
- 註冊失敗時顯示衝突並可改鍵；保留系統常用快捷鍵。退出或停用控制時解除註冊。
- 動作控制與輸出生命週期分離；手動姿態按明確優先序和待機動作合成，完成後平順回到待機。
- 開發測試使用固定 seed；日常運行可改 seed。平滑、幅度與事件間隔由同一設定來源提供。

## 5. 平台與首次設定

Windows 11 x64 使用自有 CLSID 的 MF software source，不依賴 OBS。Windows 10 缺少 DirectShow 後端。macOS 13+ 候選使用免費官方 OBS Camera Extension＋pyvirtualcam0.15.0 預編譯 adapter，首次引導啟用，日常由 Belka 直接送幀。自有 Mac source／sink extension 與 Node-API bridge 保留為開發用原始碼。詳見[平台鏡頭流程](native-camera-workflow.md)。

主程式只解析固定位置的自有元件，唯讀檢查不建立鏡頭或觸發權限。介面的明確安裝／啟用操作才開啟 OS 流程。Windows 正式包不接受環境變數切回 OBS；Mac 候選使用主程序固定的 obs-cmioextension 路線，與本機 CPU 元件共享一份隔離 Python。鏡頭登記、helper／裝置啟動、第一幀及會議接收分開記錄。

本機發布、source 接收、會議軟體顯示分開記錄。會議軟體與組織政策仍可能限制虛擬鏡頭；相容性依各平台與接收端確認。

## 6. 生成式素材與授權

- schemas/asset-plan.schema.json 是準備階段的工作單契約，不是 Mesh Avatar Studio rig 格式，也不是圖片生成模型的回覆格式。
- 座標與遮罩由程式準備；AI 引用固定 region ID。精確位置需要修正時進入可覆核流程。
- Schema 檢查型別、允許值與結構；來源等值、ID 唯一、檔案存在、圖片尺寸、hash、遮罩與幾何一致性由程式另驗。
- 圖片生成成功須有實際檔案回執；工作單 ready 僅描述規劃狀態。
- Mesh Avatar Studio 的官方流程有選用專有圖像生成的部分；此專案基礎備料流程不得默默啟用該服務。
- LivePortrait 可作一次性備料候選，但原套件內 InsightFace 預訓練權重有非商業研究限制；採替代偵測器與權重時逐項核對。
- pyvirtualcam 採 GPL-2.0，Electron／候選 renderer 的授權分別記錄；不得將全部依賴概括標成 MIT。

## 7. 已查官方來源

- [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker?tab=Web)
- [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)：官方目標為插畫，真人照片效果需本專案驗證。
- [Mesh rig 欄位](https://github.com/shinshin86/mesh-avatar-studio/blob/main/docs/rig-fields.md)／[素材格式](https://github.com/shinshin86/mesh-avatar-studio/blob/main/docs/format.md)
- [Electron 全域快捷鍵](https://www.electronjs.org/docs/latest/api/global-shortcut)／[離屏渲染](https://www.electronjs.org/docs/latest/tutorial/offscreen-rendering)／[背景節流](https://www.electronjs.org/docs/latest/api/browser-window)
- [pyvirtualcam](https://github.com/letmaik/pyvirtualcam)／[OBS 虛擬鏡頭設定](https://obsproject.com/kb/virtual-camera-troubleshooting)
- 會議軟體的鏡頭選擇與虛擬鏡頭政策，請依實際接收端說明及組織管理設定確認。
- [LivePortrait](https://github.com/KlingAIResearch/LivePortrait)／[授權](https://github.com/KlingAIResearch/LivePortrait/blob/main/LICENSE)／[MediaPipe 替代分支](https://github.com/kijai/ComfyUI-LivePortraitKJ)

以上來源用於確認候選元件能力；版本變更與本專案整合結果需於施工紀錄更新。

## 8. 2026-12-05 真人動態路徑修訂

使用者退回舊 Mesh Avatar 的固定內側遮罩效果及 NASA 笑容素材。預設改為一次性 LivePortrait 人像備料，再播放有界 PNG 圖集；舊 mesh 資料保留作歷史快取，主程序拒絕直接輸出，沒有失敗時默默回退的路徑。

本機選圖與同次 MediaPipe 478 點 → 中性表情強訊號修復引導 → 固定 Python worker → 官方五個人像模型 → source-bound 的四動作圖集包 → 純 Canvas 按單調時間取格 → 原有 BVC1／原生鏡頭。一般播放不載入 Python／PyTorch；一次性準備提供 CPU 路徑及進度／取消，不把有 NVIDIA GPU 作為使用前提。

source.png、motion.json、idle／nod／look-left／look-right.png 共六檔，逐項驗來源 SHA、實際 PNG、RGBA8 共用中性錨點、未用格及總解碼預算。每次輸出共用同一 clock epoch，開始／停止過渡時阻擋動作，最新意圖取代舊意圖；回中性選最近端點且不積累佇列。資料驗證與實際外觀仍是不同驗收。

第一個動態包內部為 320×180／12 FPS；原生輸出每次獨立抽選 4–8 FPS。更大的輸出格式目前只放大同一份低解析素材。使用者退回較長的眨眼，對 250 ms／12 FPS 最多一格全閉眼的短試作回覆「好多了」；新候選採該短節奏，每個人物的效果在預覽中確認。

Windows CPU 運算元件和鏡頭元件分開封裝。Mac 自有延伸功能目前只有原始碼，需在 Mac 編譯、簽章與測試。現有 Mac 實驗版使用官方 OBS 鏡頭元件。

## 9. dev.4 元件按需安裝

主程式保留輕量分析與已完成素材的播放器。`component-installation.ts` 由可信 main process 管理固定 manifest、CPython 下載／安全展開、單一 Python installer 子程序、下載與安裝進度、取消、啟動逾時及原子 CURRENT 指標。installer 在私有 pending 目錄核對 CPU wheels、來源、CRT 與模型；ready 收據同時綁定完整 manifest 與 runtime 檔案清單。正常程序不透過 shell、pip resolver、系統 Python 或帶私人 token 的伺服器安裝。

初次安裝後僅切換已驗證 runtime，再由相同照片的 pending job 接續製作動態。下載或動態工作期間鎖定衝突操作；取消不開啟 partial runtime，不刪未知私人檔案。工作完成後保留人物素材並清理 per-frame 暫存。獨立 Setup 只安裝主程式，首次動態元件另在 GUI 明示下載。Windows 和 Mac 分別保存元件清單與執行結果。

## 10. 原生 720p 返修路徑

當前 `lp-native-camera-v4` 不再使用第8節的320p全景圖集。已安裝的固定五個core worker與模型保持原樣，App隨附的native worker從512×512神經人臉結果直接貼回來源尺寸，再以原viewport產生1280×720；沒有320p中間影格。中性重建基底統一眼形及姿勢，來源PNG另存並保持原bytes。

動態包為來源PNG、完整720p中性PNG、manifest及五個局部圖集，共八檔。每段region取實際像素差的聯集，每個格子以region尺寸存放；全景只存一張，播放器每幀先畫完整neutral再貼局部格子。PNG檔案hash、全景RGBA hash及cropRGBA hash分開核對，所有首尾和padding必須等於共用neutral對應crop。來源、全景及全部padding解碼合計仍限制96MiB；這是素材解碼預算，不是整個程序或一次性PyTorch峰值記憶體。

六格idle是neutral、閉眼、半開、兩個極小頭部姿勢、neutral的資源，不按順序重複播放。共享seed／單調epoch／實際輸出FPS選擇不規則事件；4／6FPS閉一格就開眼，8FPS以上才使用半開格。小幅動作來自稀疏姿勢取樣，沒有另外建立全身或胸部呼吸模型。頭眼方向採本人自身左右，App自拍預覽只以CSS鏡像，送出的像素保持正常方向。

原生Canvas合成之後在720p加入有界輕微Y/C細雜訊，不重取樣、不改幾何、不累積上一幀、不統一壓暗。只有使用者手選較小輸出時，才於最後依設定縮放。Windows與Mac共用此播放器及native備料；Mac候選仍以CPU準備，沒有暗中回到舊320p worker。


## 真前景動態合成

`foreground-patches-v2` 使用真straight RGBA人物F/A和完整固定背景B；neutral.png為人物前景，source.png保留不透明原始合成來源，body-background.png為1280×720房間。前景中性檔同時作body metadata alias，不重複解碼。全7clips/11files仍受96MiB解碼、32MiB匯出限制；保留v1讀取相容，但controller僅讓真圖層啟用身體姿勢。

同一來源先以現有本機worker製作不透明C_t，再轉前景texture delta：F_t=F_source+(C_t−C_source)×smoothstep(.98,1,A)，alpha始終等於原人物輪廓。半透明髮絲不帶入舊房間或模型估計背景；A0清除隱藏RGB，局部首尾與padding精確綁定中性crop。主程式用有界PNG8 codec保持straight RGBA，避免native bitmap premultiplication破壞hash；來源、全景、region及PNG bytes各自綁定。

Canvas每次用中性F開始，清除局部region後取代透明動作patch，不累積兩份半透明頭髮。WebGL每個texel先premultiply，再內插F/A、做有限人物變形，最後只合成一次F over固定B；不混入原合照，0姿勢亦合成真圖層。背景不重取樣。GPU不可用時Canvas靜態F+B維持頭眼嘴，身體停用並回報。最後才做現有CCD/數位訊號濾鏡及輸出縮放，輸出與鏡像預覽共用時鐘。
