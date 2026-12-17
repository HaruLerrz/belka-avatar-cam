# BAC-SB01｜上課期間的 Windows 背景補驗（2026-12-17）

**新增限定模擬補驗已通過，整體 Windows 產品驗收仍未完成。** 依 [PR #9 工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/9#issuecomment-7726322535) 的 `2026-12-17T02:16:51Z` 修訂，不干擾總監正在進行的 Webex 課程。[遮罩證據 JSON](evidence/windows-uat-safe-background-20261217.json) 區分新查核、沿用與阻擋項。

## 1. 固定候選與新靜態查核

main `75b7410892d2be80646b589a6de62d2a97c62a7d`，本輪起點 PR head `ca275b2ba52bd57bee57cbbc22bc94a320ee7ca2`，功能 A `bfe845ba00b38eb6b551d634c270c8cc105a06c9`，實包來源 [B e6b326586c4f5ca6291c6e4c6e227dbbbd24c143](https://github.com/HaruLerrz/belka-avatar-cam/commit/e6b326586c4f5ca6291c6e4c6e227dbbbd24c143)。FP `2c3a777098d57eff121c6403e98736ee1a47dfdc44c223103089b98fc0d4dff6`。本輪完整讀取 Setup 雜湊一次：197,988,546 bytes，SHA-256 `ee23298cbeb4bf23c77d6219773271cf1b6cfee469e8d3acf3f8fc5e7a734500`，未改包。

主機唯讀 metadata：Windows NT 10.0.26300.0、X64、i7-10875H、16 logical CPU、非管理員 token。GPU 未驗證；沒有檢查 Webex 視窗、程序、版本或裝置。Sandbox/Get-VM 命令存在仍不足以證明可操作的獨立 Windows 環境，未啟動或設定 VM。

實讀 B 的 `preferences.ts:14`、`renderer.ts:800` 與 `main.ts:708`，預設啟動會註冊全域快捷鍵；`renderer.ts:774` 會要求 native setup status，並可能走 broker 唯讀 probe。`BELKA_SMOKE` 與獨立 userData 沒有隔離這些主機行為。broker probe 的已讀分支沒有安裝／Start／Stop／開實體相機呼叫，但本輪沒有執行它。`native/windows/bootstrap-installer/Setup.cs:795` 預設勾選安裝後開 App，Finish 分支可啟動 App，普通 GUI 也可能取得焦點。因此本輪不啟動正式 App 或 Setup GUI，保留上課限制。

## 2. 新增的限定模擬結果

使用 B 已建置的 renderer JS（684,318 bytes；SHA `201752083aec7d96c293bdb8f570ce0b22edd715a96a9c9572070d86aa55084e`），綁定原 payload 小收據 SHA `766a96ec1ab5ad3529ed454594e3b2619bda9dc35c6ad4fc4025a7e579dc5cff`。JS/CSS/HTML 原檔未變；提供給測試頁的 HTML 額外插入 fixture bootstrap，主程序與 preload 都是獨立測試版本。使用算法合成 PNG 與 production 的純匯入／指令／storage 工廠，沒有真人照片或實際 AI 產圖。

首輪在五項通過後，因舊 fixture 等待已退役的合併提示文字而失敗，31.859秒後安全退出；已保留舊 case、manifest、輸出及雜湊。對照現行 renderer 的分開人物／房間按鈕，只修改兩處 wait，並增加角色語意、透明／不透明規則、批准來源與提示 SHA 的精確斷言。沒有產品修補或放寬門檻。

第二輪 **25/25 PASS**：14項流程／邊界，加11項來源未變；11.922秒，exit0，Windows owned job 程序樹確認退出。包括先批准完整場景、第一階段拒收兩圖、分開角色指令、錯誤保留已批准場景、實際頁面 reload 續作、三張原 PNG bytes／共同完整畫布保留、三個非空縮圖、取消及最終製作門檻。停止於 final apply 之前，沒有執行照片分析、模型準備或實際輸出；本次也沒有完成備份還原 GUI。

離屏視窗為 show=false／focusable=false／offscreen=true，硬體加速關閉，沒有桌面滑鼠鍵盤輸入。新官方 Electron 45.6.1 runtime 的73檔與fixture23檔逐一綁定；獨立 profile、BelowNormal、自有程序樹、90秒 child／110秒 parent deadline、至少3GiB可用 RAM 的啟動檢查。未設硬性程序 RAM cap，也未量測整機 CPU/GPU 使用率，不宣稱零負載。兩次 profile 與輸出均留存。

本輪記錄 media／WebGL context／model-WASM／motion／document commit 均0，browser error為0。首輪另有2次、第二輪4次本機過濾軟體注入的外部 URL 請求被取消；公開僅保留計數，不公開 query 或 token。這些紀錄不能證明所有依賴行為或實際裝置安全。

實際啟動命令為 `python -B launch_safe_renderer_gui.py --manifest <owned manifest> --manifest-sha256 42f2f4b94bc63f2dc063236978085aad9d20ac1aa53a69f88395d34d6cc8b8b5`；只執行單一 dist wizard，沒有執行原本可下載 runtime 的 run.mjs。

第二輪 raw evidence SHA `6198abc8541b4671ec89580a1a3a6c6f16419bee4347570c4bf715998e09b7f1`；manifest SHA `42f2f4b94bc63f2dc063236978085aad9d20ac1aa53a69f88395d34d6cc8b8b5`；case SHA `aecf9b352ce9f5cdf4122507160d62602a4b51d4200a6014ccb8952773df0dff`。完整原始收據及有本機資訊的 log 保留受控本機，公開 JSON 採欄位白名單。

## 3. 驗收矩陣與剩餘條件

| 範圍 | 狀態 | 證據等級／限制 |
|---|---|---|
| Setup SHA、環境 metadata、啟動副作用 | 新查核完成 | software／static |
| 當前 renderer 三圖流程 | PASS_SCOPED，25/25 | simulated；獨立 bridge，未啟動產品 main |
| 683/683、tsc/build、501來源、限定隱私 | REUSED | 沿用原報告，不聲稱重跑或全面無個資 |
| 333檔安裝／同包最佳化重裝、81-byte合成data、95檔壓縮、Node-only | REUSED | realOS檔案／程序證據；不是真資料舊版升級或App GUI |
| Setup/App GUI、空白／已備人物冷暖啟動、最小化 | BLOCKED_BY_ACTIVE_WEBEX | 待無會議干擾的真GUI環境 |
| 全域鍵、原生鏡頭、realOS consumer | BLOCKED_BY_ACTIVE_WEBEX | 未註冊／啟停／枚舉裝置或操作快捷鍵 |
| Webex | BLOCKED_BY_ACTIVE_WEBEX | 沒有操作課程、預覽或測試會議 |
| 真人連續自然度 | NOT_RUN | 合成圖不作自然度驗收 |
| Mac原生編譯／簽章／公證／真機 | OUT_OF_SCOPE | 原有缺口保留 |

既有成果詳見[整合報告](verification-main-integration-20261215.md)。本輪未改 A/B/runtime 產品內容或 Setup，沒有重包／重編／重跑683，也未更改正常 userData、照片、相機、系統設定或既有 Release。Support維持取消。PR維持Draft，未合併或公開新binary。

其餘必要驗收受目前同機上課限制阻擋。接續條件為總監明確解除受影響操作的暫緩，或已驗證可操作且獨立的 Windows 環境；不能把本輪模擬當成整體 Windows UAT 通過。收到解除條件後沿用本輪與既有證據，只補剩餘測項。
