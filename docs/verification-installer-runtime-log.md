# 安裝器 UI2：保留程式日誌並辨識真正未知檔案

2026-12-06。本輪只改安裝器與其封裝身分；沿用已驗證的 e116df381a2b／7ef5d3b App payload，不重建 App 或模型。安裝視窗標示「安裝介面 2」，收據另外記錄 installerUiRevision、installerSources；App 身分僅取自原 payload 收據。

目前既有安裝的原收據檔名均完整，唯一額外項目為根目錄的 Chromium debug.log。這能重現目前安裝器的 unknown_file 阻擋，無法證明過去兩次提示均出於相同原因。

修正只在具有效收據的既有安裝辨識有界、正常 UTF-8 Chromium 格式的根目錄 debug.log。正常日誌保留於小型舊備份，僅清理原收據擁有的程式檔；不枚舉、雜湊或刪除私人 data。任意文字、過大檔案、其他未知檔案及新 payload stage 的額外內容仍拒絕。錯誤會列出相對檔名並說明保留與安全重試方式。

驗證：C# 微型實際交易 33/33 通過，涵蓋日誌保留、未知檔仍拒、新 stage 嚴格性、私人資料不動與啟用失敗 rollback。首次測試因 fixture 留下刻意保留的日誌而有 2 個清理斷言失敗，已保留該結果；修正 fixture 精確清除自己的小檔後通過，沒有放寬產品規則。另 10/10 安裝器身分與語法檢查通過，TypeScript noEmit 通過。

證據：artifacts/local/bootstrap-installer-proof/20261206T051035Z/evidence.json 與 identity-metadata-checks.json。本輪沒有對使用者安裝目錄執行安裝、搬移日誌或修改 data；完整新 SFX 的核對結果另由交付收據記錄。未開啟攝影機、麥克風或會議軟體，無模型下載或付費 CI。
