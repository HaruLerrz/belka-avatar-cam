# 28a 歷史階段：安全重建來源

本來源由固定歷史提交 `0de3f21352c8affc8df88e8af580430f88f80cd1` 衍生，標為 **SANITIZED_REBUILD**，不是找回原始安裝包。原 tag／原包 SHA 維持歷史身分；本重建使用新的 source commit、fingerprint、rebuild 檔名與獨立 Release 計畫。

保留該時期 App、SetupUI2、sourcemaps、依賴與平台流程。變更只限必要隱私／授權／可重現封裝：固定 MIT／Undici notice、兩份已固定上游來源中精確九個非build媒體排除／對應來源索引、乾淨已提交Git source archive與明確重建身分。沒有移植後續 b6／BAC-02 的先顯示視窗、XPRESS8K瘦身、低FPS眨眼或Mac native接線功能。

App version仍為 `0.1.0-dev.6`，用於保留既有協定；root package的rebuild provenance與包內 `resources/REBUILD-PROVENANCE.json`／build-info記錄新身分，不能由version字串認定是原包。Mac對應路徑在App的Contents/Resources。

Windows及兩Mac候選需依平台另核對。Mac保留歷史OBS Camera Extension路線，未簽章／公證；這份來源或新候選存在不代表Mac啟動、Gatekeeper、鏡頭、Webex、真人照片自然度或真用戶資料驗收通過。日常兩階段圖片AI與GUI流程保留。

包內provenance及生成收據是建置時間快照；發布結果須另有正式server digest／附件驗證紀錄，不回寫上傳前快照。當前任務依 [正式恢復工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7612045926) 執行，真正binary上傳前仍需監工審核與總監對具體檔案／SHA最終確認。

## 2026-12-13：r3 精確隱私修補與 fixture 修正

內嵌歷史驗證文件仍保留一個不安全的原始來源定位，因此先前 r2 本機包列為不可公開並完整保留。本次只將同一個固定文件中的唯一定位 token 替換為明確的去識別化標記；該文件其餘 bytes 不變。共用 helper 以歷史 Git blob、完整行、token 與輸出文件的 SHA 綁定這項轉換，兩個歷史 family 都必須通過；其他任意文件或功能改動仍拒絕。原定位值不寫進新 helper 或測試。

新身分為 rebuild-28a-20261213-r3，仍從同一歷史安全來源衍生。補齊 Mac tiny fixture 所需的明確 marker 與保留 marker 斷言、可攜式上游排除政策測試及六項精確隱私 guard；這些 fixture 修正不改 App、原生鏡頭、runtime 或相依版本。舊 r2 的 17 通過／4 fixture 錯誤及獨立 overlay 證據保留，不回寫成原來源測試通過。新來源與安裝包仍須另外檢查，尚未發布或真機驗收。
