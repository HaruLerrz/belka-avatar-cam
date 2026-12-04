# belka-avatar-cam

用一張本人照片準備小幅動態，透過虛擬鏡頭交給 Webex 等會議軟體。基本播放在本機執行，使用鍵盤回應，不啟動實體攝影機或麥克風。

## 1. 目前進度

第一版施工中，已有 Electron 桌面流程、本機照片定位與分層、固定原背景的 WebGL 動態、鍵盤控制、獨立隨機更新率、二進位鏡頭 helper 及 AI 工作包匯出／匯入。

真人照片已留下 60 秒 software 樣片，舊 OBS 原型的 Windows 套件測試有完整紀錄。依最新使用者決策，現在改為 Belka 自帶原生鏡頭，預設介面不再要求 OBS；原生版使用 `0.1.0-dev.2`，舊 `dev.1` ZIP 僅保留作原型證據。Windows 11 x64 原生元件正在本機建置與驗證；Mac 原生元件須在 Mac 完成編譯、簽章、公證與實測。這些進度尚未構成「Windows／Mac 全部可交付」驗收通過。

## 2. 日常流程

1. 選一張清楚的單人頭肩照片，等待本機分析並看預覽。
2. 需要補素材時，複製生成指令、把程式整理的工作包交給自己的 AI；將結果 ZIP 或整組 PNG＋JSON 拖回程式。
3. 完成首次虛擬鏡頭設定後，按「開始輸出」，在 Webex 選擇名稱以「Belka Avatar Cam」開頭的鏡頭；Windows 後綴會依系統語言顯示。

程式負責來源、尺寸、區域、檔案及 JSON 檢查。使用者不必手動組裝 rig 或編輯 JSON。人像與背景可分開提供；格式檢查成功後仍需確認新預覽。

每次開始輸出時，從可設定的 FPS 範圍獨立抽選更新率。動畫按單調時間推進，動作速度與輸出 FPS 分離。影像緩衝可選 0／100／200 ms。

## 3. 開發與建置

需要 Node.js 22.12 以上，以及建置時使用的 Python 3.10 以上。原生使用者套件不要求 Python；Python 僅供開發封裝與舊原型測試。

```text
npm ci
npm run prepare:models
npm run check
npm test
npm run test:helper
npm run dev
```

Windows 原生元件以 `tools/build-native-windows.ps1` 建置，整合安裝程式以 `tools/build-camera-installer-windows.ps1` 建置；不執行安裝即可完成編譯、唯讀檢查與模擬通路測試。模型由 Google 固定來源下載，驗證大小與 SHA-256，完成後可離線播放。舊 Python 原型的測試 runtime 仍可用 `node tools/package.mjs --prepare-runtime --target win32-x64` 準備，但它不屬於新的正式輸出依賴。

```text
node tools/package-native.mjs --target win32-x64
```

原生 Windows 封裝需要先完成原生元件及整合安裝程式建置，缺件時封裝直接失敗。Mac 需在 Mac 建置原生元件，使用 `tools/stage-native-macos.py` 組裝並簽署／公證合法外層 App；詳見原生平台文件。套件結構核對、OS 與 Webex 實測分開記錄。

## 4. 文件入口

| 文件 | 用途 |
| --- | --- |
| [產品規格](docs/product-spec.md) | 需求與品質限制 |
| [使用流程與本輪決策](docs/first-version-workflow.md) | 照片、AI 工作包與更新率 |
| [架構](docs/architecture.md) | 動畫核心及平台輸出 |
| [設計規範](DESIGN.md) | 介面及鍵盤規則 |
| [首次設定](docs/platform-setup.md) | Belka 元件授權與 Webex |
| [原生鏡頭決策](docs/native-camera-workflow.md) | 取消 OBS 依賴、平台範圍與證據界線 |
| [照片驗證](docs/photo-feasibility.md) | 真人樣片、失敗紀錄及限制 |
| [依賴來源與授權](docs/dependencies.md) | 固定版本、模型及散布邊界 |
| [驗收](docs/acceptance.md) | 情境與證據等級 |
| [工單 0001](docs/work-orders/0001-bootstrap-and-feasibility.md) | 本次施工範圍 |
| [素材計畫 Schema](schemas/asset-plan.schema.json) | 規劃階段資料契約 |
| [素材結果 Schema](schemas/prepared-bundle.schema.json) | 實際生成圖片的匯入契約 |

## 5. 資料處理

照片與私人素材快取留在系統的使用者資料目錄；repo 不收私人照片、模型與本機輸出。程式不自動把照片送到雲端；外部 AI 由使用者主動匯出、選擇平台並傳送。

樣片使用具名公開來源，真人動態為程式生成。自然程度需以實際片段評估；目前近似眼皮較柔，未生成口內素材，張嘴保持停用。正式供同學使用前須完成各平台及 Webex 實測。

最新驗證：Windows 已由使用者完成原生元件安裝，獨立接收端實際取得 640×360 動態影像，13 FPS 目標的發布實測約 12.979 FPS。鏡頭名稱後綴會依 Windows 語言改變；請以 `Belka Avatar Cam` 開頭辨識。Webex 依使用者遠端連線需求暫不測試；Mac 仍待真機建置／簽章／驗證。詳見 [原生驗證紀錄](docs/verification-native-2026-12-04.md)。
