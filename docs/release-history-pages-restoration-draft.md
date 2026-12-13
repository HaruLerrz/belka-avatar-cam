# 歷史 Release 頁面更新草稿（2026-12-13，尚未套用）

此文件供 PR #7 複審；GitHub Release 正文、tag 與附件均未變更。只有候選通過監工及總監對具體檔案／SHA 的發布確認後，才能加入真正可用的重建下載連結。下列重建識別是計畫，不代表遠端 tag 或 Release 已存在。

## 1. 原 28a 頁面（精確 Release ID 474580723）

### 建議正文

這是 Belka Avatar Cam `0.1.0-dev.6` 的歷史開發預覽紀錄，首次發布於 **2026-12-09 10:23（台灣時間）**。原標識為 `28a4942d4d10`；保留的 tag 指向 `0de3f21352c8affc8df88e8af580430f88f80cd1`。原始安裝附件目前缺失，**本頁尚無可下載的原版或安全重建安裝包**。

### 當時功能與平台

- 以照片開始，先完成完整場景，再拆出透明人物與無人房間；兩階段圖片 AI 準備及日常操作由 GUI 引導。
- 製作人物動態、預覽、調整輸出取景，提供點頭、注視、手動說話與待機控制；手動說話未與麥克風同步。
- Windows 11 x64 使用自有虛擬鏡頭；主程式與首次製作元件分開取得。Mac Apple Silicon／Intel 是使用官方 OBS Camera Extension 的未簽章候選。
- 既有 Windows 原生鏡頭的歷史檢查，不代表此版新安裝包、使用者資料升級、照片自然度或 Webex 已完成驗收；Mac 真機、Gatekeeper、公證與 Webex 仍待驗。

功能與限制以[當時來源 README](https://github.com/HaruLerrz/belka-avatar-cam/blob/0de3f21352c8affc8df88e8af580430f88f80cd1/README.md)及其驗證文件為歷史資料。該 README 的下載連結仍指向較早的 94b 頁面；舊下載數量與私有倉庫敘述也是當時快照，不能當成本版現有下載。現況以本頁及目前 Release 附件為準。

### 安全重建進度

原三平台完整 bytes 未找回，不能恢復原 SHA。另有明確標示 `SANITIZED_REBUILD` 的三平台本機候選，來源 `0b8608574b062692712026ac70f4ac015bc6863a`、新 fingerprint `17e2a663c8a44d2bef7e8250d4ac18bc2f7523784d3dab8bc2f5ec02228e0d34`、標識 `rebuild-28a-20261213-r3`。這些候選尚未發布，不能將本機存在解讀成可下載或已通過真機驗收。

重建保留歷史 App／Setup UI2／依賴／OBS 路線，僅補必要的來源快照、重建身分、隱私與授權封裝處理；不含 b6 啟動改動或 PR #6 的磁碟最佳化、眨眼及 Mac 接線變更。限定靜態審核已完成；監工複審與總監發布確認完成後，將在此處加入獨立重建版的下載連結與新 SHA。

既有版本入口保留於 [b6 下載及限制](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7)。Mac 仍為 OBS 候選，未完成 Mac 免 OBS 功能或真機驗收。

<details>
<summary>保留此前退役公告原文</summary>

此版本已由較新的開發預覽版取代，舊下載附件已退役。

請前往 [新版下載與使用說明](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-75eb2d3e1ba6)，依自己的平台選擇安裝包。

新版仍為開發預覽；Mac 候選尚待真機驗收，完整限制請看新版頁面。此頁保留版本紀錄。

</details>

## 2. 原 94b 頁面（精確 Release ID 473385866）

### 建議正文

這是 Belka Avatar Cam `0.1.0-dev.6` 的歷史開發預覽紀錄，首次發布於 **2026-12-08 16:46（台灣時間）**，原標識為 `94b07fb411ad`。舊附件因隱私與授權處理而退役，目前 **0 個附件**；不能直接回填舊包。保留的 tag 現指向已去識別 QA 工具的歷史來源 `c953ea17ecc09d0a79842f4d0f421fe5e7f83be5`（本輪另補歷史文件來源定位清理），與舊包內來源有別，不能據此推斷原 binary 已找回或已安全。

### 當時功能與平台

此版已有兩階段圖片 AI 素材準備、完整場景人物動態、可重調的 16:9 輸出取景、手動控制與備份還原流程。Windows 11 x64 使用自有鏡頭；Mac arm64／Intel 使用一次官方 OBS host 設定，仍為未簽章候選。人物製作與播放不要求日常實體相機或麥克風；Webex 聲音沿用原本設定，說話動作不提供語音同步。

原版本文件記錄的是當時功能與限定驗證；新版安裝／升級、保留真實使用者資料、完整照片品質及 Webex 未獲本次驗收，Mac 啟動、CPU 生成、Gatekeeper、公證與 Webex 仍待真機。詳見[固定歷史來源 README](https://github.com/HaruLerrz/belka-avatar-cam/blob/c953ea17ecc09d0a79842f4d0f421fe5e7f83be5/README.md)及其驗證文件。

### 恢復條件

三平台完整原包均未找回。恢復工作採安全歷史來源的獨立 `SANITIZED_REBUILD`；保留當時功能，加入必要去識別化、MIT／第三方授權說明、乾淨來源快照與新身分，不用最新版改名替代。新來源已固定為 `883c140d353195831a94237875f338ff76aaeb1c`，新 fingerprint `38e085f4429ee98a87569ca98126513eebfe85999e24beb1ba1609384a39620c`、標識 `rebuild-94b-20261213-r2`。三平台本機候選及限定靜態審核已完成，精確檔名／bytes／SHA 見 PR #7 的候選清單；尚未發布，目前沒有安全重建下載連結。

限定實包靜態查核已完成，仍待監工隱私／授權複審及總監對具體檔案的發布確認。原 tag 不挪動，舊 binary 身分不由新包冒用。任何已知私人路徑／聯絡資料均不得因恢復歷史而重新散布。

既有版本入口保留於 [b6 下載及限制](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7)。75eb／b6 原附件持續保留。

<details>
<summary>保留此前退役公告原文</summary>

此版本已由隱私與授權修補候選取代，舊下載附件已退役。

請前往 [新版下載與使用說明](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-75eb2d3e1ba6)，依自己的平台選擇安裝包。

新版仍為開發預覽；Mac 候選尚待真機驗收，完整限制請看新版頁面。此頁保留版本紀錄。

</details>

## 3. 獨立重建 Release 與附件方案

28a 計畫使用獨立 tag `v0.1.0-dev.6-rebuild-28a-20261213-r3-17e2a663c8a4`，固定來源 `0b8608574b062692712026ac70f4ac015bc6863a`；該遠端 tag／Release 目前不存在。94b 計畫使用獨立 tag `v0.1.0-dev.6-rebuild-94b-20261213-r2-38e085f4429e`，固定來源 `883c140d353195831a94237875f338ff76aaeb1c`；該遠端 tag／Release 目前不存在。兩者均規劃標為 prerelease。

每個重建版列出三平台主包、每包實際 receipt／SHA-256、重建說明與限定隱私／授權報告；Windows 中間 payload ZIP 不重複上傳。已含於主包的固定 `SOURCE-CODE.zip` 與重建 provenance 保持原 bytes。需要 Light 元件時連結既有已公開授權修補版，說明其真正來源／SHA，不冒稱恢復缺失的舊 Light bytes。

一般使用者只需選自己平台的主包，依 GUI 完成使用。SHA-256 全文同時放在頁面與校驗附件；進階命令列核對放於可展開說明，不把 CLI 變成日常流程先決條件。

批准並完成上傳後，須獨立讀回 server asset digest／大小／名稱及匿名下載核對，再以精確 Release ID 將實際可用的下載連結加入上面兩頁。原 build-time receipt 的 `NOT_PUBLISHED` 不回寫，另增不可變發布收據。此文件本身不授權上傳、發布或頁面寫入。

補充：另在既有C8 Windows及b6兩Mac的內嵌歷史文件確認同一來源參照，詳恢復報告第6.4節；原入口及附件未改。本草稿不將既有版本標為通過本輪新增精確查核，也不把這一文件發現推論為所有二進位均不安全。

## 4. 本機候選精確清單（未發布）

來源、三平台實包、限定審核與完整 SHA 見 [恢復審查證據](evidence/release-restoration-review-20261213.json)。這些檔名尚無公開下載網址；只有實際上傳並獨立讀回後，才可在兩歷史頁面加入可用下載連結。
