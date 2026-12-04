# belka-avatar-cam

用一張本人照片準備小幅動態，透過虛擬鏡頭交給 Webex 等會議軟體。基本播放在本機執行，使用鍵盤回應，不啟動實體攝影機或麥克風。

## 1. 目前進度

第一版施工中，已有 Electron 桌面流程、本機照片定位與分層、固定原背景的 WebGL 動態、鍵盤控制、獨立隨機更新率、二進位鏡頭 helper 及 AI 工作包匯出／匯入。

真人照片已留下 60 秒 software 樣片。Windows、Mac arm64、Mac x64 候選 ZIP 已產出；真正解壓後的 Windows 程式及內附依賴、模型、安裝橋接 9/9 通過。此機尚缺 OBS Virtual Camera，實際鏡頭及 Webex 接收仍待驗證。Mac 簽章、公證及實機仍待完成。這些進度尚未構成「Windows／Mac 全部可交付」驗收通過。

## 2. 日常流程

1. 選一張清楚的單人頭肩照片，等待本機分析並看預覽。
2. 需要補素材時，複製生成指令、把程式整理的工作包交給自己的 AI；將結果 ZIP 或整組 PNG＋JSON 拖回程式。
3. 完成首次虛擬鏡頭設定後，按「開始輸出」，在 Webex 選擇 OBS Virtual Camera。

程式負責來源、尺寸、區域、檔案及 JSON 檢查。使用者不必手動組裝 rig 或編輯 JSON。人像與背景可分開提供；格式檢查成功後仍需確認新預覽。

每次開始輸出時，從可設定的 FPS 範圍獨立抽選更新率。動畫按單調時間推進，動作速度與輸出 FPS 分離。影像緩衝可選 0／100／200 ms。

## 3. 開發與建置

需要 Node.js 22.12 以上，以及建置時使用的 Python 3.10 以上。一般使用者套件包含獨立 Python。

```text
npm ci
npm run prepare:models
npm run check
npm test
npm run test:helper
npm run dev
```

`npm run dev` 前可用 `node tools/package.mjs --prepare-runtime --target win32-x64` 準備 Windows 開發用鏡頭 runtime。模型由 Google 固定來源下載，驗證大小與 SHA-256，完成後可離線播放。

```text
node tools/package.mjs --target all
```

產出 Windows x64、Mac Apple Silicon、Mac Intel 的各別候選 ZIP、雜湊及收據。各平台套件的存在與結構核對，須與實機及 Webex 驗收分開記錄。

## 4. 文件入口

| 文件 | 用途 |
| --- | --- |
| [產品規格](docs/product-spec.md) | 需求與品質限制 |
| [使用流程與本輪決策](docs/first-version-workflow.md) | 照片、AI 工作包與更新率 |
| [架構](docs/architecture.md) | 動畫核心及平台輸出 |
| [設計規範](DESIGN.md) | 介面及鍵盤規則 |
| [首次設定](docs/platform-setup.md) | 平台、OBS 與 Webex |
| [照片驗證](docs/photo-feasibility.md) | 真人樣片、失敗紀錄及限制 |
| [依賴來源與授權](docs/dependencies.md) | 固定版本、模型及散布邊界 |
| [驗收](docs/acceptance.md) | 情境與證據等級 |
| [工單 0001](docs/work-orders/0001-bootstrap-and-feasibility.md) | 本次施工範圍 |
| [素材計畫 Schema](schemas/asset-plan.schema.json) | 規劃階段資料契約 |
| [素材結果 Schema](schemas/prepared-bundle.schema.json) | 實際生成圖片的匯入契約 |

## 5. 資料處理

照片與私人素材快取留在系統的使用者資料目錄；repo 不收私人照片、模型與本機輸出。程式不自動把照片送到雲端；外部 AI 由使用者主動匯出、選擇平台並傳送。

樣片使用具名公開來源，真人動態為程式生成。自然程度需以實際片段評估；目前近似眼皮較柔，未生成口內素材，張嘴保持停用。正式供同學使用前須完成各平台及 Webex 實測。
