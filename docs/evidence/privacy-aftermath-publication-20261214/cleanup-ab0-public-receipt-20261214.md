# 1. A／B0 已完成的公開交付

兩個新來源與 prerelease、16 附件及兩次舊頁 body-only 追加，已由固定發布器完成並寫入本機驗證 journal。此收據核對該完成狀態與匿名下載紀錄；另一條 GitHub connector 的讀回由協調者另行記錄。

| 家族 | Release ID | 新 tag／入口 | 來源 | SOURCE-POLICY SHA256 |
| --- | ---: | --- | --- | --- |
| b6 | 481063214 | [v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01) | `f54437f566aef8eda675cba6cb49705367627573` | `16a15158898c1ba9a3ab15c9ad937f3500aeb731380c6aa20c6f64e82d53c375` |
| 75eb | 481063344 | [v0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5) | `89375a25a2b9f35ddda6477058df3ac6cfcb354d` | `2764fa41377394f6d9f9ff6eb5e8fe2fe0fb9ea3a5cee291dad13c736f0917cc` |

## 2. 完整性與保留範圍

- 16 項 upload stream SHA256 與 server digest 一致；10 個小附件匿名全文 SHA256 通過。
- 六個主包匿名 HEAD 與 4 KiB Range 通過；沒有宣稱匿名重新下載六個大包全文。
- 兩舊頁各保留 14 附件，只追加固定 body；六個既有 Release、44 附件、原 tag、main 與 PR snapshot 由執行器保留守衛核對。舊標籤名稱、內文與原附件名稱不複製進此收據。

| 舊頁 Release ID | before body SHA256 | append SHA256 | after body SHA256 |
| ---: | --- | --- | --- |
| 477626135 | `65c7ae5222cb0e9db7523cd014236ba9a627d2eaeb1e276db0257ec77e663f39` | `e04c04cf7652121d201e7b0084706b7ce4bf499b7d65aca6410b84aa33c2f2fe` | `7b4796e1111d32304ace3a9d96c11a89170e60d2c49eb02250cdd08526938443` |
| 474699740 | `eedbccca17c32cfde0f48148d9549601a5bb1bc596090f848a31f587d42ab81c` | `faa70e83da5fae3187583ab71fb7dd7554f2cfe4af875ef83326edd74bd36a1f` | `8431963508ef9291fa24fa598ea9d3de63811d04cf4b7709f28b8ae21d3ab9a7` |

## 3. 快照與本次實際發布

固定 16 附件內的 producer receipt、delivery 與包內 provenance 是上傳前快照，原有 LOCAL_ONLY／NOT_PUBLISHED 不回寫。先前凍結方案的 PENDING／NOT_GRANTED 也保留其當時狀態；本次授權及實際雲端發布，以此新執行回執與綁定的驗證紀錄為準。

## 4. 仍分開處理

C 為 NOT_ATTEMPTED_AT_SNAPSHOT_SEPARATE；本收據不宣稱 Support 已送件或遇到阻礙，也不宣稱 Git 歷史已清除。B1 未執行。沒有新增 Windows 安裝／升級、Mac 真機、Gatekeeper、Webex、人物自然度或安裝後容量驗收。

原始 state、保護快照與 journal 維持私有。這項公開交付完成不等於所有 Git 曝光、法律或裝置驗收完成。
