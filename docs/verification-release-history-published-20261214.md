# 1. 歷史版本已正式恢復下載

依[立即執行工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/7#issuecomment-7678857590)，於 `2026-12-14 04:02:47（台灣時間，UTC+8）` 完成兩個全新 `SANITIZED_REBUILD` prerelease。六份主包與十份相關附件共16件已公開；兩個原空歷史頁已加新入口，原正文保留。

- [28a 新下載頁](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-sanitized-rebuild-28a-20261214-r5-547ac3e63e51)：Release ID `480751069`，8附件。
- [94b 新下載頁](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-sanitized-rebuild-94b-20261214-r4-89bf63e37230)：Release ID `480751112`，8附件。

兩個版本均為歷史功能安全重建；來源、fingerprint及原檔SHA保持既定身分，沒有重包或冒用原始binary。

# 2. 真正完成的查核

16件伺服器digest均等於本機完整SHA；10個小附件以匿名完整下載重新算SHA相符，6個主包完成匿名HEAD大小與4KiB Range可達性檢查。沒有把Range稱為獨立完整主包下載驗證。另由獨立GitHub連線完成32次實際GET，重新確認16附件、兩歷史入口、28個舊附件、原tags與main／PR狀態皆相符。

| family | 平台 | bytes | SHA-256 |
| --- | --- | ---: | --- |
| 28a | win32-x64 | 198288232 | `3c19152a079b8c418d159acff4ada6cc813392586545ccb7b423bd1545bf1250` |
| 28a | darwin-arm64 | 157821008 | `2cb6dece09339eb9d77e696e4e86dea2a0ec2645d43553286301e643fc989656` |
| 28a | darwin-x64 | 162276653 | `79f06565d719e56a2ab0afaf28b41bb720a3d0c2cbbb811f4398de3145bda4da` |
| 94b | win32-x64 | 198288230 | `d8ad6bb4f47a7e1a8ea508bb888d5543e39002a1e0c47d57ee87c2c7fb658488` |
| 94b | darwin-arm64 | 157821006 | `9d82e2fbe7a05300927047078cbf73df6d045b69b969b38b435e5b395b38c46c` |
| 94b | darwin-x64 | 162276649 | `141b6c893b2250a1b1000755500c7e98e05db3cc45f538cd30950e8d2b136f53` |

# 3. 安全放行與保留限制

104筆既有命中定向對照6個完整member／42個去重context，確認上游歸屬、公開測試／作者metadata、URL與程式描述符等角色；兩個Windows識別符邊界保留中等解讀信心。兩份WASM另對官方固定npm tarball與lock完整性；另六筆測試身份確認為合成泛用角色，共享PNG為空白遮罩、icon對上供應商。沒有發現具體重大私人資料／憑證／私人照片阻擋；既有已知敏感導路零命中、raw pins與來源綁定證據沿用，不重跑同質全掃。

保留opaque語意與非窮盡隱私／授權限制，未宣稱外部監工已親掃六包。GitHub舊敏感歷史與舊公開版本的來源參照仍另案；此次未強推、改寫歷史、刪除或替換原28附件，也未修改main或合併PR。Windows實裝／Webex、Mac真機／簽章／免OBS、自然度及安裝後瘦身不由本次歷史發布代替驗收。

草稿上傳曾因把untagged暫時URL當正式URL而停止；已核實首件201 ID與完整digest後修正並只補缺件，沒有重傳、覆寫或刪除。新草稿16件齊備後才公開，下載全部核對後才改兩個歷史入口。

[本輪證據索引](evidence/clean-delivery-20261214/published/index.json)／[雲端完成事實](evidence/clean-delivery-20261214/published/cloud-completion.json)／[16件下載與SHA紀錄](evidence/clean-delivery-20261214/published/public-release-download-verification.json)。原始logs／私人定位／憑證／本機路徑及raw state不公開。
