# BAC-02｜main 基準功能整合與新本機候選（2026-12-15）

**本輪程式整合、乾淨來源、新 Windows 候選及隔離本機交付完成限定背景查核。新實包隱私 reader 為 PASS_WITH_LIMITS，交付 checker 為 PASS；前景、裝置與完整產品驗收仍未完成，也未發布新二進位。** 對應 [PR #6 正式工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/6#issuecomment-7690475946)。公開證據見 [main-integration-20261215.json](evidence/main-integration-20261215.json)，本報告位於 `docs/verification-main-integration-20261215.md`。

## 1. 整合內容與固定身分

以 main `75b7410892d2be80646b589a6de62d2a97c62a7d` 為基準，差異移植 PR #5／#6 的產品功能，整合工作分支為 `codex/main-functional-integration-20261214`。最終公開功能提交 A `bfe845ba00b38eb6b551d634c270c8cc105a06c9` 對 main 為48檔、2,150行新增、161行刪除；README 保持 main 的下載導覽，兩階段圖片 AI 準備與日常 GUI 保留。

原實際受測 A0 為48檔、2,157行新增、161行刪除，僅記其身分 SHA-256：`ba46abeba5ff6698c1c6c8f13eb661e94a094b2f98037c646cb1678a4921fab4`；包內 B 的整理對照仍綁定這個受測身分。推送前 prefix 守衛發現新增 notice provenance 仍帶歷史短 tag 導路，A 僅將這一份非 runtime provenance 改為 B 已驗的 content-bound 內容；1090-byte notice 本文與136份 production 內容未變，沿用 A0 測試，不宣稱已在 A 重跑全部測試。此修補只修訂尚未推送的本機提交，沒有遠端歷史改寫；B、新包及既有 proof 均未變。

啟動先顯示主畫面，再背景恢復人物與查核元件；完整性與預覽門檻通過前不開輸出，較舊非同步工作不得覆蓋新操作。Windows 安裝器的 XPRESS8K 預設勾選且可取消，只處理本次新程式 stage，保留取消、回滾與 data 邊界。低 FPS 眨眼保留因果峰格。Mac 原生／OBS backend 明確區分，未知設定失敗即停；原生 staging 接齊資產與驗證門檻，原生失敗不暗轉 OBS。

封裝以四個明確參數綁定乾淨零父來源、完整 policy 與受控參照輸入；一般開發 snapshot 保留並明示未通過發布來源驗證。三個建置子程序加上 hidden 旗標。互動沿用 [DESIGN.md](../DESIGN.md) 的 Raycast 層級／版面、Fluent checkbox／progress 與 open-design 狀態／焦點原則；本輪沒有另換品牌或框架，也不代表完整無障礙驗收。

| 身分 | 固定值 |
|---|---|
| 乾淨來源 B／零父提交 | `e6b326586c4f5ca6291c6e4c6e227dbbbd24c143` |
| 完整來源清單 | 501檔；policy 精確綁定其中499檔，另驗 package.json 與 policy 本身 |
| SOURCE-POLICY SHA-256 | `dd4d5d933be7a9e275f79016226322454f42119b0d0deb67523cb942e5eb14bc` |
| SOURCE ZIP | 3,526,199 bytes；`50718373139d1f5e60f798cd0e503391ccaddbb9d30cf0b2ff009f6f2656582a` |
| production fingerprint | `2c3a777098d57eff121c6403e98736ee1a47dfdc44c223103089b98fc0d4dff6`；136檔與受測 A0 正規化內容全等，最終 A 未改這些內容 |

B 的 package.json 未加改變 FP 的版本 marker。8份歷史紀錄及2個一次性工具僅從新來源封存省略；2份來源指引／notice provenance 最小重述，3份 raw CRLF pin 採特定 `-text !eol` 並由 policy 全 SHA 綁定，另有來源專用 contract 調整。原 repo 的歷史文件保留。5份授權／notice 的 bytes 與 mode、1090-byte Undici MIT notice 均獨立核對保留；不公開原始受影響路徑與歷史定位組合。

## 2. 測試與原始證據的界線

下列整合測試實際執行於 A0，另註 B 的項目除外；紀錄使用 Windows、Node `24.24.0`、Python `3.10.11`。最終 A 僅上述非 runtime 修補，沒有重新執行整套。各組重疊，不相加為更多獨立案例；本輪沒有前景或裝置驗收。

| 範圍 | 實際結果 |
|---|---|
| TypeScript `tsc --noEmit`；`node tools/build.mjs` | A0 的 tsc／build 均 exit0；B 另 build exit0，未另跑 B tsc |
| 完整核心回歸，原建置迴圈加 `--test-concurrency=1` | 683/683，零失敗／取消／跳過，221.234秒 |
| startup／persistence；startup guards | 57/57；14/14 |
| Windows dist policy／生命週期／tiny installer／proof arguments | 2＋5＋44＋7＝58/58 |
| blink／Mac backend；Mac staging | 61/61；10/10 |
| Windows／Mac canonical packager fixtures | 8/8；12/12 |
| runtime installer | A0 18/18；最終 B raw-pin contract 另18/18 |
| publication source suite＋固定快取 golden | 原 Ran19、skip1＝18通過；唯一 golden 後補1/1，共覆蓋19項 |

首次預設平行回歸681/683：portable metadata 明確捕捉 ETIMEDOUT；component 案例未保留內層原因，只能以共享 helper 與時間特徵推論壓力相關。原程式、5000ms限制與失敗關閉均未放寬。兩組序列補驗27/27，其後完整序列683/683通過；首次失敗紀錄保留。

publication 原19項只有實際終端輸出，未保存 raw log，不能聲稱已獨立讀到該 log。golden 有獨立日誌及收據，不能把19＋補跑計成20個案例。其餘已存日誌的 SHA 與收據綁定沿用已核記錄。最終 B runtime18 日誌 SHA 為 `8a92ba4b85a5d38ffdd964e1218291d8d0573d43020132bc4fb87715b0b06346`。

來源獨立收據 SHA：完整501檔／policy／Git／磁碟／canonical ZIP／136 production與A0比較／known22 為 `70287b50e6598ad8ca9430e2c40dadde44ae867599da138b6d61cfa6c5f75f43`；其中 integrationIdentitySha256 仍正確綁定 A0。另對 A0／當時main／PR來源身分 full40／12／7字元檢查皆0命中，補收據為 `e653e929e2a0bf8674f052d5259262bdfe3c1df5f4b6250b5155d9eda408a33b`。known22涵蓋 UTF-8／UTF-16LE／UTF-16BE、slash／JSON／pointer 變體；結果只涵蓋指定參照，沒有證明全部歷史、PII、secret 或 opaque binary 已清除。

## 3. 新候選、交付與實包查核

| 產物 | bytes | SHA-256 |
|---|---:|---|
| 新 Windows bootstrap payload ZIP | 197,866,057 | `8e3c62efe5d4fdcdd2e6478cd52a7002578fe8e8e2aa16301e9824d800f93394` |
| 新 Windows Setup SFX | 197,988,546 | `ee23298cbeb4bf23c77d6219773271cf1b6cfee469e8d3acf3f8fc5e7a734500` |

新交付 Windows 別名為 `belka-avatar-cam-0.1.0-dev.6-integration-clean-20261215-r1-2c3a777098d5-e6b326586c4f-win32-x64-Setup.exe`，使用同 bytes 的 regular-file hardlink，已核同 inode，不重編也不冒用舊 C8。新 projection 保留原 builder receipt SHA；原 builder receipt 與 payload 收據不覆寫。來源 commit、FP、source ZIP、payload 與 Setup 各自綁定；FP相同不代表安裝包相同。

隔離交付已組裝14個平放檔案、四列 artifact：新Windows＋既有兩份已發布 clean-source Mac 候選＋必要 Light，另有兩份入口、SHA清單與小收據。四大件899,301,648 bytes，全部完整SHA核對；目錄含metadata為899,576,451 bytes，低於1.2GB。payload三件原樣保留於獨立 cache。`python -B tools/check-release.py --json` 實際 PASS，checkedArtifacts=4、issues=[]、stalePackageBytes=0。Mac 各自保留舊身分，沒有本輪新Mac建置／驗收；不引用原HOLD Mac。primary `release/`、其原清單與歷史快照保留。hardlink／移動不稱為釋放空間。

獨立實包 reader 的 `new-windows-candidate-independent-byte-public-20261215-v1.json` 結果為 PASS_WITH_LIMITS：Setup／payload實體、333份外包檔案與501份內嵌來源的CRC／SHA／policy／metadata綁定通過，known22全0。15項一般啟發式命中已逐項分類為未展開簽章範本或合成fixture／保留網域測試身分，unresolved=0；opaque語意仍UNKNOWN。177份notice中172份raw同，1份為新來源revision；另外4份為**舊C8 CRLF→新LF**，涉及3組unique內容，逐路徑、大小與新舊SHA精確附註在公開收據，不能統稱所有notice raw一致。不沿用舊C8的隱私通過判定。首次reader在完整外包實讀後將source目錄誤計入regular files而停止，後以501 regular files＋52 directories的窄補件完成；原失敗及兩次讀取身分保留，未為補件重掃所有大型opaque內容。

## 4. 新 Setup 的背景限定結果

讀回本輪 `new-integration-setup-hidden-proof-20261215-v3.json`：固定上述新 SFX SHA，背景隔離安裝與同包 XPRESS8K 最佳化升級 exit0；333份 payload 檔案全SHA核對，95份嘗試、0失敗。合成 data 僅81-byte英文 fixture，其內容及 file ID 保留；沒有真人照片或真用戶設定，也沒有執行舊版 SFX。

| 觀測 | 結果與範圍 |
|---|---|
| `GetCompressedFileSizeW` 逐 payload 檔案加總 | 438,526,261 → 248,032,345 bytes，差190,493,916 bytes |
| payload 邏輯大小 | 前後均438,526,261 bytes；333檔，包括2份包內輕量模型 |
| 主 EXE 邏輯大小 | 250,806,784 bytes（約239.188MiB），未縮小內容 |
| 已安裝身分／來源收據 | 與本次 payload 精確相符 |
| installed EXE 的 Node-only | exit0；Node `24.23.0`／Electron `45.6.1`；僅 builtin fs／crypto，沒有載入產品 main 或 GUI |

舊欄位 `allocatedBytesBefore/After` 在此 proof 的實際 API 是 GetCompressedFileSizeW，**不是 FILE_STANDARD_INFO.AllocationSize**。數值未涵蓋 portable data、獨立安裝元件、後續AI模型、目錄／檔案系統開銷或C槽淨空間，也不代表 GUI 冷暖啟動效能。NTFS 只由既有成功程式門檻推論；Windows詳細版本未由本proof記錄，不補造裝置清單。v1失敗及v2／v3補正證據保留，v3僅補充既有執行的量測解讀，沒有重複安裝或Node探測。

## 5. 尚未驗收與權限

Windows 前景安裝／真人資料舊版升級、最小化、全域快捷鍵、產品 GUI、Webex與真人連續片段自然度仍未驗。Mac arm64／Intel 自有鏡頭仍缺可交付編譯、簽章、公證、extension啟用與真機驗證；現有公開Mac候選依賴 OBS。這是功能與裝置缺口，不能只稱缺測試。

本輪授權為本機可逆施工、背景隔離證據、正常來源分支推送、Draft PR及文字回報。雲端實查只有1個 workflow，ID `445172602`，registration 為 active，但觸發僅 manual dispatch、job `if: false`；active不等於會自動執行CI，未啟動遠端CI。原main下載導覽、primary交付與60件既有雲端附件未變；舊PR5／6保持開啟。Support已取消。不合併、不部署、不公開新二進位、不改寫歷史或刪除附件，不開前景、相機、Webex或付費CI。

本輪授權範圍的本機施工與限定背景交付已完成。功能來源、這份報告與公開JSON由上述工作分支提供審查；Draft PR及PR6正式回報由對應GitHub留言連結實際提交與證據，不把尚未發出的雲端請求寫成已完成。

## 6. 實際封裝來源 B 的遠端可驗證交付（2026-12-15）

依 [PR #9 正式工單與總監明確授權](https://github.com/HaruLerrz/belka-avatar-cam/pull/9#issuecomment-7722712006)，既有 exact B 已以一般非強制推送公開至獨立來源分支。來源未改動、未重包；這次補齊的是可供監工直接取得並比對的遠端來源。公開證據見 [source-publication-20261215.json](evidence/source-publication-20261215.json)。

| 入口 | 固定來源／狀態 |
|---|---|
| [永久 commit](https://github.com/HaruLerrz/belka-avatar-cam/commit/e6b326586c4f5ca6291c6e4c6e227dbbbd24c143) | `e6b326586c4f5ca6291c6e4c6e227dbbbd24c143`，零父提交 |
| [永久來源 tree](https://github.com/HaruLerrz/belka-avatar-cam/tree/e6b326586c4f5ca6291c6e4c6e227dbbbd24c143) | 501個 regular file paths、52個目錄；不含symlink／gitlink |
| [來源分支](https://github.com/HaruLerrz/belka-avatar-cam/tree/sources/integration-clean-20261215-r1) | `sources/integration-clean-20261215-r1` 指向同一 B；核對身分以永久 commit 為準 |
| [固定 SOURCE-POLICY.json](https://github.com/HaruLerrz/belka-avatar-cam/blob/e6b326586c4f5ca6291c6e4c6e227dbbbd24c143/SOURCE-POLICY.json) | SHA-256 `dd4d5d933be7a9e275f79016226322454f42119b0d0deb67523cb942e5eb14bc` |

推送前另查提交的 author／committer／message：兩個聯絡身分均屬GitHub noreply，原值只留受控私有證據，沒有公開私人原值。B 的完整可達物件集合為553個：1 commit、53 trees、499個unique blobs，對應501個regular file paths；沒有其他可達歷史。這個數量與API遞迴tree的553個entries（501 files＋52 directories）屬不同計數。

推送後，從全新隔離 bare repo 實際匿名 HTTPS fetch，並由GitHub connector讀回 ref、commit、完整遞迴tree及policy。逐一核對501檔的Git blob OID、mode、size、raw SHA與內容：遠端API清單、fresh fetch、既有本機Git與磁碟全等；499筆policy檔案列、package canonical binding及policy固定raw SHA均通過。fresh repo 沒有alternates、shared、shallow或promisor來源，核對的是該 exact B 的完整可達集合。

| 保持不變的身分 | 結果 |
|---|---|
| canonical SOURCE ZIP | 3,526,199 bytes；SHA-256 `50718373139d1f5e60f798cd0e503391ccaddbb9d30cf0b2ff009f6f2656582a`；local／fresh-fetch git archive與原安裝包內SOURCE ZIP一致 |
| Windows Setup | 197,988,546 bytes；SHA-256 `ee23298cbeb4bf23c77d6219773271cf1b6cfee469e8d3acf3f8fc5e7a734500`，沒有重新編譯、改名或重包 |
| production fingerprint | `2c3a777098d57eff121c6403e98736ee1a47dfdc44c223103089b98fc0d4dff6`，136份產品來源與既有受測身分綁定不變 |

遠端讀回收據中的API檔案摘要，表示工具回傳內容的**儲存表示**，不冒稱原始HTTP response body；policy及Git blob的raw bytes／OID／SHA則另有實際內容比對。完整683項回歸、已知22組來源／實包查核、授權與背景安裝／壓縮／Node-only驗證均沿用既有 exact B 綁定成果，沒有重新執行或藉此增加通過項數。

B 自身唯一workflow與遠端現行workflow內容相同，觸發僅 `workflow_dispatch`、唯一job明確 `if: false`；registration的 `active` 狀態沒有啟用push觸發或該job。推送前 B head Actions run 基線為0。推送後於 `2026-12-15T05:41:20.828414Z`，以官方匿名API對該 exact B 再讀回 workflowRuns=0；沒有發出workflow dispatch。這是該時點的實際讀回，與推送前基線分開記錄。

`SOURCE-CURATION.json` 的 `publicationPermission: false` 是建立當時的歷史狀態；本輪後續正式工單已授權公開既有 exact B，故保留原 bytes，沒有為改旗標而替換來源。這次是來源ref交付，沒有merge、部署、新binary／Release發布、刪除附件、遠端歷史改寫、Support送件、遠端CI或前景／真機測試；既有產品驗收與歷史Git風險界線仍適用。

## 7. 上課期間的背景補驗（2026-12-17）

依 PR #9 最新上課限制，[新增背景補驗報告](verification-windows-uat-safe-background-20261217.md) 與[遮罩 JSON](evidence/windows-uat-safe-background-20261217.json) 記錄本輪候選雜湊、靜態副作用與當前 renderer 的25/25限定模擬結果。產品、來源 B 與 Setup 未變，既有683/683及實裝證據沿用；真App／Setup GUI、冷暖啟動、全域鍵、原生鏡頭與Webex維持 BLOCKED_BY_ACTIVE_WEBEX，整體Windows UAT尚未完成。
