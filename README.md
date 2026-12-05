# belka-avatar-cam

用本人照片製作小幅人物動態，再透過虛擬鏡頭交給 Webex。可用鍵盤與可選置頂的小控制窗調整小幅注視、點頭及說話，Belka 日常播放不開啟實體攝影機或麥克風。Windows 使用自有鏡頭、不需 OBS；Mac 候選路線需要一次官方 OBS host 設定，之後可關閉 OBS。

本輪 **0f8f810bab82** 改用真正透明的人物＋獨立固定房間處理小幅身體微傾，並縮小說話幅度、保留較快節奏。184fa51de134 的連續錄影仍有髮絲與椅背穿幫，舊估計遮罩的身體動作已停用；既有人物的頭部、眼睛與說話仍可沿用。需要身體微傾時，按「準備穩定身體」，依同一介面把指令＋PNG參考照片交給自己的 AI，再一起匯入兩張PNG或ZIP，不需要JSON。新素材改變來源時需重新製作一次動態，已安裝模型可沿用。版本身份及實際大小以隨附 delivery.json 為準。

## 1. 先看這裡

目前版本為 **0.1.0-dev.6，Windows 11 x64 安裝候選＋Mac 雙架構首測候選**：可選安裝位置，程式、模型、照片與設定都放在同一資料夾，主程式不需反安裝器。系統鏡頭另由小型管理程式提供安裝／修復與移除；該系統流程仍待真實 Windows 移除驗收。Mac Apple Silicon／Intel各有約160／165MB的完整ZIP，一般操作見 [Mac 首次使用指南](docs/mac-candidate-guide.zh-TW.md)，尚未完成 Mac 啟動、模型生成或 Webex 真機驗收，**不是已驗證的 Mac 正式交付版**。

一般使用者依平台看 [Windows 使用指南](docs/windows-dev6-guide.zh-TW.md)或 [Mac 首次使用指南](docs/mac-candidate-guide.zh-TW.md)；各版驗證範圍見下方文件。安裝與照片準備都由介面完成，不需要自行安裝 Python、Node.js、處理命令列或編輯 JSON。

## 2. 從照片到 Webex

1. 按「選擇照片」。正面、側面、去背或白底照片都可以先交給程式，原照會先顯示出來。
2. 程式能直接處理時，會顯示「製作人物動態」；需要 AI 協助時，依畫面的三步：**複製 AI 指令 → 儲存參考照片 → 匯入 AI 結果**。將指令和附件交給自己使用的 AI，取回一張包含完整人物與背景的不透明 PNG 即可，無須改檔名、製作 JSON 或 ZIP。
3. 確認畫面上的耗時、下載量與磁碟需求後，按「製作人物動態」；缺元件時按鈕會顯示「安裝並使用所選裝置製作」。程式會在取得元件後接著處理，進度中可以取消。
4. 動態完成後先看預覽，試試點頭、看左邊、看右邊、回到待機與開始／停止說話。Windows第一次使用須在「第一次設定與鏡頭問題」安裝鏡頭元件，依系統提示授權。Mac候選依[Mac指南](docs/mac-candidate-guide.zh-TW.md)完成一次官方OBS host設定。
5. 按「開始輸出」，到 Webex 的攝影機設定，Windows選名稱以 **Belka Avatar Cam** 開頭的裝置；Mac候選選 **OBS Virtual Camera**，確認個人預覽收到畫面。聲音沿用 Webex 原本的麥克風。

日常流程只需要照片；實拍影片不是必要素材，也不會拿個人影片當出貨動作。選照片後只會先做讀取與分析，大型人物動態運算由使用者按下按鈕後開始。顯示原照時尚未完成動態，也不能開始輸出。側面或去背照片能先匯入，仍可能需要 AI 整理人物與背景。

待機維持中性閉嘴、長段安靜，偶爾短眨眼及極小頭部調整，不持續擺頭或左右掃視；控制包含點頭、看左邊、看右邊、回到待機，以及手動開始／停止說話。說話嘴型由本機人像模型準備，不開麥克風、沒有聲音同步；再按 5 或按 4／其他動作可停止。預設輸出1280×720，套整景「舊筆電鏡頭」：降低有效細節及色度、暗部彩噪與輕量壓縮感，可改回原畫面或舊雜訊模式；眨眼可獨立關閉。可選「訊號不穩」偶爾短暫卡格／局部數位破圖，預設關閉，不改動網路。每次開始輸出會在 4–8 FPS 內獨立選取更新率；不同使用者不必共用同一 FPS。開啟小控制窗後可切換頭部／身體，拖曳或按方向鍵，放開回正；可勾保持姿勢，Esc／全部回正解除。視線預設保持鏡頭，勾選「眼睛跟著轉頭」才跟隨；身體微傾須先準備真正分開的圖層，只提供有限平面變形，不能重建未見角度或立體髮絲；置頂可切換。啟用全域快捷鍵後Ctrl／⌘＋Alt＋0可開關小窗。上下與斜向需補方向素材；SVG是方向示意，實際相機由人物神經動作輸出。生成的人物、眼睛與動作仍須本人預覽確認。

## 3. 下載量、時間與費用

| 項目 | dev.6 的安排 |
| --- | --- |
| Windows 主程式 | 198,075,096 bytes（約198MB） |
| Mac 主程式 | Apple Silicon 160,198,155 bytes；Intel 164,653,819 bytes |
| Windows 輕量元件包／安裝後 | **381,790,103 bytes／580,705,648 bytes**（約382MB／581MB），另提供ZIP，由程式安裝，不用解壓縮 |
| Windows 原版 CPU 全新安裝下載 | **789,711,373 bytes，約 790 MB** |
| Windows 原版 CPU 安裝後／安裝時預留 | 約 1.40 GB／2.19 GB |
| Windows 原版 NVIDIA GPU 全新安裝下載 | **3,284,885,731 bytes，約 3.28 GB** |
| Windows 原版 NVIDIA GPU 安裝後／安裝時預留 | 約 5.84 GB／9.13 GB |
| Mac CPU 首次元件 | Apple Silicon約733MB；Intel約833MB；安裝資料保守上限3.22GB，過程預留上限4.03／4.13GB |
| Mac 官方 OBS（尚未安裝時） | Apple Silicon另約210MB；Intel另約222MB |
| 每張新照片製作動態 | Windows輕量模式優先使用相容GPU；耗時依裝置與所需素材而異，CPU可能需數十分鐘；Mac候選仍CPU。有進度與取消，完成後沿用結果 |

MB／GB 採十進位計算。每份主程式硬上限200MB，依平台只拿一份。Windows 原版 GPU 模式包含 CUDA 函式庫，首次下載比 CPU 大；輕量模式不安裝 Torch／CUDA，支援 DirectML 且不適用時明確顯示 CPU。選擇前會列出完整下載及磁碟需求。原版CPU／CUDA可重用已核對的共同模型與套件；輕量元件另裝一份約581MB，之後重用同版本已驗證的安裝或暫存。這裡的全新安裝數字沒有扣除快取。主程式小於 200 MB，並不代表首次完整下載也只有 200 MB。

進度顯示在操作的按鈕旁；只有可計數的 bytes、檔案或畫面顯示百分比。元件與人物結果可重用，日常播放不必重新下載或重新製作。Windows主程式與輕量元件首次合計約580MB，展開約1.02GB，另計照片與人物資料。

程式使用已訓練完成的模型計算動態，**不會用你的照片訓練模型**，也不要求 NVIDIA 顯卡。Belka 不要求付款、綁卡或雲端 API 金鑰，下載公開元件與本機推論沒有 Belka 代付扣款流程。若需要外部 AI 整理照片，使用者自行選擇的平台，其訂閱、額度與費用依該平台規則；程式不代為購買服務。

## 4. 資料與平台

照片、生成素材與人物快取在本機處理。程式不會自動上傳照片；只有你主動把附件傳給外部 AI 時，該平台才會收到你傳送的資料。程式內「資料位置與移除」顯示實際資料夾，關閉後可整包搬移。完成準備後，可使用「備份與還原」保存本人圖片與動態，日常播放可離線進行；Webex 會議本身仍需網路。

Windows 原生鏡頭曾完成系統接收端及 Webex 個人預覽的歷史檢查，詳見 [原生驗證紀錄](docs/verification-native-2026-12-04.md)。這些紀錄不代表 dev.6 新安裝包、完整本人照片流程或自然度已完成驗收。Mac 候選改用官方預編譯 OBS Camera Extension 與 pyvirtualcam，不必編譯自有 camera producer；Belka App 仍未簽章或公證，Gatekeeper、Finder、CPU 生成與 Webex 都待真機。Windows 10 與 Windows ARM 亦未列入本版交付範圍。

本輪三平台 build 身份、SHA 及驗證範圍見 [真圖層與小幅說話返修紀錄](docs/verification-foreground-layers.md)；前輪成像紀錄保留在 [控制與成像返修紀錄](docs/verification-puppet-webcam.md)；Mac先前路線與限制見[Mac紀錄](docs/verification-macos-candidate.md)。只下載自己平台那一份，首次大型元件另由程式揭露及安裝。

## 5. 開發與建置

以下供維護者使用；一般同學依上方指南操作即可。開發需要 Node.js 22.12 以上與 Python 3.10 以上。

```text
npm ci
npm run prepare:models
npm run check
npm test
npm run build
```

Windows 原生元件使用 `tools/build-native-windows.ps1`，鏡頭安裝程式使用 `tools/build-camera-installer-windows.ps1` 建置。dev.6 封裝另需已核對的 Electron 快取、原生檔案與固定版本 bootstrap 小型資產，缺件會停止，不會將完整 Python／模型塞回主程式。

```text
node tools/package-bootstrap.mjs --check-inputs
node tools/package-bootstrap.mjs
```

第二個命令才會寫出主程式 ZIP。Windows 單檔安裝器由 `tools/build-bootstrap-installer.py` 以該 ZIP 與其收據產生；封裝完整性檢查、實際安裝、鏡頭與 Webex 接收各自記錄。舊 OBS 原型及 dev.3 完整元件包保留作歷史用途。

## 6. 文件入口

| 文件 | 用途 |
| --- | --- |
| [Mac 首次使用指南](docs/mac-candidate-guide.zh-TW.md) | Apple Silicon／Intel 候選的一次設定、照片及日常操作 |
| [Windows dev.6 使用指南](docs/windows-dev6-guide.zh-TW.md) | 給一般同學的安裝、照片、AI 三步與日常操作 |
| [產品規格](docs/product-spec.md) | 需求與品質限制 |
| [架構](docs/architecture.md) | 動畫核心及平台輸出 |
| [設計規範](DESIGN.md) | 介面及鍵盤規則 |
| [首次設定](docs/platform-setup.md) | 原生鏡頭的平台條件與歷史設定 |
| [原生鏡頭決策](docs/native-camera-workflow.md) | 平台範圍與證據界線 |
| [照片驗證](docs/photo-feasibility.md) | 真人樣片、失敗紀錄及限制 |
| [依賴來源與授權](docs/dependencies.md) | 固定版本、模型及散布邊界 |
| [驗收](docs/acceptance.md) | 情境與證據等級 |
| [下載體積紀錄](docs/package-size-budget.md) | dev.3 基準與早期減量評估，歷史數字依版本辨識 |
| [照片與快捷鍵返修](docs/import-preview-shortcuts-fix.md) | dev.3 返修與驗證紀錄 |
| [素材結果 Schema](schemas/prepared-bundle.schema.json) | 分層或多圖進階匯入契約；普通單張 PNG 流程無須自行處理 |
