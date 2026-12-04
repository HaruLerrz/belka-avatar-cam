# belka-avatar-cam

用一張本人照片準備小幅動態，透過虛擬鏡頭交給 Webex 等會議軟體。基本播放在本機執行，使用鍵盤回應，不啟動實體攝影機或麥克風。

## 1. 目前進度

第一版施工中。Windows 11 x64 的自有虛擬鏡頭已被系統接收端及 Webex 本機視訊預覽接收；使用者已退回人像外觀：動態不足、來源帶笑、解析度及更新率過高。既有像素變化與送幀測試不能代替自然動態驗收。

`dev.3` 原始碼已改為課堂中性閉嘴來源、四個無笑容動作、預設 320×180／獨立隨機 4–8 FPS。一次性本機人像備料產生動態圖集，日常播放不依賴 Python／CUDA。使用者對縮短眨眼試作回覆「好多了」，完整 App 與新版鏡頭流程仍待整合驗收。舊 NASA 笑容素材及 `dev.2` Windows ZIP 只保留歷史測試用途。

照片匯入黑畫面與快捷鍵內部名稱外露已修正，並提供只更新程式檔的 Windows dev.3 小更新流程；詳見 [返修與驗證紀錄](docs/import-preview-shortcuts-fix.md)。需修正表情時仍會先顯示原照並提供修正入口，不會將靜態照片當成已完成動態。

日常使用不要求 OBS。Mac 原生來源仍須完成編譯、簽章、公證及實測；目前沒有可供 Mac 同學使用的正式套件。Windows／Mac 第一版均尚未通過完整交付驗收。

## 2. 日常流程

1. 選一張自然放鬆、中性、嘴巴閉合的單人頭肩照片，等待本機分析與一次性動態準備，畫面會顯示進度，可取消；下次沿用已準備素材。
2. 需要補素材時，複製生成指令、把程式整理的工作包交給自己的 AI；將結果 ZIP 或整組 PNG＋JSON 拖回程式。
3. 完成首次虛擬鏡頭設定後，按「開始輸出」，在 Webex 選擇名稱以「Belka Avatar Cam」開頭的鏡頭；Windows 後綴會依系統語言顯示。

程式負責來源、尺寸、區域、檔案及 JSON 檢查。使用者不必手動組裝 rig 或編輯 JSON。人像與背景可分開提供；格式檢查成功後仍需確認新預覽。

課堂只提供 1 點頭、2 看左邊、3 看右邊、4 回到待機四個動作，不提供微笑或張嘴控制。移除微笑控制不會改變原照片中已有的笑容，來源表情仍需確認。

每次開始輸出時，從可設定的 FPS 範圍獨立抽選更新率。動畫按單調時間推進，動作速度與輸出 FPS 分離。影像緩衝可選 0／100／200 ms。

## 3. 開發與建置

需要 Node.js 22.12 以上，以及建置時使用的 Python 3.10 以上。使用者套件內附一次性照片動態備料元件，無須另裝 Python。一般播放不載入 PyTorch；CPU 備料時間依電腦而異，不能把單幀測試當作完整照片處理時間。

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
