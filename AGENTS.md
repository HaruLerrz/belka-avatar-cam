# 協作規則

## 1. 產品與範圍

- 開始施工前閱讀 README.md、docs/product-spec.md、docs/architecture.md、DESIGN.md、docs/acceptance.md，以及目前 PR 的正式工單與後續修訂留言。
- 最新使用者指示與 PR 已確認決策優先；發現文件矛盾時先處理仍可完成的部分，再提出會影響結果的具體問題。
- 主要受眾為一般 Windows／Mac 使用者，日常流程須可用圖形介面完成。
- 真人照片的動畫效果必須以樣片驗證；前端示範、插畫動畫與測試替身不可當成真人照片功能已完成。
- 第一版共用 Electron／TypeScript／WebGL 核心。2026-12-04 使用者要求取消 OBS 安裝依賴，預設鏡頭改採自有 Windows MF／Mac Camera Extension；Python＋pyvirtualcam 僅保留為明確指定的開發原型。詳見 docs/native-camera-workflow.md。
- 第一版自動分析照片，平常播放不依賴實體攝影機或 NVIDIA／CUDA。

## 2. 工程流程

- 施工、返修、範圍變更與驗收結果記錄於對應 GitHub PR。回覆需附提交與證據位置。
- 使用工作分支。合併、部署與發佈交由使用者決定；工單發布不代表已自動派發或執行 Codex。
- 只建立目前里程碑必要的檔案與依賴。模型、大型輸出、私人照片、機密與本機環境不得提交。
- 優先在可用環境本機建置與驗證；新增會產生成本的遠端建置工作前先說明必要性。
- 固定可重現的相依版本與 lockfile，記錄實際使用的上游 revision 與授權。
- JSON Schema 檢查與語意驗證各自負責明確範圍，不得以 schema 通過代表照片幾何或生成圖片正確。

## 3. 介面與寫作

- 繁體中文、台灣用語，使用「最佳化」。主要章節用 1. 2. 3.；避免「不是……而是……」等對比套句。
- 設計沿用 DESIGN.md。awesome-design-md、awesome-design-systems、open-design 的已讀參考與採用原則記錄於該檔；新設計補查相關資料。
- 所有主要操作支援鍵盤、有可見焦點及具體狀態文字。全域快捷鍵要回報註冊衝突。
- 面向使用者的訊息說明問題與可執行的下一步，技術細節放在可展開的診斷區。

## 4. 驗證與交付

- 分別記錄靜態檢查、模擬測試、目標作業系統實測及會議軟體實測；缺少裝置時標為待驗證。
- 只針對剩餘風險測試。測試重點為資料驗證、影格傳遞、生命週期與真正的使用流程。
- 實測紀錄包含作業系統、CPU 架構、app／OBS／會議軟體版本、設定、結果與證據。
- Windows .cmd／.bat 使用 UTF-8 無 BOM；PowerShell 5.1 的非 ASCII .ps1 使用 UTF-8 with BOM。依實際執行環境檢查編碼。
- 使用者下載的安裝包與證據附件採全新版本檔名；repo 的固定入口與原始碼檔案以 Git 追蹤。
- 每次交付前更新 release/delivery.json 與兩份使用入口，依當次已確認範圍清理已被取代的主包及中間 ZIP；保留各平台唯一最新包、必要 Light、照片與共用元件，歷史小收據另存。詳見 docs/release-retention.md。
- 交付前執行 python -B tools/check-release.py --json 並通過；檢查 release 與指定 retained 快取的舊包殘留，搬移檔案不列作已釋放容量。


## 5. 視覺與互動設計參考

涉及視覺、版面、元件或互動設計時，實際讀取 awesome-design-md、awesome-design-systems、open-design 的 SKILL.md，再選讀當次相關索引、資源與必要官方文件。同對話已讀且適用可沿用，不能只看名稱宣稱使用。維持本專案技術棧、離線字型、既有主視覺與交付條件；精簡記錄採用規則，缺資料如實說明，可獨立完成的工作繼續，不因此增加一般確認流程。詳見 DESIGN.md 的實際來源與映射。
