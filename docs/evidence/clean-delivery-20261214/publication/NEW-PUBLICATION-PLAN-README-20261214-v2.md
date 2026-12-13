# 兩族新下載恢復 batch：精確提案 v2（未批准、未發布）

## 1. 唯一下一公開操作

在新六包的獨立 delta 結果與監工限定複審完成、總監對這份精確清單及未解限制明確批准後，同一有界 batch 新增兩個 `SANITIZED_REBUILD` prerelease／全新 tag，各指向本輪新零 parent root；每頁 8 附件，再向兩個既有空歷史頁附上相應新入口。舊正文 exact prefix、舊 tags，以及 75eb／b6 的 28 既有附件均保留。

[完整操作提案](new-publication-plan-20261214-v2.json)與[16 個精確附件身分](new-publication-assets-20261214-v2.json)已填妥。候選 manifest 原 bytes 為 `8cad72f68d10a3112ac8558f2d4723b293b75eec9073641be85f6932c41f845d`；不修改或冒用 v1 BLOCKED 來源與候選。

| 家族 | 新候選身分 | 新來源 | 各頁附件 |
| --- | --- | --- | ---: |
| 28a | rebuild-28a-20261214-r5 | `538e6ccb566bd14415f6f7f5badf49bab6d0a116` | 8 |
| 94b | rebuild-94b-20261214-r4 | `390d058423050bdfa76a3a75bc1d1909550d41ee` | 8 |

**提案中的 new tag URL 目前都是 planned，不能視為已有下載。** `append-proposed-v2.md` 明列此狀態；`append-after-publish-v2.md` 及 private PATCH payload 僅供兩個新 prerelease 與其完整附件均驗證成功後使用，不可提前貼到原歷史頁。新 Release ID 為 null，表示尚未建立，不能假填。

## 2. 本機具體完成與驗證邊界

六份主包沿用 root 剛親讀完整 bytes 算出的 manifest SHA，本子任務另核目前 regular file 大小與前後 stat；沒有重跑大包 reader。六份小收據已另讀全文 SHA 並核新 sourceRevision／fingerprint。六份主包、收據與原 release 目錄均未寫入。

已在 `publication-candidates/` **新增**兩份 SOURCE.zip、兩份 SHA256SUMS.txt。來源 ZIP 直接以標準 Git `core.autocrlf=false` archive 取得，未 import producer 或 historical helper；兩來源均先核零 parent、400d policy，驗所有 395 regular file 與 policy／package，一併核三個 raw pin 的 Git blob、working bytes、ZIP member 完全相等。[來源附件準備收據](new-publication-source-artifacts-preparation-20261214-v2.json)記錄實際 SHA。

每份 SHA256SUMS 列 3 主包＋3 收據＋1 SOURCE.zip，恰為七行，不包含自身。清單本身 SHA 在精確附件 manifest／提案固定；兩頁上傳 assets 共 16，不包含 GitHub 自動 Source code ZIP／tarball。自動來源連結仍須綁相同新 tag/root，不能冒稱已核其未知生成檔 SHA。

root 已確認 source-only normal push 及 GitHub commit 零 parent／tree／policy／helper／package 綁定；本子任務沒有重複發出 source／Release 網路請求。兩個原歷史頁 before 是原 epoch 快照，保留 body SHA／0 assets／遮值 target guard；正式執行前仍須 fresh GET，不能稱目前已重新核對最新 server 狀態。

## 3. 仍未通過的發布門檻

本提案是 **EXACT_ASSETS_PREPARED_NOT_GO**。新六包的獨立 delta reader 結果尚未由本子任務讀取；`SUPERVISOR_BYTES_UNVERIFIED` 與 role104 opaque `UNKNOWN` 均保留。來源重建完整不會自動變成主包的全面個資／可執行碼安全驗收；監工與總監須明確處置已揭露限制，執行者不得自行豁免或批准。

正式批准記錄必須在外部綁定最終 proposal／asset manifest SHA、六主包 SHA、監工決定及殘餘風險，不能透過回寫提案自己的 SHA 造成循環。必填 artifact 身分已完整；尚未產生的 cloud Release IDs、未批准決策與未讀驗證結果仍為 null／PENDING，須由真正的後續證據解決，不能以檔案存在當作 gate 通過。日後若附件、來源、最終正文或驗證事實需要改動，應另固定新版提案，不覆寫本版。

## 4. 失敗狀態與工具限制

沿用 v1 的有界順序：精確批准及 fresh guards → 兩 draft 完整 staging → 兩 prerelease → 限定匿名可達／小檔全文核對 → 原歷史頁 append。所有 server digest 須對應已批准的本機完整 SHA；主包 HEAD＋4 KiB Range 只證可達，不冒稱匿名端已獨立下載並完整核 SHA。

多步操作非 atomic，沒有實證 server CAS。GET→PATCH 與補償仍有未知並行編輯競態；已知 writer／漂移即停止。timeout 先查 owned IDs、授權 draft list、tag 與 assets；不盲重 POST／upload／PATCH，不以 published-by-tag 404 認定沒有 draft。新 drafts／assets／tags 保留，無自動刪除。條件還原原頁或把本批新頁改回 draft，均需預先批准、exact current state／ownership 及 API 能力成立；不保證完全 rollback。

connector 的 Release POST／PATCH／upload 不可用、gh 未安裝是前次親查的能力 epoch；執行前要重驗現有適當通道。其他 authenticated routes 仍 **NOT_PROBED**，不能宣稱所有管道都無法寫，也沒有憑證、權限、帳號或前景 fallback 授權。這一輪沒有發布、tag、上傳、body PATCH、Support 聯絡、CI 或 foreground 操作。

公開 packet 不列舊敏感 source 定位或原始歷史 PR 的直接導路。若需要討論相關歷史 ref，只使用 `LEGACY_PR_HEAD_A`；原始對應僅留在 ignored 私有證據。本輸出 guard 也不等於所有 Git 歷史或所有個資已清除。
