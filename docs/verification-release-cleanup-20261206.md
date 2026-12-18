# Release 整理與 UI2 交付核對

2026-12-06。原入口仍指向已移走的 64237 Windows 包，且先前 retained 快取中的舊主包與中間 ZIP 仍占空間；本輪已實際整理。

- 逐檔核對絕對路徑、無 reparse 祖先、檔案大小與 SHA 後，刪除 7 份過期或重複二進位，共 1,388,746,234 bytes。新 UI2 安裝器為 198,462,936 bytes，封裝檔淨減少 1,190,283,298 bytes（約 1.19 GB）。這是封裝檔邏輯大小差值，不冒充整個磁碟的空閒量量測。
- 舊收據與校驗碼 11 份另存，原三個入口另有快照；metadataDeleted 為 0。runtime、模型、照片與使用者安裝資料都不在清理範圍。
- release 現為 13 檔／906,031,365 bytes，僅四份主要檔案：Windows e116 安裝介面2、Apple／Intel 的較早64237候選、必要Windows Light。兩份 Mac 仍未簽章、公證與真機驗收，各平台身分分開標示。
- delivery.json、開始使用.txt、先選平台.txt已更新；Windows來源仍為e116／7ef5d3b的未變更App payload，安裝器UI2來源為f855271。新SFX的input/output各336檔與payload SHA核對通過，未執行安裝或App。

清理前第一版 PowerShell 路徑檢查遇到參數相容性錯誤，由代理中止；當時尚未執行刪除。改用有界祖先檢查、遇錯即停後，才依固定清單執行逐檔刪除。原始碼與所有必留交付檔均保留。

本機稽核收據在 artifacts/local/release-cleanup-20261206：plan/result、phase2清單、metadata移轉與final-summary。新唯讀工具 tools/check-release.py 核對catalog、SHA、SFX內App身分、各平台唯一交付，以及指定retained快取殘留；已在實際目錄回報PASS、stalePackageBytes=0。後續交付須依AGENTS與docs/release-retention.md跑此檢查，避免只更新二進位卻漏更新入口或收尾。

安裝器正常Chromium紀錄的保留策略、33項交易與10項身分檢查，見 verification-installer-runtime-log.md。沒有GitHub Release發布、付費CI、模型下載、攝影機或會議軟體操作。
