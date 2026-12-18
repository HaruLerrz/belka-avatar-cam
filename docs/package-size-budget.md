# 下載體積預算與減量待辦

## 1. dev.4 採用的交付方式

2026-12-05 使用者已明確選擇：主程式盡量控制在 20–200 MB，首次使用時再由同一介面說明並下載公開依賴與現成模型。本版採 200,000,000 bytes 的安裝檔硬上限，release 目錄總量硬上限 1,200,000,000 bytes；不再產生含整套 ML runtime 的一般使用者大包。這是已實作的交付策略，不將拆包描述成總下載消失。

最終主程式 ZIP 實際為 194,932,678 bytes；獨立 Setup 為 **195,029,214 bytes**，已通過完整實裝與封裝程式啟動核對。首次 AI 元件另下載 **789,711,373 bytes**；安裝 payload **1,395,437,567 bytes**，下載加展開尖峰上界 **2,189,343,244 bytes**，主程式與個人素材另計。單一 Windows Setup 在這個預算內提供完整主程式與桌面／開始功能表入口，不依賴被刪除的舊版資料夾。

公開來源為固定版本的 CPython、18 個 CPU wheels 與五個 LivePortrait 模型，逐檔大小與 SHA-256 固定。程式不連自建付費服務，不帶私人 token，不要求同學裝 Python／NVIDIA 或提供 API 金鑰。介面先列大小與用途，由使用者按下按鈕後才下載並製作動態；元件與人物結果會重用。下載、展開、驗證及載入檢查分階段回報，可取消與重試。

新的實際安裝證據已證明 production Node coordinator 與 Python installer 能用固定來源快取完成 CPU 元件安裝、原子發布與再次重用，沒有啟動鏡頭。這次走已存在的完整 SHA 快取，因此不宣稱已實際重新透過網路抓完 790 MB；24 個公開網址的 HEAD metadata 與檔案大小另有核對。完整 CPU 動態與安裝檔最後結果見新版驗證紀錄。

以下 dev.3 表格與精度實驗保留為歷史量測。使用者已選擇按需下載，未採用未驗證的 INT8／FP16 模型作正式替換，也不把較小 feature 誤差當成人像品質通過。

## 2. 已量測的 Windows dev.3 基準

- 候選：`release/belka-avatar-cam-0.1.0-dev.3-native-20261204T184138Z-win32-x64.zip`。
- 來源 commit：`561b24fc5cf6269e30374bfcb02d1f4c15d9ad61`。
- ZIP：**938,405,536 bytes**；完整解壓：**1,824,623,368 bytes**。
- ZIP SHA-256：`61ae4fc3cd332d27a6cee1d35f57b8f825f7ca59805c0050b86d3664c27c1cf8`。
- 獨立靜態封裝稽核：`artifacts/local/windows-zip-audit/audit-20261204T184845Z/evidence.json`。稽核沒有執行產品、安裝程式、鏡頭或會議軟體。

下表的 MB 均為十進位（1 MB = 1,000,000 bytes），依 ZIP 中央目錄的檔案大小／壓縮大小歸類，顯示值四捨五入至小數第三位。這是已存在封裝的量測，未產生精簡新包。

| 內容 | ZIP 內壓縮 MB | 解壓 MB |
| --- | ---: | ---: |
| 五個 LivePortrait 人像模型 | 485.054 | 522.320 |
| Python 備料環境 | 256.327 | 871.772 |
| Electron | 158.559 | 375.002 |
| MediaPipe 模型 | 18.476 | 20.130 |
| App | 6.545 | 22.065 |
| 原生鏡頭 | 0.582 | 1.214 |
| 授權、來源、收據等 | 9.134 | 12.119 |
| ZIP 封裝結構 | 3.728 | — |

模型與 Python 合計約 **741.381 MB，占下載約 79%**。它們主要供從照片產生動態素材，並非每日播放必須持續運行的元件。模型五檔壓縮大小精確合計為 **485,053,987 bytes**，原檔合計 **522,320,239 bytes**。

## 3. 拆包的效益與限制

可評估把一般播放主程式與首次照片備料元件分開提供，並在同一 GUI 中處理缺件、匯入／下載、進度、取消、重試及自動續做。使用者不應被要求執行命令、安裝 Python 或自行編輯 JSON。

已有本人動態包的同學可只取得播放端及其個人動態包。自行從照片首次備料者仍需完整的模型與 Python；只拆包不會降低這類使用者的總下載。現有約 190 MB 播放端／約 748 MB 備料元件是拆分概算，尚無對應新封裝與驗收，不能宣稱已交付較小版本。

使用另一台電腦協助準備後再匯出本人動態包，需要使用者自行決定是否移交照片，也會產生準備者的工作量。不能把這項安排當作所有同學都能輕鬆自行準備的證據。一般生成式 AI 也尚未被驗證能直接產生程式目前嚴格要求的動態圖集包。

若要提供按需下載，需先有合適且經授權的工件來源與 App 內固定的完整性依據。私有 GitHub 下載權限不能靠內嵌個人 token 解決。沒有適合來源時，可先評估 GUI 匯入已驗證元件 ZIP，仍須保持選照片後能接續完成的完整流程。

## 4. 模型儲存減量的隔離實測

上游固定來源 commit `9b294b3d0536135442ea73cb01e6cb3ca7029dd3` 的 `src/utils/helper.py`，先建立預設 FP32 模型，再以 `load_state_dict` 複製權重。因此可評估只把 checkpoint 儲存為 FP16，載入後繼續用 FP32 CPU 推論。

本次只用已存在的 CPU PyTorch 2.14.1，在記憶體轉換最小 appearance 模型；沒有修改原模型、既有 runtime、封裝或產品碼，也沒有保存新的完整權重集。

| 最小實測 | 原 FP32 checkpoint | FP16 儲存 checkpoint |
| --- | ---: | ---: |
| checkpoint bytes | 3,387,959 | 1,708,201 |
| 單檔 ZIP DEFLATE9 bytes，含小型 ZIP 結構 | 3,127,097 | 1,562,819 |
| strict 載入 | 通過 | 全部鍵匹配 |
| 載入後模型狀態型別 | FP32／int64 | FP32／int64 |

同一張既有中性 fixture 的獨立 appearance 前向輸出全部有限值；feature 相對 L2 差 **0.00355377，約 0.355%**。此為有損的權重精度變更，沒有測完整五模型最終人像；不能由這個 feature 數字宣稱畫質無損、自然度通過或 Mac 相容。這次結果來自隔離工具執行輸出，尚無獨立可重跑的轉換／品質驗收工件。

五檔原 tensor 合計 522,091,664 bytes；全部浮點縮為兩個 bytes 的純儲存估算約 261,045,944 bytes，尚未計算 checkpoint 中繼資料及必要例外。stitching checkpoint 包含未用於推論的 optimizer state，其中 20 個 step scalar 值為 474,458，超過 FP16 上限 65,504。不可對整份 checkpoint 無差別遞迴轉 half。後續可先保留整個小 stitching 檔為 FP32，或只留下上游實際讀取的 `retarget_shoulder`、`retarget_mouth`、`retarget_eye` 三組推論 state_dict，並完整記錄剔除範圍。

若其他模型壓縮比例接近 appearance，整包可能由約 938 MB 降至 **約 696 MB**；再加上下一節的裁剪候選，可能接近 **610 MB**。兩者都只是未完成的推估，尚無新包、完整推論／品質結果或實測下載總量，不是交付數字或承諾。

`safetensors` 本身不會減少 FP32 浮點位元數，主要影響載入格式與 pickle 風險；轉換仍需配合載入器、驗證與來源收據。INT8 需要更深入的相容性及臉部品質評估，目前沒有進行。對最小 appearance 改用無損 ZIP-LZMA 只再省約 20 KB，不能靠改封裝格式解決主要體積。

## 5. 裁剪候選與來源邊界

只讀稽核辨識的裁剪候選聯集約 **85.445 MB 壓縮／293.053 MB 解壓**，尚未驗證可安全移除。候選包含安裝工具、殘餘 headers／建置原始檔、tests／pyc、文件範例、Tcl/Tk／IDLE、非使用語言 Electron locales，以及 SciPy；不能重複加總彼此重疊的目錄。

SciPy 現在因上游 helper 頂層匯入 `ConvexHull` 而必須存在；該符號只供 `calc_motion_multiplier` 使用，在目前已包裝來源及 worker 未找到此函式的呼叫。將匯入延到函式內是可評估的最小來源修改；完整 SciPy 壓縮約 **44,539,265 bytes**，但現況直接刪除會造成 import 失敗。這項數字已包含在上述候選聯集中。

保留獨立授權樹與必要相容性 DLL。任何裁剪、載入器或權重變更都須重建來源及逐檔 SHA 收據、記錄修改來源，並於隔離 runtime 執行實際 CPU 推論；不修改舊封裝來覆蓋失敗或歷史證據。

## 6. 後續優先與驗收條件

| 優先 | 必須完成的工作 | 完成依據 |
| --- | --- | --- |
| 1 | 修復目前可用性問題，確認從本人照片開始的 GUI 流程，保留本體積需求為未完成 | 真正產品流程的版本與結果；不能只測公開 fixture 或隱藏 renderer |
| 2 | 在隔離 runtime 試做安全依賴裁剪，先處理可證明未使用的部分 | 實際 CPU 完整備料、取消／重試、逐檔驗證與授權完整；新包實測大小 |
| 3 | 評估播放／備料分包與素材重用，接入同一 GUI | 首次缺件可續做、已有動態包可直接播放、損壞元件可辨識；逐情境列總下載與解壓需求 |
| 4 | 解凍後才試做 FP16 儲存衍生權重，保留 FP32 推論 | 官方來源 SHA、轉換規則／程式版本、衍生 SHA、載入後 FP32 斷言、相同姿態完整輸出 A/B 與自然度覆核 |
| 5 | 依實際取得的零新增付款資源完成跨平台交付 | Windows 與 Mac 各自編譯／安裝及原生鏡頭、完整照片流程與會議軟體實測；未測架構繼續標待驗證 |

最終下載說明必須分列主程式、首次必需元件、可重用素材、下載總量、解壓與暫存需求，以及一次性照片準備的實際時間。不要把下載延後取得寫成總量減少，不要用單幀推論時間估作完整備料時間。

目前沒有新的尺寸硬上限或減量達標結論。恢復體積實作時先量測新產物，再根據完整流程、自然度及跨平台驗收，判斷是否有足夠價值讓同學下載。

## 7. 明示首次下載決策與真安裝驗證（2026-12-05）

使用者後續明確接受較小的主程式，首次執行時由 GUI 說明本機 ML 元件、來源、下載與磁碟需求，再從既有公開固定來源下載並安裝，之後重用。這個決策改變取得時機與操作流程；自行用本人照片備料者仍需完整元件，不能宣稱拆包降低總首次下載。FP16／ONNX 量化研究保留紀錄，目前沒有採用為正式備料路徑。

Windows x64 固定安裝清單位於 `tools/runtime-bootstrap/runtime-manifest-win32-x64.json`：

| 項目 | bytes | 說明 |
| --- | ---: | --- |
| 首次完整元件下載 | 789,711,373 | CPython、18 個 CPU wheels、5 個官方人像模型；未扣除開發機原有 cache |
| 安裝 payload | 1,395,437,567 | 12,548 個固定檔案的精確合計 |
| 收據保留上限 | 4,194,304 | 完整安裝收據與小型就緒收據 |
| 安裝磁碟峰值上限 | 2,189,343,244 | 保留下載 cache＋payload＋收據；主程式自身空間另計 |

主程序負責 portable CPython、相同 manifest 的單一 pending／cache、進度、取消、原子 CURRENT 指標與安裝後重用。Python 安裝器不使用系統 Python、Git 或 pip resolver，不啟動鏡頭，不做模型推論；下載固定公開 URL 並逐 SHA 檢查，只把清單允許的內容寫入 pending。隨附約 2.86 MB 的來源／原五個 worker／授權／CRT 小資源，使用者不需安裝 Visual Studio。成功啟用後，只清理由此 manifest 驗證的下載檔，取消則保留可重試部分。

`COMPONENT-READY.json` 與 `RUNTIME.json` 使用獨立安裝 schema；快速 CPU imports 通過不等於已完成人物動態。收據明列 `cpuNeuralFrame: NOT_RUN`，首次真正備料另外驗證。

真安裝 E2E 使用全新短路徑、已驗官方 cache 的 NTFS hardlinks，沒有重新對外下載或複製既有整份 runtime。首次兩次嘗試保留了 NumPy native import 停住的失敗／stack：相同 payload 的獨立對照在沒有 blocking stdin listener 時約 5.23 秒完成全部 CPU imports，加回 listener 即重現停住。安裝器已移除背景 stdin reader，取消由 Node 的自有子程序機制處理。

修正後在同一份 pending 重驗並完成真 CPU imports、CURRENT 發布、installedReady 與第二次重用：

- 安裝 manifest SHA：`a6b847ee3c58dcbf41327a838fcf2391a0f156f592823df4dc1d87a20463487a`。
- 證據：`.cache/ri-proof-4b8f21c6/evidence-retry-3/evidence.json`。
- Node 下載呼叫與 Python 外連 attempt 均為 0；全部原始 cache／bundle 來源後驗 SHA 不變。
- 實際新資料邏輯合計約 1.404 GB，含 cluster／metadata 的新增配置上界約 1.453 GB，低於該次 1.6 GB 暫存預算；hardlink 邏輯量另列，未當作新增實體。
- 第二次 install 重用耗時 32 ms，沒有新增 spawn；成功後曾保留 runtime 供完整 CPU 動態驗證；驗證通過後，該新增測試副本已按清單移除，原 runtime 保留。

上述 E2E 證明安裝與重用，沒有代替全新網路下載實測、完整 196 格 CPU 備料、人像自然度、真 App／會議軟體或 Mac 驗收。新 Node 專用啟動 deadline 與取消修正另有小型測試，並以已發布 runtime 完成 0 spawn／0 download 重用核對：`artifacts/local/runtime-bootstrap-proof/node-final-reuse-20261204T233638306Z/evidence.json`。

最新完整 CPU 196 格已在 1,393.80 秒完成，實際使用 CPU；新的 195.03 MB Setup 完整實裝與 packaged app 啟動通過，詳見 [dev.4 驗證紀錄](verification-dev4-bootstrap.md)。上述歷史「尚未」敘述保留其當時邊界，不取代本版紀錄。
