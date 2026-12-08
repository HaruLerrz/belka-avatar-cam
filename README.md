# belka-avatar-cam

用本人照片製作小幅人物動態，再透過虛擬鏡頭交給 Webex。可用鍵盤與可選置頂的小控制窗調整小幅注視、點頭及說話，Belka 日常播放不開啟實體攝影機或麥克風。Windows 使用自有鏡頭、不需 OBS；Mac 候選路線需要一次官方 OBS host 設定，之後可關閉 OBS。

目前照片流程固定分兩個 AI 階段，最後保留三張素材：**先確認完整場景，再由同一張完整場景拆出透明人物與無人房間**。這是每個新人物的必要準備，不只在身體微傾時才做。介面會提供每一階段的指令與參考 PNG；同學只需交給自己使用的圖片 AI，再匯入 PNG 或 ZIP，不必自己去背或手動對齊。先確認完整三張圖，不裁切；接著為完整場景製作人物動態。完成後會自動開啟輸出取景，之後拖動、縮放 16:9 取景框都不需重新製作。原始場景完整保存；取景不會產生新的光學視角。版本身份及每份主程式的實際大小以隨附 `delivery.json` 為準。

## 1. 先看這裡

目前版本為 **0.1.0-dev.6，Windows 11 x64 安裝候選＋Mac 雙架構首測候選**：可選安裝位置，程式、模型、照片與設定都放在同一資料夾，主程式不需反安裝器。系統鏡頭另由小型管理程式提供安裝／修復與移除；該系統流程仍待真實 Windows 移除驗收。Mac Apple Silicon／Intel各有對應的完整ZIP，每份主程式低於200MB，實際大小依 `delivery.json`，一般操作見 [Mac 首次使用指南](docs/mac-candidate-guide.zh-TW.md)，尚未完成 Mac 啟動、模型生成或 Webex 真機驗收，**不是已驗證的 Mac 正式交付版**。

一般使用者依平台看 [Windows 使用指南](docs/windows-dev6-guide.zh-TW.md)或 [Mac 首次使用指南](docs/mac-candidate-guide.zh-TW.md)；各版驗證範圍見下方文件。安裝與照片準備都由介面完成，不需要自行安裝 Python、Node.js、處理命令列。

下載：[dev.6 安裝包與 Mac 候選](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-94b07fb411ad)。Windows 選完整 Setup；Mac 依 Apple Silicon／Intel 選對應候選 ZIP，仍待真機驗收。Windows 輕量模式首次另下載 Light 元件 ZIP，由程式安裝；已有同版元件可沿用。GitHub 的 Source code ZIP 供查看與建置原始碼，不能直接當作安裝包使用。

原始碼入口：[桌面程式](apps/desktop) · [動畫核心](packages/avatar-core) · [平台鏡頭元件](native)。

## 2. 從照片到 Webex

1. 按「選擇照片」。正面、側面、去背或白底照片都能先選，原照會先顯示。
2. **第 1 階段：確認完整場景。** 依「複製 AI 指令 → 儲存參考照片 → 匯入 AI 結果」，取得一張有本人與完整房間的 PNG。先確認人物相似、普通鏡頭構圖、廣角透視及房間光線；需要更多空間時就在這一階段重做。
3. **第 2 階段：拆出人物與房間。** 批准完整場景後，用介面更新的指令與參考圖，請 AI 只拆成真正透明的人物 PNG，以及沒有人的房間 PNG。椅子與桌子留在房間。兩張須沿用已確認的構圖、投影、尺寸比例與光線，不再換機位或重新設計場景；一起匯回程式，不必自行改檔名或手動對齊。
4. 確認「三張必備素材」的完整畫布與人物邊緣，這一步不裁切。看過下載量、空間與耗時說明後，按製作人物動態；程式會先為整個保留場景製作人物，缺元件時先取得元件再接續處理。選照片或匯入圖片不會暗中開始大型動態運算。
5. 人物做好後會自動開啟取景窗；拖動、縮放 16:9 框，右側可看動態預覽，按「套用取景（不重新製作）」。之後先停止輸出，再按「調整輸出取景」就能重調，不會重做人物。預覽眨眼、點頭、方向、說話與身體微傾。Windows 第一次須在「第一次設定與鏡頭問題」安裝鏡頭元件；Mac 候選依 [Mac 指南](docs/mac-candidate-guide.zh-TW.md)設定一次官方 OBS host。
6. 按「開始輸出」，在 Webex 的攝影機設定選 Windows **Belka Avatar Cam**，或 Mac 候選 **OBS Virtual Camera**，確認個人預覽收到畫面。聲音沿用 Webex 原本的麥克風。

三張原素材與完整人物動態會保留，取景同時作用於人物與房間；拖動與縮放只是選取已有畫面，不能把沙龍照改成新的廣角透視。需要新機位、更多房間或不同鏡頭透視時，回第 1 階段修改完整圖，再拆圖。日常流程不要求錄影片；舊人物與備份不會直接丟棄，但缺少這三張來源時，須先依介面補齊，才能繼續新版製作或輸出。已把舊取景裁進人物資料的版本，須沿用原三張素材與已裝元件，重做一次完整人物，之後才可自由調取景。

待機維持中性閉嘴、長段安靜，偶爾短眨眼及極小頭部調整，不持續擺頭或左右掃視；控制包含點頭、看左邊、看右邊、回到待機，以及手動開始／停止說話。新版 v4 說話由四段不同的通用嘴部短句組成，按共享時間選擇不等長的動作與停頓；仍須在預覽確認眼口與動作是否自然。它由本機人像模型準備，不開麥克風、沒有聲音同步；再按 5 或按 4／其他動作可停止。預設輸出1280×720，套整景「舊筆電鏡頭」：降低有效細節及色度、暗部彩噪與輕量壓縮感，可改回原畫面或舊雜訊模式；眨眼可獨立關閉。可選「訊號不穩」偶爾短暫卡格／局部數位破圖，預設關閉，不改動網路。每次開始輸出會在 4–8 FPS 內獨立選取更新率；不同使用者不必共用同一 FPS。開啟小控制窗後可切換頭部／身體，拖曳或按方向鍵，放開回正；可勾保持姿勢，Esc／全部回正解除。視線預設保持鏡頭，勾選「眼睛跟著轉頭」才跟隨；身體微傾須先準備真正分開的圖層，只提供有限平面變形，不能重建未見角度或立體髮絲；置頂可切換。啟用全域快捷鍵後Ctrl／⌘＋Alt＋0可開關小窗。上下與斜向需補方向素材；SVG是方向示意，實際相機由人物神經動作輸出。取景只改畫面範圍；要轉頭或改注視方向，仍使用小控制窗。預覽與鏡頭輸出採同一取景，再套用「鏡頭質感」；App 的自拍鏡像只影響本機預覽。生成的人物、眼睛與動作仍須本人預覽確認。

## 3. 下載量、時間與費用

| 項目 | dev.6 的安排 |
| --- | --- |
| Windows 主程式 | 每份低於200MB；本輪精確大小依隨附 `delivery.json` |
| Mac 主程式 | Apple Silicon／Intel各一份、每份低於200MB；精確大小依 `delivery.json` |
| Windows 輕量元件包／安裝後 | **381,790,103 bytes／580,705,648 bytes**（約382MB／581MB），另提供ZIP，由程式安裝，不用解壓縮 |
| Windows 原版 CPU 全新安裝下載 | **789,711,373 bytes，約 790 MB** |
| Windows 原版 CPU 安裝後／安裝時預留 | 約 1.40 GB／2.19 GB |
| Windows 原版 NVIDIA GPU 全新安裝下載 | **3,284,885,731 bytes，約 3.28 GB** |
| Windows 原版 NVIDIA GPU 安裝後／安裝時預留 | 約 5.84 GB／9.13 GB |
| Mac CPU 首次元件 | Apple Silicon約733MB；Intel約833MB；安裝資料保守上限3.22GB，過程預留上限4.03／4.13GB |
| Mac 官方 OBS（尚未安裝時） | Apple Silicon另約210MB；Intel另約222MB |
| 每張新照片製作動態 | Windows輕量模式優先使用相容GPU；耗時依裝置與所需素材而異，CPU可能需數十分鐘；Mac候選仍CPU。有進度與取消，完成後沿用結果 |

MB／GB 採十進位計算。每份主程式硬上限200MB，依平台只拿一份。Windows 原版 GPU 模式包含 CUDA 函式庫，首次下載比 CPU 大；輕量模式不安裝 Torch／CUDA，支援 DirectML 且不適用時明確顯示 CPU。選擇前會列出完整下載及磁碟需求。原版CPU／CUDA可重用已核對的共同模型與套件；輕量元件另裝一份約581MB，之後重用同版本已驗證的安裝或暫存。這裡的全新安裝數字沒有扣除快取。主程式小於 200 MB，並不代表首次完整下載也只有 200 MB。

進度顯示在操作的按鈕旁；只有可計數的 bytes、檔案或畫面顯示百分比。元件與人物結果可重用，日常播放不必重新下載或重新製作。Windows主程式與輕量元件的首次總量，須把 `delivery.json` 的主程式大小與上列元件相加；照片、三張原始場景與人物資料另計。

若回報動作素材超過容量上限，程式會在影格製作前做預算檢查，並保留失敗階段與原因。依畫面回第1階段讓 AI 補足完整場景與四周空間，再從同一張圖拆出人物及房間；這類容量問題不需要重裝運算元件。

程式使用已訓練完成的模型計算動態，**不會用你的照片訓練模型**，也不要求 NVIDIA 顯卡。Belka 不要求付款、綁卡或雲端 API 金鑰，下載公開元件與本機推論沒有 Belka 代付扣款流程。若需要外部 AI 整理照片，使用者自行選擇的平台，其訂閱、額度與費用依該平台規則；程式不代為購買服務。

## 4. 資料與平台

照片、生成素材與人物快取在本機處理。程式不會自動上傳照片；只有你主動把附件傳給外部 AI 時，該平台才會收到你傳送的資料。程式內「資料位置與移除」顯示實際資料夾，關閉後可整包搬移。完成準備後，可使用「備份與還原」保存本人圖片與動態，日常播放可離線進行；Webex 會議本身仍需網路。

Windows 原生鏡頭曾完成系統接收端及 Webex 個人預覽的歷史檢查，詳見 [原生驗證紀錄](docs/verification-native-2026-12-04.md)。這些紀錄不代表 dev.6 新安裝包、完整本人照片流程或自然度已完成驗收。Mac 候選改用官方預編譯 OBS Camera Extension 與 pyvirtualcam，不必編譯自有 camera producer；Belka App 仍未簽章或公證，Gatekeeper、Finder、CPU 生成與 Webex 都待真機。Windows 10 與 Windows ARM 亦未列入本版交付範圍。

最新三平台 build 身份、SHA 及驗證範圍見 [完整表情圖包的一致性驗證](docs/verification-expression-profile-consistency.md)；先前的完整人物與取景修復見 [完整人物先製作與取景修復紀錄](docs/verification-full-scene-view.md)；前輪成像紀錄保留在 [控制與成像返修紀錄](docs/verification-puppet-webcam.md)；Mac先前路線與限制見[Mac紀錄](docs/verification-macos-candidate.md)。只下載自己平台那一份，首次大型元件另由程式揭露及安裝。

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
| [素材結果 Schema](schemas/prepared-bundle.schema.json) | 維護者用的素材關聯契約；維護者內部文件，一般操作只需圖片 |
