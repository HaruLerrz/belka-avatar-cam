# 28a 歷史階段：安全重建來源

本來源由固定歷史提交 `0de3f21352c8affc8df88e8af580430f88f80cd1` 衍生，標為 **SANITIZED_REBUILD**，不是找回原始安裝包。原 tag／原包 SHA 維持歷史身分；本重建使用新的 source commit、fingerprint、rebuild 檔名與獨立 Release 計畫。

保留該時期 App、SetupUI2、sourcemaps、依賴與平台流程。變更只限必要隱私／授權／可重現封裝：固定 MIT／Undici notice、兩份已固定上游來源中精確九個非build媒體排除／對應來源索引、乾淨已提交Git source archive與明確重建身分。沒有移植後續 b6／BAC-02 的先顯示視窗、XPRESS8K瘦身、低FPS眨眼或Mac native接線功能。

App version仍為 `0.1.0-dev.6`，用於保留既有協定；root package的rebuild provenance與包內 `resources/REBUILD-PROVENANCE.json`／build-info記錄新身分，不能由version字串認定是原包。Mac對應路徑在App的Contents/Resources。

Windows及兩Mac候選需依平台另核對。Mac保留歷史OBS Camera Extension路線，未簽章／公證；這份來源或新候選存在不代表Mac啟動、Gatekeeper、鏡頭、Webex、真人照片自然度或真用戶資料驗收通過。日常兩階段圖片AI與GUI流程保留。

包內provenance及生成收據是建置時間快照；發布結果須另有正式server digest／附件驗證紀錄，不回寫上傳前快照。當前任務依 [正式恢復工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7612045926) 執行，真正binary上傳前仍需監工審核與總監對具體檔案／SHA最終確認。
