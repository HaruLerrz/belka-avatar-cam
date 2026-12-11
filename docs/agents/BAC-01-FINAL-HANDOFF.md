# BAC-01 完工交接｜Belka Avatar Cam

交接基準：2026-12-11，Asia/Taipei。對應 [PR #5](https://github.com/HaruLerrz/belka-avatar-cam/pull/5) 與[完工交接授權](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7605662162)。本文件供接任維護者與監工使用；一般操作入口仍是 [README](../../README.md)。

**以下初次交接快照記錄當時已提交啟動修正、尚未封裝的狀態；其後已補製三平台本機候選，當前狀態見第 0 節。** 接任者先核對本文件與 GitHub 當前狀態；新的工作仍須有明確授權。

## 0. 其後補做本機候選（2026-12-11）

初次 source-only 交接之後，依使用者新要求完成 Windows Setup、Mac arm64 與 Intel 三份本機候選；包內 app source 固定 `e53515ed04f76e8a90d40cb88095c458fdb55a45`，production fingerprint 仍為 `b6e7b2a5ead75350454945407fd8297c2eac63340e91a49e36545c71c193777a`。第一批封裝的授權／測試媒體缺口已退回修正；其四個自建大失敗輸出已清理，只保留小收據／失敗記錄與來源提交，當前以重製後最終包的實物 hash 為準。三包已以 [b6 開發預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7)發布，14 附件經獨立匿名 API／下載核對；仍未合併或完成 Windows／Mac 真機與 Webex 驗收；實包限定靜態審核已通過，附三項 Windows notice 僅 LF→CRLF 的精確例外；交付清單 checker 已通過：14 檔、指定範圍 stalePackageBytes=0、issues=[]；不宣稱所有 notice raw 一致。

發布 ID `477626135`、時間 `2026-12-11T03:23:09Z`、tag 指向包內來源 `e53515ed…`；後續文件 head 不改寫包身分。c6 source-only 與 33f 本機候選狀態保留為各自日期快照；上傳前 delivery.json 不回寫。

候選檔名、大小、SHA、歷史與未測範圍見[三平台本機候選補充](../verification-pr5-local-installers.md)。後續僅文件提交與上述包內程式來源分開。下列原始交接時間、API 快照、source-only closeout 與測試數字保留為歷史；不能把新包偽裝成當時已有。


## 0.1 交接成品正名（2026-12-11）

依[更正工單 7609683223](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7609683223)的 2026-12-11T04:26:04Z 修訂，工單本身稱為 Meta Prompt；BAC-01 親自產生並交付的成品稱為 [BAC-02 接任 Prompt](BAC-02-PROMPT.md)。總監將完整成品貼入一個新的 Codex 對話，BAC-02 直接唯讀初始化、回報並待命，無須再生成 Prompt 或使用第三個對話。

目前四份交接資料為本文件、[closeout](BAC-01-CLOSEOUT.json)、[初始化規程](BAC-02-BOOTSTRAP.md)、[接任 Prompt](BAC-02-PROMPT.md)。最終提交 SHA 與四份固定連結由 BAC-01 的交付回覆及 PR 回執提供；最新 PR head 必須另外核對，不將文件提交當作包內程式來源。

初次固定包 c6c2144bbaec9360d086f773fae5bbf94a46ffd0 與發布後正名前文件 49f48da82b9f5b9f85a8edd2ad6d7571ad5073df 均維持原樣，第四檔仍用歷史名稱 BAC-02-META-PROMPT.md。目前舊路徑只保留轉址說明。既有程式、672 項測試、24 次 hidden 量測、b6 已發布與實機待驗記錄沒有重做或改寫。此文件返修不表示 BAC-02 已在新對話完成接任；監工語意複審仍待完成。

## 1. 初次交接時的版本快照

| 對象 | 固定身分與狀態 |
| --- | --- |
| PR #5 已完成程式 | `implementation_code_commit`：[38743b8a318c4074afcfa318e0f4183217458bb6](https://github.com/HaruLerrz/belka-avatar-cam/commit/38743b8a318c4074afcfa318e0f4183217458bb6)；production fingerprint `b6e7b2a5ead75350454945407fd8297c2eac63340e91a49e36545c71c193777a`，視窗短碼 `b6e7b2a5ead7` |
| 初次交接時的雲端下載版本 | [v0.1.0-dev.6-75eb2d3e1ba6](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-75eb2d3e1ba6)；包內來源 `54f2d72ce0dd0ee5256737694edfcd6083d659e5`；14 附件，共 901,958,215 bytes；不包含本輪啟動修正 |
| 本輪盤點的已安裝版本 | `94b07fb411ad`；僅唯讀盤點程式與 data 聚合 metadata，沒有升級或覆寫它 |
| 交接文件版本 | 承載本交接檔的不可變提交；完整 SHA 與固定連結由 BAC-01 的最終交付回覆及 PR 回執提供。文件提交與上述程式提交分開追溯 |

2026-12-11 09:50:51 的匿名 GitHub REST 快照確認 repository 為 Public、預設分支 `main`。當時 `main` 是 `2f41154ab6d99ead61cae034cde3b73b7abb8cbb`，PR #5 分支是 `perf/startup-footprint-and-release-history`，head 為上述程式提交；PR #5 為 open／Draft／unmerged。

[PR #3](https://github.com/HaruLerrz/belka-avatar-cam/pull/3) 保持 open／Draft／unmerged；[PR #2](https://github.com/HaruLerrz/belka-avatar-cam/pull/2)、[PR #4](https://github.com/HaruLerrz/belka-avatar-cam/pull/4) 均 closed／unmerged。公開前成果曾以獨立提交整合至 main，不能因此把 PR #3 寫成已合併。PR 開啟不代表 Codex 已自動接單；本交接也不授權合併任何 PR。

活躍分支與固定程式／文件定位（狀態仍以 API 重讀為準）：

| 分支／PR | head 或固定追加提交 | base／狀態 |
| --- | --- | --- |
| main | 2f41154ab6d99ead61cae034cde3b73b7abb8cbb | 預設分支 |
| docs/public-readiness-human-first／PR #3 | 82b5cda95dc685851c148bfa5c086212790170d4 | API base 快照 c953ea17ecc09d0a79842f4d0f421fe5e7f83be5；open Draft，未合併 |
| perf/startup-footprint-and-release-history／PR #5 | 程式 A 38743b8a318c4074afcfa318e0f4183217458bb6；驗證文件追加 030b6f9cea3d725f8cf79d017aa5f9899e3ef4f4 已推送 | base 2f41154ab6d99ead61cae034cde3b73b7abb8cbb；open Draft，交接文件另追加 |

初次交接快照中，本機主 checkout 的 main 是乾淨狀態；該輪工作位於其相鄰 PR #5 checkout（repo 相對位置 ../belka-avatar-cam-pr5）。另有三份歷史 worktree 註冊，未重做磁碟內容／清理安全核查，不得由註冊存在推定可刪。最新本機 release/ 為 14 檔、901,958,215 bytes；本輪只建一份隔離 runtime，stage 約 438.31 MB，整個本輪證據區約 692.06 MB logical（含 stage、profile、快取／build），跳過 dependency junction 計數。這些是本機測試副本，未作為安裝包上傳；沒有為交接刪除資料。


## 2. 產品本質與不可退回的要求

Belka Avatar Cam 讓一般 Windows／Mac 使用者用自己的照片準備可操作的人物，透過虛擬攝影機輸出到視訊會議。核心日常流程是「打開程式 → 載入已保存人物 → 看預覽 → 開始輸出」。初次素材準備較長，日常播放應重用結果。

- 日常流程用圖形介面完成；不要求終端機、JSON、手動去背、對齊、rigging 或預錄示範影片。
- 功能面向一般使用者與不同臉型、衣著、髮型、房間；私人參照不能變成某個人的專用參數或其他人的必交素材。
- 基本播放不使用實體攝影機、麥克風、即時臉部追蹤或逐幀生成模型。聲音由會議程式原有麥克風處理。
- 說話是手動開始／停止的預製嘴型，沒有語音／音素同步。模型可能重建不正確的牙齒、口腔、表情及不可見細節。
- 人物與固定房間的光線、距離、透視在生成完整場景時處理；即時濾鏡只改成像，不能重建光學焦段或圖外空間。
- 不提供共用隨機背景輪播。每人保留自行確認的場景；相機質感作用於整景，不依某個人的五官調參。
- 程式測試、圖片格式正確、候選包存在與真人自然度各自驗收。不能把問題清單或待驗項目當成正式首版交付。

規格以[產品規格頂端的兩階段修訂](../product-spec.md)、現行[Windows 指南](../windows-dev6-guide.zh-TW.md)、[Mac 指南](../mac-candidate-guide.zh-TW.md)及後續驗證文件為準。規格、架構和驗收檔保留早期路徑；其中舊單圖可直接製作、僅待機表情、自有 Mac Extension 等敘述，不可越過後續修訂當成現在的產品能力。

## 3. 全功能地圖

下表描述目前原始碼／介面的責任，並不宣告每項已在三種真機及會議端驗收。

| 功能區 | 可觀察流程與限制 | 主要來源／文件 |
| --- | --- | --- |
| 首次開啟／照片 | 先呈現可操作介面，選照片即保留原照；背景還原失敗可重試或略過改選，取消不刪原檔 | `main.ts`、`renderer.ts`、`photo-input.ts`、`startup-lifecycle.ts` |
| 外部圖片 AI | 兩個階段取得完整場景，再拆成真透明人物與不透明無人房間；提供可複製指令、參考 PNG 與結果匯入 | `asset-workflow.ts`、`camera-scene-instructions.ts`、`body-layer-instructions.ts` |
| 三圖／草稿保存 | 同一場景來源、批准狀態、SHA 與共同取景；草稿重啟續作；主程序阻擋缺圖製作／輸出 | `source-scene-storage.ts`、`body-layer-source.ts`、[三圖流程驗收](../acceptance.md) |
| 元件與運算 | Windows 輕量 ONNX／DirectML、原版 CPU／NVIDIA；Mac 候選 CPU。安裝前顯示容量與空間，支援進度、ETA、取消、重試及已驗快取重用 | `component-installation.ts`、`light-component-installation.ts`、`mac-component-installation.ts`、`acceleration.ts` |
| 一次性製作 | 本機預訓練模型推論後保存圖集；不訓練照片。日常播放不再載入 Python／PyTorch 逐格推論 | `motion-preparation.ts`、`tools/native-motion/`、`tools/light-motion/` |
| 取景 | 人物先按完整保留場景製作，再調共同 16:9 框；後續拖動／縮放無須重製動態。空間不足回 AI 完整場景階段 | `frame-editor.ts`、`frame-view.ts`、`scene-view.ts` |
| 待機／動作 | 安靜待機、可選稀疏眨眼、小幅微動；1 點頭、2／3 本人左右、4 回待機、5 手動說話 | `motion-controller.ts`、`natural-idle.ts`、`natural-speech.ts`、`clip-player.ts` |
| 說話更新 | 四段通用嘴部短句與可變停頓；舊資料可按提示補嘴型，不以放大口型或降低 FPS 放慢時間 | `speaking-preparation.ts`、`tools/native-motion/speech-motion-v4.json` |
| 小控制窗 | 可置頂；滑鼠／局部方向鍵控制頭眼或身體。眼睛跟隨、放開保持分開選；Esc／全部回正／關閉清姿態 | `controller.ts`、`controller.html`、`aim-control.ts` |
| 身體微傾 | 真透明人物與固定背景的有限平面前／側傾；不是 3D 重建。缺真分層或 WebGL 不可用時明示停用身體 | `body-layer-webgl.ts`、`body-lean-webgl.ts`、`layered-motion.ts` |
| 表情家族 | 原照、嘴角放鬆、嘴角稍揚、微笑；非原照需明確製作完整動作家族，快取後可切換；所選／使用中分開 | `expression-family-storage.ts`、`expression-ui.ts`、[一致性驗證](../verification-expression-profile-consistency.md) |
| 畫質／成像 | 預設原生 720p，另有 320×180、640×360；舊筆電成像／數位雜訊；可關閉濾鏡、眨眼與訊號效果 | `webcam-sensor.ts`、`ccd-sensor.ts`、`signal-artifacts.ts` |
| FPS／緩衝 | 預設每次獨立選 4–8 FPS，可在 4–24 FPS 調整；動畫依單調時間。固定可選 0／100／200ms 緩衝、有界佇列 | `shared.ts`、`frame-protocol.ts`、`virtualcam-supervisor.ts` |
| 快捷鍵／偏好 | 視窗內單鍵與選用全域組合鍵；註冊衝突可見。保存畫質、FPS、效果、快捷鍵及小窗偏好；不自動開始輸出／說話 | `preferences.ts`、`shortcut-labels.ts`、`main.ts` |
| 備份／恢復 | 人物備份包含原照基底、已備妥表情、三圖與取景；來源逐項驗證；舊備份缺件仍保留並引導補齊 | `expression-family-backup.ts`、`motion-bundle.ts`、`source-scene-storage.ts` |
| 鏡頭／診斷 | 安裝登記、helper 就緒、實際本機送幀與會議接收分開呈現；可停止、取消及有界退出 | `camera-backend.ts`、`native-setup.ts`、`virtualcam-supervisor.ts` |
| 資料與空間 | 可選安裝位置，data 跟隨程式；明確移除系統鏡頭，另可釋放原版製作元件；私人資料不隨分享安裝檔 | `portable-storage.ts`、`component-storage.ts`、平台指南 |

## 4. 兩階段 AI 與三張素材

1. **完整場景。** 用原照與程式指令取得一張包含人物、普通房間、共同照明與足夠周圍空間的不透明 PNG。由使用者確認身份、構圖、透視、表情與光線。已有合適完整圖也須明確確認。
2. **從批准圖拆層。** 分別複製人物去背與空房間指令；兩次都附同一張批准圖，每次只要求一張圖。人物 PNG 必須有真正 alpha，椅桌留在完整、不透明無人房間；不重畫人物或改機位。兩個結果最後一起匯入，或用僅含圖片的 ZIP。
3. **確認三圖並製作。** 三張原始素材完整保存；程式檢查尺寸、比例、透明度、來源與場景狀態。完成一次人物製作後，再調輸出取景。單純取景不重製；素材改動則依來源身分重新準備。

棋盤格畫素不是真透明，JSON 也不會替圖片新增 alpha。外部 AI 有能力輸出透明 PNG，不保證每次都成功；指令與介面必須說清結果契約、同階段重試及保留原成果。不能把固定失敗補救或手動修圖當成一般使用者必懂的前置步驟。

程式不代傳圖片。使用者主動儲存附件並交給自己的圖片 AI；外部平台的帳號、費用與資料規則依該服務。Belka 的本機製作不需要付費 API，不要求信用卡或雲端金鑰。

## 5. 架構與安全關卡

完整說明在[架構](../architecture.md)。下列檔名皆相對 repo，入口位於 `apps/desktop/`，共用影像與動作核心位於 `packages/avatar-core/src/`。

| 層級 | 入口與責任 |
| --- | --- |
| 主程序 | [main.ts](../../apps/desktop/main.ts)：視窗、受限 IPC、資料／場景驗證、保存、原生與元件子程序、快捷鍵及輸出擁有權 |
| renderer／preload | [renderer.ts](../../apps/desktop/renderer.ts)、[preload.ts](../../apps/desktop/preload.ts)、[shared.ts](../../apps/desktop/shared.ts)：GUI 工作流、有限 bridge、共用型別與輸出條件；不讓任意 renderer 指令執行 shell |
| 啟動協調 | [startup-lifecycle.ts](../../apps/desktop/startup-lifecycle.ts)：paint／UI-ready 雙 gate、單次 owned run、取消、重試與關閉 drain；[startup-timeline.ts](../../apps/desktop/startup-timeline.ts)分段事件 |
| 動態與圖片契約 | [motion-bundle.ts](../../packages/avatar-core/src/motion-bundle.ts)、[rgba-png.ts](../../packages/avatar-core/src/rgba-png.ts)：實際 PNG、來源／manifest／像素摘要、共用中性錨點、region／padding 與解碼預算 |
| 剛讀取包的單次交接 | [startup-motion-validation.ts](../../apps/desktop/startup-motion-validation.ts)：先完整 parse，再僅對同一物件／source／全包 digest 發一次票。clone、修改、錯來源或票失效回完整 parser；不是 IPC bypass flag |
| 播放與成像 | `clip-player.ts`＋Canvas／WebGL：共享內容時鐘、局部 patch 取代、真透明前景只合成一次；最後套整景成像、取景及輸出縮放 |
| 平台 bridge | `virtualcam-supervisor.ts`＋BVC1 完整 BGRA 影格協定；Windows `native/windows/` broker／MF source；Mac `helpers/virtualcam/`＋官方 OBS Camera Extension |
| 建置／封裝 | `tools/build.mjs`、`build-fingerprint.mjs`、`package-bootstrap.*`、`package-macos-bootstrap.*`、`build-bootstrap-installer.py`；封裝須另做來源、授權、雜湊及實包驗證 |

原始場景使用內容定址保存；canonical C／F／B 是共同取景的衍生品，不覆寫完整原圖。真圖層目前的七段 clips／十一個檔案受 96 MiB 解碼與 32 MiB 匯出預算約束；這些上限不是整個 App 或一次性模型推論的記憶體上限。

輸出前 main 再驗三圖完整性、當前 motion、來源綁定分析、canonical source、表情 desired／active 一致及當前預覽 ACK。UI 按鈕亮起、準備元件可用、鏡頭完成登記各自不能替代這些條件。送幀 queue 有界，停止、session 更新與退出須清理，晚到結果不能覆蓋新操作。

## 6. Windows、兩種 Mac 與 Webex

| 平台 | 當前候選路線 | 驗收與未完成事項 |
| --- | --- | --- |
| Windows 11 x64 | 自有 Belka Media Foundation 虛擬鏡頭；主程式可選資料夾安裝；鏡頭管理另需系統授權；無日常 OBS 依賴 | 舊版本有指定範圍的原生／Webex 歷史紀錄；75eb 新包及本輪修正不能沿用為已安裝／Webex 全過。Windows 10 fallback 未實作 |
| macOS 13+ Apple arm64 | 原生架構候選 ZIP；CPU 備料；官方 OBS Camera Extension＋pyvirtualcam adapter；首次在 OBS 啟用再停止，日常由 Belka 送幀 | Mac 真機、Finder 放置、Gatekeeper、CPU 製作、鏡頭／Webex 均待驗；未有專案 Apple 簽章／公證、未完成 MPS 加速 |
| macOS 13+ Intel x64 | 與 arm64 分開的 Intel 候選；相同 GUI／CPU／OBS 路線 | 需單獨真機驗，不能由 Windows 靜態檢查或另一架構結果推定通過 |

Windows Webex 選名稱以「Belka Avatar Cam」開頭的鏡頭；Mac 候選選「OBS Virtual Camera」。聲音使用 Webex 原麥克風。首次開啟既有 OBS 可能沿用會啟動相機／麥克風的場景，須依 Mac 指南先提示；不得默默啟動。

目前 `native/macos/` 自有 Camera Extension／producer／host bridge 是保留的 source-only 歷史路線，沒有正式可用身分。AGENTS 早期自有 extension 方向不能代替現行 Mac 候選指南。使用者沒有提供可用 Apple Developer 帳號；不能假設可自行購買、簽章或安排付費遠端編譯。

「本機正在輸出」只代表 helper／本機影格回報，Webex 是否收到、組織政策是否允許仍須實測。實機前景測試須先說明目的／時長並取得同意；本交接不擴張為開啟鏡頭、麥克風、OBS 或會議的即時操作授權。

## 7. PR #5 的修改與實測結果

詳見[啟動與容量驗證](../verification-startup-footprint.md)及[去識別化證據](../evidence/startup-footprint-20261211.json)。完整 log 已實際讀取並核對，下面不以未執行的計畫當作結果。

### 7.1 已完成的程式修改

- 先建立視窗、綁定主要操作與有限 IPC；paint-ready 與 renderer ui-ready 都完成後，才平行還原人物／家族與檢查製作元件。
- 僅當候選的磁碟 PNG、來源、家族及場景完整性通過後才發佈人物；預覽未 ACK 前 main 仍阻擋輸出。
- 同 source 的有效 neutralAnalysis、完整人物與 seed 重用，避免啟動時重分析或重存同一圖包；透過一次性 owned 票據消除主程序第二次 PNG parse，持久化核驗與一般 IPC 的完整 parser 保留。
- 載入失敗仍能選照片；支援重試、略過與關閉。每個 owned run 的晚到結果失效，取消選檔可重新載入原人物；舊 metadata 原子遷移只由當前 run 提交，清理自己建立的 pending 檔。
- Mac environment 初始回覆不再等待完整 runtime；真鏡頭使用 runtime 時仍檢查檔案及版本身分。此為程式路徑修正，沒有 Mac 真機結果。

### 7.2 同機 hidden 前後比較

baseline 是 PR #5 起點 `7fb258b092852dd7786eed2f7261e056c452db0b`，production fingerprint 與 75eb 相同；after 是上述 b6 修正。兩版共用 Electron 45.6.1、Node 24.23.0 與隔離 runtime。Windows 11、i7-10875H、約 64 GiB RAM、NVMe，使用公開來源綁定的 synthetic 七段圖集 fixture，不使用私人 profile。

24／24 次 hidden 完成必要事件；每版空人物／完整人物，各 fresh／warm 三次。fresh 是新 App／Chromium profile，沒有清 OS page cache 或重開機。下表為中位數，小樣本不作 SLA：

| 情境 | UI handlers＋IPC 秒，before → after | 人物預覽／可輸出秒，before → after |
| --- | --- | --- |
| 空人物，新 profile | 6.50 → 2.69 | 無人物，不適用 |
| 空人物，暖啟動 | 6.92 → 3.13 | 無人物，不適用 |
| 完整人物，新 profile | 12.42 → 2.54 | 19.88 → 11.20 |
| 完整人物，暖啟動 | 11.62 → 2.54 | 19.94 → 9.51 |

hidden 的 UI-ready 代表 listener／布局／enabled 與只讀 clock IPC；沒有使用者實際點擊，也沒有 first-window-visible 事件。預覽事件要求實際寫入 canvas，可輸出事件要求按鈕具備資格；整套量測沒有呼叫 output:start、相機或 Webex。此 fixture 無 bodyLean，不能宣稱 WebGL 身體初始化或真人動畫自然度已通過。

完整人物的同程序 restoreAvatar 中位數 4.16 → 2.63 秒；加速檢查 3.08 → 4.90 秒，後者移到 UI 後且與還原重疊，不能說檢查本身加快。PNG parse 仍在 main，完整載入期間的連續 IPC 延遲及 CPU profiler 未做。原生 OS loader／防毒／SmartScreen 個別耗時為 UNKNOWN，first-js 複合時間不能當純 loader 測量。

### 7.3 可核對的軟體驗證

- 完整串行核心回歸 **672／672 PASS**，0 fail／skip／cancel，248,977.2892ms。整份 log 72,436 bytes，SHA-256 `c14b17f8621c5c3aa973f403c8ecace7867e5dd0823c95114af3a684b55af78f`。
- 新 focused main／lifecycle 15、renderer 10、單次驗證票據 4，均包含在 672 中，不另加總。
- 首次完整執行為 648 PASS／24 FAIL：三個 source-extraction harness 缺少新依賴。補齊真 helper／fixture 狀態，原 28 個 cases 的斷言不放寬，focused 28／28 及全套重跑通過；首次失敗 log 保留。
- TypeScript noEmit、桌面 build、差異格式 PASS；隔離 benchmark 守衛 14、純 VM observer 4 PASS。這些守衛／mock 結果不冒充 GUI。
- 提交後重建的 main／renderer／preload 與實測內容逐 byte 綁定；原 dirty 量測 build-info 與 raw log 身分保留，不把當時祖先 SHA 改寫成提交後身分。

本輪 after 的實際前景視窗、私人 profile、新 Setup 安裝、相機送幀、Webex、Mac arm64／Intel、簽章／公證及 OS cache-cold 均 **NOT_RUN**。先前的實機或軟體通過不填補這些空缺。

## 8. EXE 239 MiB 與真正的容量帳

官方 Electron ZIP 的 electron.exe、94b 安裝中的 Belka EXE、75eb Setup 內 EXE，三方都是 **250,806,784 bytes（239.188 MiB）**，SHA-256 `31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32`。它是重新命名的官方 Electron／Chromium／Node 程式，照片、模型與本案 JS 不在該 EXE；旁邊 DLL、PAK、ICU、snapshots 仍有必要角色。

| 對象 | logical bytes | 適用身分 |
| --- | ---: | --- |
| 已安裝主程式，不含 data | 441,670,883 | 94b，338 檔 |
| 已安裝 data 聚合 | 652,358,338 | 94b，2,923 檔；只 stat，未讀私人影像或檔名 |
| 兩者合計 | 1,094,029,221 | 去重 file allocation 合計 1,099,931,128 bytes；不含其他磁碟管理成本 |
| 現行 Setup 下載 | 198,701,029 | 75eb；不是安裝占用 |
| 現行 Setup 包內展開 | 441,704,828 | 75eb，337 entries；未重新安裝測 allocation |

75eb 中 72 個 Electron 檔共 375,002,056 bytes，占展開 84.90%；兩個輕量分析模型約 20.13 MB，WASM 約 19.02 MB，55 語系約 51.19 MB。已安裝 data 的模型約 321.78 MB、製作元件約 259.35 MB、人物／來源約 47.61 MB，均與 EXE 分列。

啟動量測階段的 dist 從 25,163,641 增至 25,227,442 bytes（+63,801）；**當時沒有縮減 EXE、已安裝占用或產生新 Setup**。後續候選另記第 0 節，沒有把新包當成瘦身成果。語系縮減理論約可省 50.01 MB，但 fallback／原生對話框與各 OS 尚未驗；source maps 等小項也未裁。不能把容量分析寫成已成功瘦身，也不能由檔案大小直接宣稱啟動瓶頸。

原則是先保留 Electron 並改善載入時序／快取。若未來評估 Tauri／系統 WebView 或兩套原生 UI，須另外驗證 WebView runtime、offscreen BGRA、快捷鍵、WebGL、資料移轉與 Mac 整合；本輪未重寫框架。

## 9. 已發布下載、保留與恢復

初次交接時已發布的 [75eb 下載頁](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-75eb2d3e1ba6) 的 14 附件包括三主包、Windows Light 和十份指南／收據／完整性 metadata。一般使用者只取自己的主包與所需元件。下列身分實讀自既有交付收據與公開稽核；本輪只讀 API metadata，沒有重新下載全部附件或改動它們。

| 主附件 | bytes | SHA-256 |
| --- | ---: | --- |
| Windows x64 Setup | 198,701,029 | `696450649dbcb18412931e0608506494096ed683f6980de0284cadc3b0f31083` |
| Mac Apple arm64 ZIP | 158,235,346 | `55cbfe5c03caa02aff4acc56faa484204f82d21ca5d1b93a01ea5eba6770f170` |
| Mac Intel x64 ZIP | 162,690,993 | `ea66014ec6958b2e6751e9b821b157f745063bc81b9000723228841b9c9898b6` |
| Windows Light ZIP | 381,796,438 | `2e381d5d48ad5b130e67241495254779e8bffc8e9674cb09e327f619825aa2db` |

三主包均小於 200,000,000 bytes；這個下載預算不含按需元件與安裝後占用。Windows Light 安裝約 581 MB；原版 CPU／CUDA 分別約 790 MB／3.28 GB 下載。DirectML 依實際能力選 NVIDIA／AMD／Intel，啟用失敗明示較慢 CPU；AMD／Intel 全程尚待真硬體驗。Mac CPU／OBS 下載量另依指南及架構，不能套 Windows Light。

依[留存規範](../release-retention.md)，本機 `release/` 可按具體清單整理最新交付與中間包，本機 1.2 GB 守衛不授權 GitHub 雲端刪除。已發布 Release／tag／原始附件及雜湊預設保留；例外需具體版本、理由及新授權。版控內封裝／CI 未找到自動退役雲端入口；兩份 ignored 歷史一次性退役工具未修改、未執行，也不得放回新發布預設流程。

94b 與 28a 頁面／tag 仍在，但目前均 **0 附件**。本輪[限定恢復盤點](../release-recovery-inventory.md)檢查 26 個既有開發／封存範圍、1,005 檔，沒找到六份歷史主包的完整原始 bytes；六項都是 REBUILD_REQUIRED。小收據、source snapshot、tag、Git bundle 無法還原原安裝包，也不能說全電腦所有外部備份都不存在。

若另獲授權找到原檔，先整檔核 bytes／SHA，再做隱私、授權與實包驗證；94b 有已知隱私修復歷史，尤其不能直接回填。若重建，使用新版本／新 SHA，不能假冒原位元組或覆蓋歷史身份。本工單未恢復、重建或重新上傳任何 Release。

## 10. 隱私、授權與事故教訓

- 照片、場景、模型與已做人物以本機保存；應用程式旁 `data/` 可隨完整資料夾搬移。分享原安裝檔／下載頁，不分享含個人 data 的安裝資料夾。
- 原創 source 採 MIT；模型、第三方程式、二進位、OBS／pyvirtualcam、DirectML 等仍依各自條款。詳見[依賴與授權](../dependencies.md)，不能全概括為 MIT。
- 公開前曾修復新來源／新包的私人路徑與聯絡資料；舊 GitHub PR／SHA 物件仍可讀取。既有 scoped 安全／授權結論為 GO_WITH_NOTES，不宣稱完全歷史清除或無條件安全。只連[公開稽核](../publication-audit-report.md)，不重刊私人值或舊受影響 blob 定位。
- 透明背景曾被外部 AI 畫成棋盤格；分開單圖生成契約與雙圖匯入，檢查真 alpha。錯誤留在原階段，不讓下一步跳回第一階段或使原圖消失。
- 舊估計遮罩造成髮絲雙影、椅子變色／接縫；現行真 F/A＋固定 B、局部 patch 取代與單次合成有明確責任。Light／原版共用的合成錯誤不能藉換 GPU／模型宣稱解決。
- 嘴型單一、過慢、嘟嘴及過度露齒曾被退回；現有通用多段嘴型、閉嘴間隔與單調時間改善結構，真人自然度仍須連續片段驗收。
- 過去忽略 evidence 連結與 Markdown 粗體曾造成公開 404／顯示錯誤。公開摘要連 tracked 文件／去識別化 JSON；ignored 原始證據只記定位與 hash，不建立公開下載假連結。
- 本機清理曾與雲端退役混淆，造成歷史附件不可下載；現行政策分開處理。不能用上傳新版、舊一次授權或小收據存在，推導可以再刪雲端或唯一原件。
- 本輪測試先暴露舊 harness 未注入新依賴；保留失敗、修 fixture 且不放寬斷言，再跑完整串行。不能只報最後綠燈而隱藏實際失敗原因。

## 11. 下一步與授權界線

PR #5 程式工作及其後的三平台本機候選已補做；候選最終稽核、雲端狀態與未驗事項見第 0 節。接任先核對遠端與證據，不自動開新功能、發布、合併或清理。

| 優先序 | 可獨立處理的工作 | 開始條件／完成界線 |
| --- | --- | --- |
| 1 | 審讀本交接、PR #5 的程式及驗證／公開 JSON，核對 main／head／下載身分 | 唯讀；不把 open PR 當自動派發；有實質差異就記錄 |
| 2 | Windows 修正後的可見啟動、換照片／取消／重試、既有人物與真實按鈕操作 | 實機前景測試須先說明目的／時長並取得同意；不直接開私人 profile 或改已安裝程式 |
| 3 | 本機三平台候選已製作；後續核實新 Setup 安裝／保留 data、體積及虛擬鏡頭 | 封裝是其後新授權的工作；實機測試另依範圍處理；75eb與94b不覆寫，靜態驗包不等於安裝通過 |
| 4 | Windows Webex 個人預覽／前景快捷鍵／背景穩定性與實際動作自然度 | 鏡頭及會議操作另確認；記錄版本、設定、相似度、嘴型、髮邊／椅子、FPS／延遲，不自動加入會議 |
| 5 | Mac arm64 與 Intel 各自 Finder／Gatekeeper、CPU製作、OBS設定、鏡頭及Webex | 取得真機與操作者；簽章／公證及帳號另處理；無付費CI或代付款授權 |
| 6 | 視量測需求做主程序 parse offload、語系裁剪或架構小型比較 | 新工單先固定問題、利益與等價性門檻；不能把本輪 UNKNOWN 當已有結論 |
| 7 | 歷史包恢復 | 先找原 bytes／hash／來源、再安全審查；任何重建或上傳另立新授權，不回填可疑舊包 |

禁止承襲為默認授權的操作包括：merge／force push、改可見性、公開或重新上傳二進位、改 tag／Release／正式附件、付費 Actions、Apple 付費帳號、啟動相機／麥克風／OBS／Webex、覆寫已安裝程式、讀取私人影像、移除舊包／模型／唯一原件。必要操作先完成可審閱的具體方案，再依當時授權處理；不用為一般可逆修正反覆要求同一項許可。

## 12. 接手閱讀、重現與證據保存

依序讀 [README](../../README.md)、[AGENTS](../../AGENTS.md)、[產品規格](../product-spec.md)、[架構](../architecture.md)、[DESIGN](../../DESIGN.md)、[驗收範圍](../acceptance.md)、[工單0003](../work-orders/0003-startup-footprint-release-history.md)、[本輪驗證](../verification-startup-footprint.md)、[保留規範](../release-retention.md)、[恢復盤點](../release-recovery-inventory.md)，再讀 PR #5 的正式修訂留言。

- 開發依賴以 `package.json`／lockfile 固定。`npm run check` 做型別檢查，`npm run build` 建桌面 dist；完整核心測試由 `tools/test.mjs` 建立各 test bundles。本輪最終證據是以相同測試串行執行的 672 項，不能把預設平行執行等同該量測條件。
- [隔離 benchmark 工具](../../tools/startup-benchmark/README.md)預設 hidden，使用單一 runtime、受限 marker／來源 inventory，不會呼叫輸出或模型。精確 fixture 的公開 canonical PNG 與真實來源分析未入 Git；只有 clone 無法 exact 重現，須具備保存的核准輸入，或另核新的合法 fixture。
- 公開數字與 log SHA 在[證據 JSON](../evidence/startup-footprint-20261211.json)；私有 raw logs／fixture／歷史小收據留在 ignored 的專案證據區。程式碼 push 不代表這些檔案已上傳或可任意清掉。
- 目前三主包與 Light、保留的原始／唯一資料及小型必要證據不能因交接而刪。開發依賴是否仍在、能否離線還原須現查；歷史清理收據不證明當前已具備所有依賴。
- 新的設計延用 DESIGN：awesome-design-md 的 Raycast中性層級、awesome-design-systems 的 Apple／Fluent鍵盤與狀態、open-design 的繁中／state coverage；按使用者規範實讀適用技能與資源。hegelian 方法先看核心流程，再決定檢查的存在、時間位置與關係；不把「延後檢查」誤寫成「省略檢查」。沒有實際載入的技能不得宣稱讀過。

配套交接入口：[BAC-02 啟動程序](BAC-02-BOOTSTRAP.md)、[BAC-02 接任 Prompt](BAC-02-PROMPT.md)、[機器可讀 closeout](BAC-01-CLOSEOUT.json)。以最終交接提交的固定連結讀取它們；其存在不擴張授權，也不取代待完成的實機驗收。
