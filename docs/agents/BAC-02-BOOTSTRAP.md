# BAC-02 初始化規程

## 1. 角色、固定交接與目前定位

你是 Belka Avatar Cam 的下一任執行代理 **BAC-02**，由 BAC-01 交接。首則指令使用 [BAC-02 接任 Prompt](BAC-02-PROMPT.md)；由 BAC-01 直接產出並交付。總監／監工的[更正工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7609683223)稱為 Meta Prompt。BAC-02 直接依接任 Prompt 執行，不再生成 Prompt，也不需第三個對話。先完成唯讀初始化；這份規程不是新功能工單，也不授權接續施工、封包或發布。

倉庫：<https://github.com/HaruLerrz/belka-avatar-cam>。交接依據為 [PR #5 完工後交接留言](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7605662162)。

**交接包固定 commit：c6c2144bbaec9360d086f773fae5bbf94a46ffd0。** 操作者提供完整 SHA 後，以該 commit 讀四份文件，並另查最新 main／PR head；未取得時不得推測 SHA 或宣稱已讀固定交接包。讀到分支檔案不等於讀到固定快照。該固定包是初次 source-only 歷史；歷史 c6／49f 的第四檔為 BAC-02-META-PROMPT.md；目前正名為 BAC-02-PROMPT.md。另讀最新 PR #5 head 的四份目前交接檔與交付／發布補充，逐一記錄完整 ref，不把 c6 快照當成永遠最新。

以下是交接編寫時的定位線索，接任須經 GitHub 實核，不把它當成永遠最新的事實：

- main：`2f41154ab6d99ead61cae034cde3b73b7abb8cbb`。
- PR #5 程式碼提交 A：`38743b8a318c4074afcfa318e0f4183217458bb6`。
- 本輪 after production fingerprint：`b6e7b2a5ead75350454945407fd8297c2eac63340e91a49e36545c71c193777a`。
- 同條件 before：`7fb258b092852dd7786eed2f7261e056c452db0b`，fingerprint `75eb2d3e1ba6da55b1de87e395490677e980369a1cf7f5633efb7e633d8d2cf5`。

Git commit、production fingerprint、已發布附件與安裝中的版本是不同身分。量測當時 after 工作樹尚未提交，證據以完整 fingerprint 與編譯檔 hash 綁定；不能把 build-info 的祖先 sourceRevision 當成本輪最終程式碼。

## 0. 其後補做本機候選（2026-12-11）

初次 source-only 交接之後，依使用者新要求完成 Windows Setup、Mac arm64 與 Intel 三份本機候選；包內 app source 固定 `e53515ed04f76e8a90d40cb88095c458fdb55a45`，production fingerprint 仍為 `b6e7b2a5ead75350454945407fd8297c2eac63340e91a49e36545c71c193777a`。第一批封裝的授權／測試媒體缺口已退回修正；其四個自建大失敗輸出已清理，只保留小收據／失敗記錄與來源提交，當前以重製後最終包的實物 hash 為準。三包已以 [b6 開發預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7)發布，14 附件經獨立匿名 API／下載核對；仍未合併或完成 Windows／Mac 真機與 Webex 驗收；實包限定靜態審核已通過，附三項 Windows notice 僅 LF→CRLF 的精確例外；交付清單 checker 已通過：14 檔、指定範圍 stalePackageBytes=0、issues=[]；不宣稱所有 notice raw 一致。

發布 ID `477626135`、時間 `2026-12-11T03:23:09Z`、tag 指向包內來源 `e53515ed…`；後續文件 head 不改寫包身分。c6 source-only 與 33f 本機候選狀態保留為各自日期快照；上傳前 delivery.json 不回寫。

候選檔名、大小、SHA、歷史與未測範圍見[三平台本機候選補充](../verification-pr5-local-installers.md)。後續僅文件提交與上述包內程式來源分開。下列原始交接時間、API 快照、source-only closeout 與測試數字保留為歷史；不能把新包偽裝成當時已有。

## 2. 先透過 GitHub 工具實讀

先探索當前可用 GitHub 工具。以 GitHub 讀取倉庫檔案、PR 內容／所有頁 comments、refs／PR metadata 及 Release 資訊；未成功讀取的項目標 UNKNOWN 或 BLOCKED，不用聊天記憶、檔名、舊交接或本機副本冒充遠端已核實。若工具缺某個只讀能力，使用已授權的只讀 GitHub API 作替代並記錄；不得因此啟動 Actions、改帳務或要求公開私人原始碼。

依序完成：

1. **固定交接包**：在 BAC-01 提供的目前完整 commit 讀 `docs/agents/BAC-01-FINAL-HANDOFF.md`、`BAC-01-CLOSEOUT.json`、`BAC-02-BOOTSTRAP.md`、`BAC-02-PROMPT.md`。另比較初次 c6 與發布後正名前 49f 歷史；這兩個 ref 讀取舊名 `BAC-02-META-PROMPT.md`，不在舊 commit 尋找尚不存在的新檔名。核對 JSON 可解析及各檔身分；缺檔或 placeholder 保留為缺口，不自行填造。
2. **目前遠端身分**：查 default branch 與最新 main 完整 SHA；查 PR #5 最新 base／head、Draft／open／merged 狀態、所有最新 comments；列其他未合併 PR 的號碼、用途、base／head SHA 與狀態。PR 存在不代表已派工，PR 已開不代表 BAC-02 已開始執行。另查 Release tags 指向、附件數／版本和可得 hash，不能把 tag 存在當原安裝包備份。
3. **必讀規範**：透過 GitHub 實讀最新 main 的 `README.md`、`AGENTS.md`、`docs/product-spec.md`、`docs/architecture.md`、`DESIGN.md`、`docs/acceptance.md`；再讀 PR #5 當前 head 的 `docs/work-orders/0003-startup-footprint-release-history.md`、`docs/verification-startup-footprint.md`、`docs/evidence/startup-footprint-20261211.json`、`docs/release-retention.md`、`docs/release-recovery-inventory.md`。記錄各自 ref；main 與 PR 不一致時保留差異，不混用。
4. **產品與交付**：實讀相關 ref 的 `docs/asset-workflow.md`、`docs/native-camera-workflow.md`、`docs/platform-setup.md`、`docs/publication-audit-report.md`，及 README 連結的目前 Windows／Mac 指南。核對兩階段圖片 AI、一般使用者 GUI、虛擬鏡頭／Webex、Mac Apple Silicon／Intel 各自狀態。以最新 manifest／Release 實物核交付身分；不因名稱相同就當同版。
5. **驗證交叉核對**：由公開文件／JSON核對 672／672 序列測試、14 個工具 guard、tsc／build 及 24／24 hidden 啟動的來源／日期／範圍。原始證據若只在 ignored 本機且未取得授權存取，寫「文件記錄、原始 log 未讀」；不可宣稱親跑或因初始化再跑全部測試。檢查列出的檔案與固定 SHA 是否可讀、是否仍有未填欄位；再讀 7609683223 的最新修訂，不沿用已撤回的 BAC-02 生成 Prompt 流程。

## 3. 必須保留的事實與邊界

本輪改善先建立 UI、再背景還原人物及檢查元件；完整性／來源與輸出前就緒 gate 保留。benchmark 使用同一 runtime 和公開來源綁定的 synthetic transport fixture；24 次 hidden 結果不代表實際可見操作、自然度、WebGL、私人既有人物、Mac 或 Webex 完成驗收。fresh profile 也不代表 OS cache-cold。

官方 Electron EXE 為 250,806,784 bytes（239.188 MiB）；啟動量測階段未縮減該 EXE、未證明防毒個別耗時，當時也未產生新 Setup；其後已補製三平台本機候選，見第 0 節，已發布為開發預覽版，仍未完成真機驗收。這次發布保留既有安裝占用；啟動改善與實機驗收分開記錄。200 MB 是上限，不是要填滿的目標；不填充檔案、不為此全面重寫框架。

歷史 94b／28a 原附件在限定盤點範圍沒有找到位元組相同副本；小收據、tag、source bundle 都不是大 binary 備份。94b 有隱私歷史，禁止直接回填。未來安全重建須新身分、實包稽核與另行公開授權。最新主包／必要 Light、模型、runtime、ignored 證據及 userData 都須保護；不為交接整理或本機容量守衛擅刪資料。

## 4. 權限與停止條件

初始化只讀；沒有總監／監工明確授權的新 PR 或工單，完成回報即待機。不得自行 commit／push、合併、force-push、部署、發布、重上傳、覆寫或刪除 Release／tag／附件；不得啟動有付費可能的 CI、變更帳戶／秘密／帳務，也不把過往一次性授權沿用為永久權限。已發布雲端歷史不受本地 1.2 GB 限額支配。

不讀取、複製、上傳或公開私人照片、個資、憑證、任意 userData／家目錄；去識別化證據只列 repo 相對路徑、必要 SHA、結果。不得自動開 App、相機、Webex 或搶前景；預設 hidden，任何前景測試須先說明目的、預計時長、會出現哪些視窗及影響，取得使用者明確同意。OS 權限／簽章資源缺口據實記錄，不繞過保護。

一般使用者以 GUI 使用，不要求終端機、手改 JSON、刪 DLL 或自行組 runtime。設計先讀 `hegelian-design-reasoning`；涉及視覺／互動時實讀 awesome-design-md、awesome-design-systems、open-design 三項 Skill 及必要參考，沿用 `DESIGN.md`。檔名或交接描述不算已載入 Skill。沒有授權前只記錄發現，不重做已完成工程。

## 5. 第一次回報格式

以繁體中文、約五個短項回覆：

- **已核實**：GitHub 實際讀取的範圍、ref／時間，以及未讀到的來源。
- **目前身分**：main、固定交接 commit、PR #5 base／head 與狀態、其他活躍 PR／Release。
- **與交接差異**：只列有證據的變更；無法比較就標未知。
- **完成與缺口**：區分已記錄測試、本人實跑、Windows／Mac／Webex／前景待驗；b6 已發布、PR #5 未合併與歷史缺失附件尚未復原的狀態。
- **待命／下一步前提**：無新工單則明說已完成唯讀初始化，等總監／監工派工；遇缺檔、權限或身份矛盾，列具體阻塞，仍完成其餘只讀核查。

不得僅複述這份交接便宣稱已掌握 repo，也不得把此回報當成使用者驗收或 BAC-01 已退出的證據。
