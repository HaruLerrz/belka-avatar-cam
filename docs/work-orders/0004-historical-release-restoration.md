# 工單 0004：歷史 Release 安全恢復

正式來源為 [PR #5 留言 7612045926](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7612045926)，修訂時間 2026-12-11T06:21:54Z。總監已在 BAC-02 對話轉交並指示施工。

範圍：28a／94b三平台原包有限盤點、缺失項目安全重建、必要去識別化／授權修補、完整候選靜態QA、歷史頁面草稿與正式Draft PR。與PR #6工程/UAT分開；不合併main、不挪歷史tag、不刪Release、不覆寫75eb/b6、無付費CI、私人素材或任意私人目錄讀取。

發布保護原文：

> 真正的新 binary 上傳／公開之前，必須先把候選、SHA、隱私／授權報告交監工核對，並取得總監對具體版本與檔案的最終發布確認。

執行紀錄與精確before資料見 [歷史恢復報告](../release-history-restoration.md)；不改寫既有recovery inventory的舊時間點結論。
