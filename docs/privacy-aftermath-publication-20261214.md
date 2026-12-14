# 1. 本輪實際交付

總監已明確批准 A＋B0＋C，依監工技術複審 7685846536 與固定 v2 方案執行。**A、B0 已完成；C 已實際走到官方登入頁，尚未送件。整體歷史隱私善後仍未結案。**

| 清理家族 | 公開 prerelease | Release ID | 固定來源 |
| --- | --- | ---: | --- |
| b6 r2 | [下載入口](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01) | 481063214 | f54437f566aef8eda675cba6cb49705367627573 |
| 75eb r1 | [下載入口](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5) | 481063344 | 89375a25a2b9f35ddda6477058df3ac6cfcb354d |

兩個新來源皆普通推送至全新分支，GitHub 讀回 parent 0、policy 與檔案數相符；新 tag 精確指向它們。16 個附件全部以固定檔名、大小與 SHA 上傳，沒有重包。上傳同一串流核完整 SHA256、上傳前後 stat，伺服器 digest／owned 201 asset ID／fresh GET 歸屬核對通過。

匿名驗證完成：10 個小附件全文 SHA256 通過，6 個主包 HEAD 大小與 4 KiB Range 對本機 bytes 相符。此範圍依既定 v2，不宣稱匿名重新下載六個大包全文。既有六實包驗證、來源與授權證據沿用；沒有重跑大型產品／真機測試。

[逐檔公開回執](evidence/privacy-aftermath-publication-20261214/cleanup-ab0-public-receipt-20261214.json)、[匿名下載紀錄](evidence/privacy-aftermath-publication-20261214/cleanup-ab0-anonymous-download-verification.json)及[另一條 GitHub connector 的新鮮讀回](evidence/privacy-aftermath-publication-20261214/cleanup-ab0-fresh-connector-postflight-20261214.json)可逐項核對。

# 2. 舊入口與保留

A 全部公開與匿名驗證成功後，B0 才對 Release 477626135、474699740 fresh GET 並追加 exact 文案，讀回 after body SHA；兩個舊頁各保留 14 附件及原始 body 前綴，只有 body 追加。其他舊頁 body、既有 tags、原 44 附件身分、main 與 PR 保護狀態維持。

目前共八個 Release、60 附件。已完成的歷史 SANITIZED_REBUILD 六包／16 資產保留，Light 不重包。B1 八個舊附件退役未執行，沒有刪換資產、遠端歷史改寫、force push、合併或付費 CI。新增乾淨入口不消除舊 Git 曝光；Support 清除尚未發生。

16 個固定附件的內含 receipt、provenance 與交付清單保留上傳前快照，不回填改 bytes／SHA；凍結方案當時的 NOT_GRANTED／PENDING 也保留原紀錄。本輪目前的實際發布與授權以本頁及新回執為準。[先前本機修補與限制](privacy-aftermath-20261214.md)仍是當時的可追溯證據。

# 3. C 的實際進度與阻礙

已透過背景瀏覽器打開官方 https://support.github.com/contact ，跳至 https://help.github.com/request/landing ，點選「Sign in with GitHub」後到達 github.com/login，頁面明示繼續至 GitHub Support，顯示帳號／密碼欄位。這個連線瀏覽器沒有可用登入狀態；GitHub Repo API 授權不等同 Support 網站登入。

**目前未輸入申請內容、未上傳附件、未送件、無 ticket ID／回條。** 不是 Support 已拒絕資格；帳號方案、清理資格與登入後驗證要求尚未到達。已保留官方登入頁，最小解除條件是帳號持有人直接在官方頁完成登入；不需在聊天提供密碼。完成後接續已授權的 C 資格／影響查詢，無須重做 A、B0。

[實際 UI 嘗試收據](evidence/privacy-aftermath-publication-20261214/c-support-actual-attempt-20261214-v1.json)分開記錄 C。A/B0 回執內 C 的 NOT_ATTEMPTED_AT_SNAPSHOT_SEPARATE 是先前快照，不冒充後續送件成功。受控申請正文與必要 locator 沒有公開，也不作 Support 附件；官方說明附件 URL 可能被匿名存取，見[建立 Support 票單](https://docs.github.com/en/support/contacting-github-support/creating-a-support-ticket)。

C 只請官方確認資格及具體影響，不同意實際 purge、批次移除 PR diff、額外歷史改寫或任何未知不可逆操作。官方若提出具體清除方案，須另行審查與批准。

# 4. 驗證界線

本輪沿用已通過的六包限定隱私／來源／差異驗證；不宣稱全面無個資、opaque 語意已清、Windows 安裝升級／userData 保留、Mac 真機／Gatekeeper、相機、Webex 或自然度驗收通過。沒有打開 App、相機或 Webex。原私人資料、模型與既有 userData 保留。

[總結果 JSON](evidence/privacy-aftermath-publication-20261214.json)及[公開文件索引](evidence/privacy-aftermath-publication-20261214/index.json)固定本輪證據；raw journal、認證資訊、私有補件及原始 logs 不公開。
