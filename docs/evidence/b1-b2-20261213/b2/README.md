# B2 最小公開證據包

此包是已完成的唯讀取證與待批准處置提案；不是Release異動授權，也不代替B1實際候選bytes的獨立安全驗收。

1. [B2結果與唯一建議操作](B2-RESULTS-20261213.md)：歷史四工具6／修正0、現行公開六主包的間接參照與限定零命中、執行通道前提。
2. [五種選項的風險及可逆性](B2-OPTIONS-20261213.md)。
3. [凝縮Git證據](b2-git-exposure-summary-20261213.json)：匿名／connector兩路讀取，10branch／4tag，compare404保留ancestry UNKNOWN。
4. [六個已發布主包原始摘要](b2-six-published-main-source-impact-summary-20261213.json)：原18433 bytes保留，完整主包SHA／來源檔案數及2種已知前綴樣式零命中；樣式數不是人數。
5. [兩頁警示操作提案v2](b2-release-warning-proposal-20261213-v2.json)、[原prefix](proposed-release-warning-prefix.md)、[獨立複核v2](b2-release-warning-independent-review-20261213-v2.json)：兩個精確Release ID477626135／474699740，共28附件與tag保留，非原子批次的partial／timeout／conditional rollback狀態明列。
6. [公開文字最小化guard](privacy-guard.json)與[index各檔SHA](index.json)。

## 並行編輯的必要補充

[Concurrency addendum](b2-release-warning-concurrency-addendum-20261213.json)為本提案的必要執行與知情批准條件。原v2的GET／SHA guards只在client側，未驗證GitHub server CAS；GET與PATCH之間的第三方編輯可能被覆蓋，rollback也有同樣race。執行前需確認無已知並行writer並約定編輯窗口；發現drift或並行跡象即停止CONCURRENCY_BLOCKED。此條件仍不消除未知race，不能保證never-overwrite或原子更新。原v2／prefix／peer review bytes未改。

## prefix路徑映射

原proposal v2逐byte保留，其`operations[].prefixFile`是metadata倉庫根下的`docs/release-privacy-warning-proposed-prefix.md`。本包副本為`proposed-release-warning-prefix.md`，同為791 bytes，SHA-256 `a5173f8c6acc6aefe5e453f4ba98db4c0cbd7966b6f8171297ca295e3eaf593c`。root裝配時會將相同bytes同步到該固定根路徑；執行者仍須按SHA及fresh guards核對，不得因路徑映射而改變待批准正文。

只有公開且已去識別的記錄在此。私有prefix／原Release快照／準備的private payload、原始API內容與舊Git物件定位不包含在內。B2正文警示尚未獲授權、尚未執行；目前connector無Release PATCH方法、gh未安裝、其他authenticated routes為NOT_PROBED，這不是所有途徑都不能寫的結論。
