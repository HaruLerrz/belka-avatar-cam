# 1. 具體風險與界線

目前確認的殘留為文字中的個人家目錄特徵，以及歷史 author／committer 聯絡資料。7 份舊文字內容均可匿名取得，且均由一個保留的 PR 歷史鏈可達；另有同案 merge metadata 入口。固定內容檢查沒有特定 credential 模式、影像 magic 或嵌入影像資料的候選，不宣稱完整掃描所有 secrets 或照片。

前次 rewrite 已有真實 First Changed Commit(s) 及 changed-refs 檔可核對。其歷史影響為 4 個 PR、20 個本機 ref aliases，當時實際推送 6 個 owner refs；這些數字與本輪確認 1 個仍受影響的 PR 個案分開。現在的 28 個 compare error 不足以支持再次大範圍 force-push。

# 2. 五個選項

| 選項 | 效果與限制 | 可逆性／授權狀態 |
| --- | --- | --- |
| 保留目前乾淨來源與既有發布，續做已授權的本機防再污染措施 | 減少新交付重新帶入原值；舊 Git 入口仍存在 | 本機可逆工作可繼續；不等於歷史清除 |
| **向 GitHub Support 提出有界請求（建議的下一個雲端決策）** | 提供真實前次 rewrite metadata，請其評估保留 PR ref／舊物件／cached views；資格與清除範圍由 GitHub 判定 | 尚未送件；需總監另授權。可能影響歷史 PR diff，須先接受此後果 |
| 再次重寫目前 owner refs | 本輪沒有證據支持全面重寫的必要範圍；不能藉此自行修改 GitHub 的唯讀 PR refs | commit／簽章／來源固定點可能變動，需專案協調與另授權；此輪不做 |
| 暫改 repo 可見性 | 可能限制新的匿名讀取；無法回收既有 clones 或外部副本 | 對正常來源／下載造成影響；未授權，不作為默認補救 |
| 刪除／換掉 Release、tag 或 repo | 固定 7 份 Git 文字證據不足以支持這類破壞範圍；亦不能保證外部副本消失 | 未授權；所有既有 44 附件及原 tag 保留 |

# 3. 執行前提與驗收

Support 草稿僅寫一般資料類型和數量。確切 legacy PR、物件定位與 First Changed Commit 由 ignored 私有對照表提供給經授權的操作者，公開文件不列值，不送出原始內容。授權應列出請求範圍、可接受的 PR diff 影響，以及是否允許 GitHub 提出的後續操作；未授權部分停止。

若獲准送件，先重讀目前 refs／相關 PR 狀態並保存 before；只送已核對的 metadata，不包含原始家目錄、聯絡值或來源本文。送件後保存 ticket／回覆；若 Support 提出更大操作，再具體審查。清理後重新核對 7 個固定物件、2 個已知歷史入口與受保護的來源／Release 資產；預期不可取回不等於可證明所有外部副本已刪除。

GitHub 說明指出：owner refs 的 rewrite 不會自動處理保留 PR refs、cached views 或他人的副本；Support 是否協助取決於資料性質。歷史變更也有 PR diff 與重新污染的代價。[GitHub 官方指引](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
