# 下載恢復 operative 提案 v3：本機限定通過，尚非發布 GO

[v3 完整提案](new-publication-plan-20261214-v3.json)是目前唯一 operative 版本。v2 保留為「當時待 delta」快照，不能單獨執行；v1 仍 BLOCKED。所有 16 個附件、來源／tag targets、v2 Release 正文、兩頁 before guards、append 與 private PATCH payload **完全沿用 v2，不改位元組**，詳見 [v3→v2 mapping](new-publication-v3-v2-input-mapping-20261214.json)與[既有精確資產清單](new-publication-assets-20261214-v2.json)。

本次只實讀已完成的六份完整 delta JSON、六份 actual child receipt、frozen reader／矩陣／公開重組 manifest 與 stub supplement；沒有重新掃包、重 hash 六主包或四個小附件，也沒有重建或網路操作。

| 已讀限定本機證據 | 六包結果 |
| --- | --- |
| actual verifier exit | 全部 3；wrapper 0 分開記錄 |
| technical gates／已知定位 | 全部限定 PASS／0 命中 |
| 每包 SOURCE／raw pins | 395 檔／3 原始 raw pin 精確相等 |
| 每包 maps／來源綁定 | 5／168 |
| Windows outer | 338＝332 raw 相同＋6 metadata 改動 |
| Mac outer | 395＝390 raw 相同＋5 metadata 改動 |

reader 的 exit 3 保留驗收限制，不能改稱全面隱私 PASS。小 Windows stub 的 generic 命中為 0，語意仍 opaque UNKNOWN。`SUPERVISOR_BYTES_UNVERIFIED`、role104 opaque `UNKNOWN`、`HISTORY_EXPOSURE_OPEN`、`NOT_PUBLISHED` 均保留；正式監工複審及總監精確批准仍 **NOT_GRANTED**。本提案代理讀取證據，沒有親跑這六次 reader。

唯一待批准公開動作仍是兩個全新 SANITIZED_REBUILD prerelease／tags，各 8 附件，驗證後再補兩個空歷史頁的新入口。URL 仍 planned，沒有可宣稱已發布的下載。新批准必須在外部記錄綁定 **v3 最終檔案 SHA256＋六主包 SHA256** 與監工決定／殘餘限制，不能用舊 v2 SHA 代替。

v2 的非 atomic、未驗 server CAS、timeout 先讀實況、部分結果／新 drafts／assets／tags 保留、不得自動刪除、條件補償及 28 個既有附件保留規則不變。舊 before 僅為取證 epoch，正式執行仍需 fresh server guards。connector 缺 POST／PATCH／upload、gh absent 的能力 epoch 與其他 authenticated routes `NOT_PROBED` 不變；沒有憑證／權限／前景 fallback 授權。

[v3 索引](new-publication-plan-index-20261214-v3.json)固定本版及證據依賴。[完整 delta 證據 manifest](public-clean-delta-v1/manifest.json)可配套重組原始紀錄。公開文件不新增舊敏感定位或原始歷史 PR 的直接導路；必要時僅使用 `LEGACY_PR_HEAD_A`。
