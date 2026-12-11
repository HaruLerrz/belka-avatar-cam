# BAC-02 第一版缺口修補與限定背景驗證（2026-12-11）

## 1. 授權、來源與交接範圍

總監在提供五項未完成事項後指示「請做」，並明確要求先不做前景；目前沒有可用 Mac 或 Apple 簽章資源。本輪只做背景工程、隔離測試與本機候選，沒有開啟產品前景、安裝器 UI、實體相機、麥克風或 Webex，也沒有修改既有使用者資料。

- 工作分支：`codex/bac02-first-version`；程式來源提交：`c8e027f27283f8065db47c485cac2398a6d50f22`。
- 新 App fingerprint：`2c3a777098d57eff121c6403e98736ee1a47dfdc44c223103089b98fc0d4dff6`，136 個 production inputs。此值不是 Git commit、安裝包 SHA 或公開版本 tag。
- 基底 PR #5 head：`dc591759bca913939f1366057ed60a0536327047`；main／PR #5 base：`2f41154ab6d99ead61cae034cde3b73b7abb8cbb`。本輪施工前及交付前重新透過 GitHub 核對 PR 狀態和 11 則留言；PR #5 仍 open／Draft／unmerged。
- 初始化實讀歷史交接 `c6c2144bbaec9360d086f773fae5bbf94a46ffd0`（source-only）與 `49f48da82b9f5b9f85a8edd2ad6d7571ad5073df`（b6 已發布、正名前），各自四份交接檔；再讀上述 PR #5 完整 head 的現行交接四檔、交付證據及工單／指南。沒有改寫歷史快照。
- 在上述 main ref 實讀 README、AGENTS、product-spec、architecture、DESIGN、acceptance；PR #5 head 實讀正式工單 0003、效能／交付證據、retention／recovery、asset／native-camera／platform-setup、publication audit 及平台指南。留言 `7605662162` 和 `7609683223` 的修訂分開核對；後者 04:26:04Z 定義 Meta Prompt／Prompt。本輪沒有代寫 BAC-01 交接。
- 已發布 b6 的 tag／包內 source 保持 `e53515ed04f76e8a90d40cb88095c458fdb55a45`、fingerprint `b6e7b2a5ead75350454945407fd8297c2eac63340e91a49e36545c71c193777a`。Release `477626135` 的 14 附件 metadata／digest 與既有發布證據逐項一致。本輪沒有發布、重上傳、覆寫、合併、刪除雲端物件或執行 CI。

## 2. 實際修改

### Windows 安裝後磁碟占用

安裝器新增預設勾選、可取消的「減少主程式的磁碟占用」。在新解壓、逐檔 SHA 驗證的交易 stage 使用 Windows XPRESS8K，再完整驗證 SHA，才切換既有程式；只處理本次 manifest 擁有的 regular、單 hardlink、非 reparse 大檔。照片、`data`、元件與已安裝 runtime 不屬於壓縮範圍。這不會改寫 EXE bytes 或邏輯大小。

呼叫固定系統 `compact.exe`，不用 shell、遞迴或萬用字元。取消、逾時與子程序退出以 owned JobObject 管理；不能確認已退出時保留 stage、原安裝與資料，不能當成功 fallback。目的磁碟不支援時保留一般完整安裝並說明狀態。一般使用者不需 CLI 或手改 JSON。

各平台主程式封裝另排除五個已知本機除錯 sourcemap，保留其他 runtime／WASM／未知 `.map`；不刪 DLL、不換 Electron。開發用 dist 仍保留 sourcemap。

### 低 FPS 眨眼

公開照片的實際 NN／GPU 樣片發現 4／6／8 FPS 可錯過 70ms 闔眼峰值，整次只採到半閉眼。修正為每次事件在峰值後第一個 causal output slot 採用既有較完整閉眼 cell1；4／6 FPS 省略前導半閉。保留既有 250ms 曲線、不規則時序、手動動作優先權、停用開關與同素材，不重新生成圖包。

96 seeds × 4／6／8／24 FPS 的測試檢查閉眼格、共用時鐘與接管。既有表情映射測試明確以 12 FPS 驗證原三態映射，另加 4／6 FPS 的閉眼映射驗證，沒有放寬 production 守衛。

### Mac 自有 Camera Extension 接線

以固定打包 manifest 明確選擇 native／OBS backend；native 缺檔時直接阻擋並提示，不靜默回退 OBS。既有 OBS 候選打包明確標為 OBS。native stager 補齊當前主 GUI、小控制窗、worker、WASM、build identity、首次元件與授權輸入，並強制檢查編譯／簽章／來源收據。

這些是原始碼、模擬 staging 與 preflight 修補。Windows 上沒有 Mac SDK／Xcode，沒有生成新的可交付 Mac App，沒有簽章、公證或 arm64／Intel 真機驗證。既有 b6 Mac 候選繼續依賴 OBS；Mac 免 OBS 產品功能仍未完成。

### 設計來源

本輪實讀 `hegelian-design-reasoning` 與三份視覺技能。awesome-design-md 選讀 Raycast 的簡潔視覺層級；awesome-design-systems 選讀 Apple／Fluent 索引及官方鍵盤、checkbox／progressbar 規範；open-design 選讀 Raycast tokens、state coverage、中文 typography／accessibility。沿用既有 DESIGN 的深色介面、系統字型、可見焦點及具體狀態文字。實際映射已記入 [DESIGN.md](../DESIGN.md)，沒有引入框架或外部字型。

## 3. 親跑、靜態與真機分別記錄

| 項目 | 本輪結果與邊界 |
| --- | --- |
| 核心序列測試 | **683／683 PASS，0 fail／skip**；Electron 45.6.1 的 Node 24.23.0 node-mode，單一 concurrency。原始 log SHA `6fa7636b6877527db6dd60de8999a7ce9f1cb38ca5fe07e50317551c93bb5f23` |
| TypeScript／build | PASS；編譯結果、當前 source FP 與包內 build-info 綁定 c8e027f／2c3a777098d5 |
| 啟動隔離守衛 | 本輪小型 14／14 PASS；不等於重新跑 24 次產品啟動 |
| Python 封裝 fixture | 22／22 PASS（policy 2、Windows 8、Mac 12）；不製作完整 App |
| Mac native staging fixture | 10／10 PASS；preflight 明確阻擋無 Mac SDK／Xcode 的真實編譯 |
| Windows 安裝器 fixture | 44／44 PASS，包含取消、逾時、未確認退出、hardlink／reparse 與資料保留；UI 離屏文字／對比 78 checks，沒有搶前景 |
| full-package proof 小型 fixture | 7／7 PASS；另有五項 owned process lifecycle mock。兩者與實包結果分開 |
| 原始 672／672、24／24 hidden | BAC-01 歷史文件記錄；本輪初始化沒有親跑，也沒有讀回全部舊原始 log，不轉稱新版產品驗收 |

第一輪受限 sandbox 測試 678 項中 43 項因 symlink 權限／Temp 路徑大小寫及後續 cascade 失敗，1 skip；授權正常權限後 682 項只有一項舊測試把低 FPS 強制當三態而失敗。修正該測試的 FPS 前提、加新低 FPS guard 後，以上最終 683 項全通過。保留兩次失敗 log，不用早期結果冒充最終 PASS。

公開照片背景 QA 使用確認授權的人物與獨立房間，實際 ONNX／DirectML 推論 124 次 model render，142.351 秒；生成七圖集。NN 使用 RTX 2080 DirectML（允許 per-node CPU fallback），隱藏 WebGL QA 使用 Intel UHD／ANGLE，兩者分開記錄。

修正前後各三段 1280×720、32 秒的 4／6／8 FPS GPU 影片已完成實解碼核對；576 組 A/B 原始影格僅六個 idle 格改變，非 idle 逐 RGBA 不變。16 個共用說話時間跨 FPS 一致，477 組零 body pose CPU／GPU 格一致。已實看閉眼連格、嘴型、髮邊與 body 代表畫面。素材來自不同照片，光線與構圖有差異，不能替代兩階段 AI 同場景、真人自然度或會議驗收；沒有音訊同步結論。

## 4. 新 Windows 實包

- 檔名：`belka-avatar-cam-0.1.0-dev.6-2c3a777098d5-win32-x64-Setup.exe`。
- 198,114,755 bytes；SHA-256 `3ca84fb107ee34d093378fd3150bd54917d315ed0b6f20e929d8b6c0c081e71e`；未簽章、本機候選，未上傳。
- 內嵌 ZIP 197,992,393 bytes／332 entries／展開 438,639,973 bytes；installer UI revision 3。
- 來源提交 c8e027f 與 fingerprint 2c3a777098d5 與後續文件 head 分開記錄。

在新建 owned Temp 進行完整普通安裝，再用**同一新包**做最佳化升級：332 個 payload 檔案 SHA 全部通過，95 檔壓縮、0 失敗，owned process tree 已退出。`data` 只放入一份 81-byte 英文合成說明文字，升級後 bytes／file ID 保留；沒有照片、真人設定或舊版私人資料，因此這不是使用者既有安裝的完整升級驗收。

另外在上述**同一副本**原地解壓 95 檔、量測，再重壓量測；332 個 payload 的 bytes／file ID 全部不變，沒有第二個完整 runtime。以 `FILE_STANDARD_INFO` 實測：

| 範圍 | 邏輯 bytes | 最佳化前配置 bytes | 最佳化後配置 bytes |
| --- | ---: | ---: | ---: |
| 332 個主程式 payload 檔案合計 | 438,639,973 | 439,315,064 | 248,650,360 |
| 其中 `Belka Avatar Cam.exe` | 250,806,784 | 250,810,368 | 140,255,232 |

本機該副本的 payload 配置量減少 190,664,704 bytes，約 **43.40%**。這不包含檔案系統 metadata、`data`、模型／元件，也不是 C 槽淨釋放或其他磁碟的保證。EXE 邏輯大小仍 **239.188 MiB**、SHA 仍 `31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32`；檔案總管的「大小」不會因此變小。沒有量測壓縮後產品啟動速度。

安裝器採 `GetCompressedFileSizeW` 的 per-file sum 顯示檔案儲存量；本次為 438,639,973 → 248,154,600 bytes，對一般未壓檔不含完整 cluster rounding，因此與上表精確配置量分別列出。完整安裝證據 SHA `f1841e30cc8996971fa194b2ecf2701605b19b69e8514668cb83f658c76a277d`。獨立配置的詳細收據為 `artifacts/local/bac02-footprint-allocation-proof/evidence.json`，SHA `29561c3ab10bd1d7b58c95caa651b5775f85e4cb554aac6a0831114b7d287a05`；同目錄 `final-summary.json` 摘要 SHA `398bc621ba98b77de6426bebb85359da80eeac7891bcef5140bb751db520f077`，兩份用途分開。

獨立 streaming 審核完整 SFX 與舊 b6：332 entries 的 SHA／CRC、524 份來源 raw checkout／正規化 Git blobs 與固定 c8 樹、136-input FP 及實際 dist 通過。相較 b6，326 項逐 byte 不變，六項更新（source ZIP、bootstrap inputs、build-info、main、renderer、來源 revision 文字），精確移除五個除錯 map；native、模型、bootstrap 與 notices 的其餘指定項目一致。35 項 licenses/notices 保留 b6 原始 bytes，包含三項歷史 Windows notice LF→CRLF 附註（`Microsoft-Windows-Camera-MIT.txt`、`native/CppWinRT-MIT.txt`、`native/WIL-MIT.txt`），沒有聲稱對 Git raw 全部一致。

判定為 `PASS_SCOPED_STATIC_WITH_12_EXACT_HEURISTIC_NOTES`：掃描器在固定官方 Electron EXE 的內嵌資料找到 12 個非獨立 token 子串，均經局部判讀，綁定官方整包／EXE SHA、規則、offset 與 match SHA；不輸出匹配值，不擴大為 runtime 通用白名單。無未複審候選，來源新增 credential 命中為零；不保證任意秘密不存在，也不把未識別資料串說成特定用途。早期 reader prefix／dirty-tree 假設及 heuristic 候選所產生的 v1／v2／v3 失敗收據保留。

最終靜態審核 SHA `5479fb53b93b92a78a8aeca1bdbac23119362e69d9e8f07646d5b578da587fdd`；12 項精確例外補充 SHA `d1569c3d6abf2e5e877ddac0fce88117c7a79a3346e221cd383abdc76fcc88ac`。此審核沒有落地 payload、執行 SFX／App、反編譯 stub 或驗收原生鏡頭；不能當作所有授權／安全／真機行為的全面保證。

## 5. 五項缺口與剩餘前提

| 原缺口 | 本輪完成的部分 | 仍未完成 |
| --- | --- | --- |
| Windows 新包完整驗收 | 新 Setup、背景安裝／升級與資料保留證據另列 | 使用者明確暫緩前景；最小化後運作、全域快捷鍵註冊衝突、實際 Webex／虛擬鏡頭仍 NOT_RUN |
| Mac 免 OBS | native backend／stager 與防止靜默 fallback 的原始碼、fixture | 可用 Mac、SDK、Apple 簽章資源、編譯／簽章／公證及兩架構真機；產品功能未完成 |
| 人物自然度 | 實際 NN／GPU 公開樣片、通用低 FPS 漏眨眼修正 | 更多同場景、不同照片、連續真人會議樣片與總監品質驗收；不宣稱所有穿幫已解決 |
| 安裝後瘦身 | 新主程式選擇性透明壓縮、排除五個除錯 map、實包量測另列 | 239.188 MiB EXE 邏輯大小與上游 hash 不變；沒有壓縮既有模型／Light／私人資料，壓縮後產品載入效能另待驗 |
| main 整合 | 獨立工作分支及可複審的 Draft PR | 合併由總監決定；main 和既有 Release 不變 |

## 6. 證據與交付

機器可讀摘要：[bac02-first-version-20261211.json](evidence/bac02-first-version-20261211.json)。大型原始 log、公開照片衍生媒體、隔離 runtime、安裝包與逐檔清單保留在 ignored `artifacts/local/`／本機交付目錄，不加入 Git。小收據的相對路徑、bytes、SHA、時間與限定結果在摘要中提供；沒有上傳私人內容。

首次交付（文件 head `6bfb7535bb56a62740e5123db76b97a07de26dd9`）的本機 `release/delivery.json`、`START-HERE-zh-TW.txt`、`CHOOSE-PLATFORM-zh-TW.txt` 與 SHA256SUMS 已同步：14 檔、901,417,731 bytes。Windows 使用上述新候選；兩個 Mac 明示沿用 e535／FPb6 的 OBS 候選，沒有新 native Mac 成品；Light 原包不變。清單標為 `BACKGROUND_VERIFIED_FIRST_VERSION_INCOMPLETE`／`LOCAL_ONLY`（未上傳），沒有新的已發布 tag。後續僅補 metadata 的新快照見第 7 節。

正式執行 `python -B tools/check-release.py --json`：PASS，核四份主包／元件、`stalePackageBytes=0`、`issues=[]`；另以交付 receipt 核完整 14 檔 SHA。check receipt SHA `66f88071b52338d95ff35a8d79ed9d6d69f333b0f06b9bc4bde0770c9a90bfd1`，換入 receipt SHA `dbb66a0f5c98ffc374a4430108facb6a67e7fadbf9371c6110b343f9e92528dc`。

原 root release 的 17 檔（75eb 交付與本輪中間 ZIP／小收據）依逐檔 bytes／SHA／file ID 可逆保存在新建 `artifacts/local/bac02-preserved-75eb-before-2c3a777098d5-20261211/`；不回寫歷史 b6／75eb 上傳前快照。沒有刪除，搬移不計為釋放容量，沒有以本機 1.2GB 規則刪除任何雲端版本。沒有驗收前景、Mac 真機或 Webex，不能把本次背景 PASS 視為第一版已全部完成。

## 7. 背景補驗：舊 b6 格式升級與壓縮 EXE 載入

總監要求改名對話後繼續可在背景做的工作。本次只補驗證，沒有改 production code、重打包或重跑既有 683 項回歸；包內 source 仍為 c8e027f／FP2c3，不能把後續文件 head 當新 App 來源。監工對原 head 的 [第一輪程式複審](https://github.com/HaruLerrz/belka-avatar-cam/pull/6#issuecomment-7612035617) 為 `SCOPED_CODE_REVIEW_PASS_WITH_UAT_GATES`，未代替其親跑測試或真機驗收。

### 舊格式與跨版本受控 fixture

實讀固定 e535 與 c8 的 `Setup.cs`：歷史 installed receipt 僅 `schemaVersion`、`kind`、`manifestSha256`、`package` 四欄；新版本多一個選用 `diskOptimization`。`PackageManifest`、canonical `ManifestIdentity`、`ValidateManifest` 與 `Existing` 的文字相同；外層封裝收據的 `installerUiRevision` 不屬於 installed receipt。

專用 harness 限定先前建立的唯一 owned Temp app、其完整 332 檔清單與原合成資料 ID；新舊 SFX、sidecar、計畫檔、runner 及五份 source 均綁定精確 SHA。正常環境唯讀 preflight 通過，再以目前受控引擎建立真 b6 payload，使用相同 serializer 投影 e535 的精確四欄收據，讓 `diskOptimization` **真正缺席**，再升級至新候選。沒有執行舊 SFX／GUI，沒有使用真人資料，不能稱為真正舊版使用者安裝的完整升級驗收。

實跑 `PASS_SCOPED_CROSS_VERSION_FIXTURE`：舊 337 檔至新 332 檔的完整清單／SHA 通過；五個已知 sourcemap 正確退役，合計 3,304,665 bytes。原 81-byte 合成文字的 SHA、內容與 file ID 在四個 snapshot 都相同；最後回到新 2c3 候選，95 檔壓縮、零失敗，payload 配置量仍為 248,650,360 bytes。一般程式檔經交易重建，其 file ID 不作跨版本不變的宣稱。

owned process tree 已退出，成功 snapshot 的固定 root 守衛只准 `app` 與原 guard，沒有交易殘留。兩份交易 payload 加 16MiB reserve 的邏輯估算為 897,320,114 bytes；這是階段預算，不能稱為 OS 內部壓縮暫存、metadata 或磁碟配置的硬性上限。永久新增 runtime 副本為零。Sandbox Temp 映射拒絕、早期計畫檔信任守衛修訂及 preflight 紀錄均保留；沒有放寬一般 proof 的 fresh-root 限制。

### 壓縮 EXE 無視窗載入

以 `ELECTRON_RUN_AS_NODE=1` 執行內建 stdin gate／版本查詢，升級前與升級後均通過；最終觀測 Node 24.23.0／Electron 45.6.1、exit 0、owned tree 退出。每次 probe 內 EXE bytes／file ID／配置量及合成資料均不變，沒有載入產品 entry point、renderer、相機或 Webex。

首次測試 helper 的 LF 門控遭 Windows text stdin 轉成 CRLF 而 exit 72；改以明確 ASCII `G` 門控後通過，原始失敗 source／log／receipt 保留。這是 helper 協定問題，不是 App 失敗。SHA 預讀已暖化檔案快取，**不以測時宣稱冷啟動、GUI 可互動或完整輸出準備的效能**。

### 後續交付快照與保留缺口

本機四份 metadata 已補以上限定結果；14 檔新總量為 901,425,297 bytes，十份包／收據／sidecar 的 bytes、SHA 與 file ID 未變，舊 metadata 與第 6 節快照保留。新 `check-release.py` PASS／`stalePackageBytes=0`／`issues=[]`。 [補驗證據](evidence/bac02-background-followup-20261211.json) 提供精確收據／source pins；cross-version raw receipt SHA `ca0a604500402094ed276bc7963dc193ac79a818962c448b86b82355b4a7f060`，最終 loader SHA `a92f6c9a02e33b570c91f8f3ca518f5e75b2b630c72c0fb3449a519244772e72`。

前景操作、真人資料、完整自然度、虛擬鏡頭／Webex、壓縮前後產品效能及 Mac 真機門檻仍保留。後續 [28a／94b 歷史 Release 安全恢復工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7612045926) 為獨立分支／PR，不混入本工程與 UAT，也沒有因本次版本升級測試而恢復或發布歷史包。
