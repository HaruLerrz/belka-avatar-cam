# Belka Avatar Cam 來源快照

本來源快照對應明確標示 SANITIZED_REBUILD 的本機候選。以照片準備會議人物的兩階段圖片 AI 與日常圖形介面流程維持原有功能；一般使用者不需要執行命令或手改 JSON。

Windows 與 Mac 的安裝、資料保留及實測限制，請依候選包內 START-HERE 與實際交付收據；Mac 沿用 OBS Camera Extension 的歷史流程，尚無專案簽章、公證或真機驗收。本來源存在不表示候選已發布、安裝或 Webex 已通過。

## 開發者重建

保留完整應用程式／原生鏡頭／worker 來源、版本固定的 package-lock、建置與封裝程式、runtime catalogs、第三方 notices 和對應來源索引。SOURCE-CONTENTS.md 說明來源範圍。開發者使用既有相符依賴執行 npm run check 與 npm run build；封裝只接受已釘選的 cache／必要平台元件。一般使用者沿用 GUI。

SOURCE-POLICY.json 綁定這份來源的檔案內容、mode 與不含 rebuild marker 的 package 設定；公開 sourceRevision 代表這個零 parent 的新根來源。內部歷史轉換稽核獨立保留，不放入交付包。這只能切斷包內已知精確歷史導路，不能清除外部已公開的 Git 物件、副本或對產品的一般搜尋。

專案及第三方的 LICENSE、NOTICE、上游來源與版本 pins 依各自用途保留；此說明不構成全面法律合規或所有二進位均無秘密的判定。
