# 94b 歷史階段：安全重建來源

本來源由目前歷史 tag 的安全提交 `c953ea17ecc09d0a79842f4d0f421fe5e7f83be5` 衍生，標為 **SANITIZED_REBUILD**，未找回原始安裝包。此安全來源已排除早期 QA 工具的私人家目錄預設值；它與原包來源不同，不能視為原包的重新發布。原 tag／原包 SHA 維持歷史身分，本重建記錄新的 source commit、fingerprint、rebuild 檔名與獨立 Release 計畫。

保留該時期 App、SetupUI2、sourcemaps、相依版本與平台流程。變更限於必要隱私、授權及可重現封裝：乾淨已提交的 Git source archive、明確重建身分、固定 MIT／Undici notice，並在兩份已固定的上游來源中排除精確九個非 build 媒體、附對應來源索引。另取 `0de3f21352c8affc8df88e8af580430f88f80cd1` 的四份授權檔案：根 LICENSE、Light 元件清單、DirectML notice 及 provenance；Light 清單僅切換為含授權文件的既有封裝，不變更模型與 runtime 檔案內容。

沒有移植後續 b6／BAC-02 的先顯示視窗、XPRESS8K 磁碟最佳化、低 FPS 眨眼或 Mac native 接線功能。保留日常兩階段圖片 AI 與 GUI 流程。App version 仍為 `0.1.0-dev.6`；root package 的 rebuild provenance、包內 `resources/REBUILD-PROVENANCE.json` 及 build-info 識別新重建版，不能單憑 version 字串判定為原包。Mac 對應路徑位於 App 的 Contents/Resources。

Windows 與兩個 Mac 候選須分別核對。Mac 保留歷史 OBS Camera Extension 路線，未簽章／公證；來源或候選存在不代表 Mac 啟動、Gatekeeper、鏡頭、Webex、真人照片自然度或真用戶資料驗收通過。

包內 provenance 及生成收據是建置時間快照；發布結果須另有伺服器 digest／附件核對紀錄，不回寫上傳前快照。依 [正式恢復工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7612045926)，真正 binary 上傳前仍需監工審核，以及總監對具體檔案／SHA 的最終確認。本來源準備日期為 2026-12-13；候選建置及發布結果須以另存的日期化收據判讀，這份來源不授權發布。

2026-12-13 r2：歷史驗證報告中單一已退役的來源定位改為 `[REDACTED_UNSAFE_HISTORICAL_SOURCE]`。該報告其他位元組保留，不以安全來源提交冒稱原包來源；helper 以固定 baseline blob、完整行／定位 token／結果的 SHA 驗證精確轉換。r1 候選因這項定位外露而退出待發布清單，仍保留作本機稽核證據。
