# 工單 0003｜啟動遲緩、安裝後體積與 Release 版本留存

2026-12-10，監工提出，待 Codex 執行與使用者驗收。**僅提出施工要求和文件政策，不表示效能已修復。**

## 1. 整體目標與使用者觀察

Belka Avatar Cam 供不懂工程的 Windows／Mac 使用者在會議中重用已準備的人物。每天的核心流程是**打開程式 → 看到原本的人物 → 按開始輸出**，不需要每次重新製作人像。

使用者明確回報：Windows 程式**啟動很慢**；即使解壓完成，安裝後的檔案仍非常大；公開 GitHub Releases 曾反覆退役，導致無法按版本保留下載歷史。不得回覆「200 MB 是安裝包所以正常」就結案。

## 2. 已核對來源與未知

- 目前 `main` 起點 `2f41154ab6d99ead61cae034cde3b73b7abb8cbb`。
- `docs/verification-dev4-bootstrap.md` 記錄 dev.4 Setup **195,029,214 bytes**，實裝展開約 **433 MB**；`docs/package-size-budget.md` 的較早 dev.3 Electron 類別展開約 **375.002 MB**。**兩者不同版本，不能直接推為 dev.6 的確切逐檔大小**。
- `tools/package-bootstrap.py` 從 Electron 完整 win32-x64 散布套件建立 `Belka Avatar Cam.exe` 及其餘執行檔／resources，後附在單一 Windows Setup 內；`native/windows/bootstrap-installer/Setup.cs` 安裝時解壓。已安裝程式的正常啟動不應重新解壓安裝包。
- `apps/desktop/main.ts` 的 `app.whenReady()` 路徑，在 `new BrowserWindow` 前等待 `initialPreferences`、`restoreAvatar()`、`ensureActiveFamily()`（當有 clips）、`initializeAcceleration()`；`restoreAvatar()` 逐檔讀取 PNG／動態圖集並執行 motion bundle 檢查。**這是首個視窗出現前可能阻塞的具體候選**，但尚未有使用者電腦的執行耗時，因此不能宣稱根因已確定。
- 目前 `docs/release-retention.md` 將本機 1.2 GB 交付容量與只保留最新包緊密綁定；GitHub API 可見多個歷史 prerelease 只剩頁面、零附件。新規則將本機與 GitHub 雲端歷史分離。
- 目前 Windows／Mac 的最新完整端到端實機驗收不完整；不得用原始碼靜態檢查取代啟動與 Webex 實測。

## 3. 架構設計審查（黑格爾式「存在／位置／關係」）

| 元素 | 有理由存在之處 | 需要重新檢查的位置／替代 |
| --- | --- | --- |
| Electron／Chromium | 共用桌面 UI、跨平台輸出、既有動畫和原生整合；保留它有歷史與維護價值 | 先量測完整 binary 與已安裝大小，檢查不必要資源／多餘 locale；**不能因為大就直接重寫成別的框架** |
| 已儲存的人物圖包 | 讓同學第二次開啟時立即重用動作 | 大型圖包讀取／完整 SHA 驗證是否必須早於第一個視窗？將非必要載入移到可見 UI 之後，保留完整性及輸出前就緒守衛 |
| AI 製作／加速元件 | 第一次製作、重做表情／姿勢需要 | 每次啟動的同步檢查是否可延後到使用者開啟元件設定或開始製作？避免先載入大型 runtime |
| 安裝用單檔 Setup | 同學雙擊即可安裝，不需自行解壓／命令列 | 調查真正的執行檔、resources 與啟動時間；**下載檔壓縮大小不可冒充已安裝體積或啟動效能** |
| GitHub 舊 Releases | 回溯、重現問題、下載舊版、展示真實開發過程 | 從本機暫存容量制度移出；已發布版本預設留存，必要退役須附理由及使用者授權 |

反事實檢查：
- 先開主視窗、再非同步載入人物，是否能縮短使用者感受到的等待，同時完整保障「未備妥不得輸出」？
- 移除本機過時中間 ZIP 對使用者沒有影響；移除公開歷史 Release 會不會破壞回退與證據？現有機制應分開。
- 如果 Electron 仍然占最大空間，換成其他 UI framework 的重做成本與 Mac 原生鏡頭整合風險是否值得？**先做小型技術驗證，再決策**。

## 4. Codex 施工要求

### 4-1. 先做啟動耗時與體積實測

在有 Windows 本機測試權限的環境，使用**目前發佈版本、實際已安裝目錄**，提供不含私人資料的量測報告，至少記錄：

1. 下載 Setup、實裝目錄、主程式 `.exe`、`resources`、Chromium／Electron 相關檔、`data/`、模型／元件／快取的**各自大小**。同時列壓縮與展開及磁碟占用，避免重複計算。
2. 從雙擊／process start 到 Electron ready、第一個可見視窗、可點擊的 UI、已存人物預覽就緒、可開始輸出的各時間點，使用 monotonic timer 記錄；區分程式內部耗時與無法直接量測的 OS 防毒／SmartScreen。
3. 至少各三輪：無已存人物、已有完整人物、首次啟動／後續啟動；記錄硬體與磁碟種類及版本，避免把個人照片或絕對家目錄寫入公開 log。
4. 定位 `restoreAvatar`、`ensureActiveFamily`、`initializeAcceleration`、renderer 載入、模型／圖片解碼與 WebGL 啟動的耗時，確認是否阻擋視窗。必要時先用合成非私人 fixture；真使用者環境的測量須取得使用者同意，不碰目前已安裝的私人資料。

### 4-2. 以最小改動修正使用者等待

- 讓第一個可互動視窗優先出現；使用已確認的既有 `DESIGN.md` 視覺規則，顯示「正在載入已保存人物」等明確**非阻塞狀態**，不只製造空白等待、無意義假進度或無限旋轉圈。
- 將不影響初始視窗顯示的圖包載入、校驗與加速元件探測延後；分清「可以顯示視窗」「已存人物準備完成」「允許開始輸出」三個狀態。
- 錯誤／素材損壞時仍顯示主畫面、保留檔案與重試入口。不能因延後完整性驗證而送出未驗證人物。
- 確保空人物、已有人物、取消／重啟、第一次元件未安裝、已安裝元件、視窗隱藏／Webex 前景等情境沒有功能倒退；別把同一張照片再次重新製作。
- 若測得 UI 優先仍慢，再做 Electron 內容裁剪（保留必要 DLL、ICU、locales、授權與跨平台支援）與開機模組載入分割。不可只為 200 MB 数字改下載、改框架或削除功能。

### 4-3. Release 留存規則

- 以本 PR 的 `docs/release-retention.md` 作為更新後原則：**本機 `release/` 清理和 GitHub Releases 歷史保存分離**。
- 調查目前會刪除或取代 GitHub Release/asset 的操作入口、腳本、Agent 工作指示。若有直接執行刪除的自動程序，先列出證據並提出最小守衛修補。
- 本工單**不得刪除、覆寫、重新上傳或退役任何現有雲端 Release**；也不得因容量直接放寬預算或額外啟動付費 Actions。
- 新版發佈建議使用獨立 tag 與可追溯附件；歷史 Release 預設維持可下載。已沒有附件的舊版只報告現況與可能恢復方法，**禁止謊稱已恢復**。

## 5. 交付與驗收

1. 在本 PR 提交可讀的 `docs/verification-startup-footprint.md`：實機來源與版本、分階段時間表、逐類容量表、具體瓶頸、所做最小修改、修改前後**相同環境**比較；無實機就標 `NOT_RUN`，絕不能猜數字。
2. 源碼變更以小幅、可回退為優先，保留舊版相容性及照片／動態快取。提供執行的 focused tests 與 Windows／Mac 狀態；**Mac 未實測即標待驗**。
3. UI 验收：啟動時不再先顯示長時間空白；有已存人物的電腦在圖包驗證完成前不能誤報就緒，失敗可重試。從應用程式啟動、開啟已存人物到 Webex 輸出各階段有明確完成界線。
4. 發佈驗收：原始碼與新 Release 留存規則一致；歷史版不因新版本上傳而消失；未經使用者授權不得清除任何雲端附件。
5. 本 PR 初始為 Draft。**不得**自行合併、部署、刪除版本、動到個人照片或執行可能付費的 GitHub CI。Codex 需回報 commit SHA、實際 log 和結果，使用者實機感受仍為必要的最終驗收。

## 6. 設計依據與查證層級

- `hegelian-design-reasoning` v1.0.0：已實際閱讀其 `SKILL.md` 及 `references/examples-and-evaluation.md`；對上述五個主要元素做存在、位置、關係及移除／位移／替換檢查。
- `awesome-design-md`：已讀技能、索引與 `references/raycast.md`，沿用已存在的深色視覺層級與狀態可讀性。
- `awesome-design-systems`：已讀技能與設計系統索引；沿用專案 `DESIGN.md` 既有 Apple／Fluent 原則，不在此 PR 引入新 UI 套件。
- `open-design`：已讀技能、Raycast 設計參考、`state-coverage.md` 與 `animation-discipline.md`；要求空資料、載入、失敗、可用與邊界狀態都有明確回饋。
- 實際 GitHub 來源：`apps/desktop/main.ts`、`tools/package-bootstrap.py`、`native/windows/bootstrap-installer/Setup.cs`、`docs/package-size-budget.md`、`docs/verification-dev4-bootstrap.md`、`docs/release-retention.md`，已在本次工作實際讀取。
- **沒有接觸使用者的本機安裝檔或執行效能測試；對「慢」的根因僅能列候選，需 Codex 量測。**
