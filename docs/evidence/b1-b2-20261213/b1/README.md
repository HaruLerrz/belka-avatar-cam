# B1 六包獨立取證交件（原始 log 留本機）

本目錄公開六份既有候選的完整 redacted 取證紀錄及 JSON 執行收據，沒有安裝包、私人 needle、主機家目錄或原始 log 內容。固定 reader 為 1.0.3，SHA-256 `6201405163e783b036fe59bc7c75de1f57a9f266e497b1ee4f9ec30a31e8c522`。實際六次 exit 都是 `3`；技術 gate 通過、指定已知定位命中為 0，同時保留 pattern review 和 opaque 解讀限制。

**外部監工仍是 `INDEPENDENT_BYTES_ACCESS_BLOCKED`。** 報告完整性、來源程式複審和本機 bytes 取證各有不同證明範圍；本目錄不構成隱私全面通過、真機驗收或發布批准。

## 1. 公開內容與本機限定證據

- `manifest.json`：六份完整報告的 summary、分片順序、大小／SHA，以及原始報告 SHA。SHA-256 為 `89d36144b571b45c174eccc583a9ba15e2e12fc4f5c92bcf353101855e06874d`；與先前凍結 packet 完全相同。
- `28a-*`／`94b-*`：summary 嵌入實際執行 JSON 收據與完整報告結構；長陣列分片帶有 JSON pointer／index／SHA。可還原原始完整報告每個欄位及 LF／CRLF 位元組格式。
- `attempts/attempt-journal.json`：記錄原型 schema／symlink 失敗、被後續修正取代的舊 reader，以及最終六次實跑。失敗不當作候選缺陷或最終 PASS。
- `attempts/receipts`：16 次原始執行 **JSON 收據**，保留實際 child exit、原始 stdout／stderr 的大小及 SHA；原始 stdout／stderr log 只留本機，沒有公開 transcript。命令使用安全路徑 alias。
- `fixtures`：新 reader 20 個 parser／邊界／遮罩 fixture 的原始 JSON 執行收據及 log SHA。log 已由本機執行代理和同儕實讀；外部監工未親讀原始 log。沒有重跑產品測試、舊 audit 或真人／真機測試。
- `reviews`：同儕對新 reader 原始碼的實讀意見及限定複審；同儕沒有重掃六包，也不代替監工 bytes 驗收。
- `reassembly`：先前已完成的 helper 執行 JSON 收據，保留 exit `0` 及 stdout／stderr SHA。原始 log 只留本機；本安全替代 packet 沒有再次執行 helper。
- `local-only-log-evidence.json`：僅列原始 log 的相對 alias、大小、SHA 和 `LOCAL_ONLY_NOT_PUBLISHED`，沒有 log 內容。JSON 收據裡的 log 檔名是本機證據參照，不能當作公開檔案連結。
- `supplements-index.json`：所有公開補充檔案的大小／SHA；不含任何 `.log`，外層 delivery index 另固定本索引及主 manifest。

原始 201 檔 packet 凍結保留在本機。自動核准審查拒絕強制加入 ignored 原始 log 後，本 packet 採排除 log 的替代方式；沒有重試 force、改名或編碼公開原內容。

## 2. 不讀候選包或 log 的完整重組核對

在 repository 根目錄執行：

```text
python -B docs/evidence/b1-b2-20261213/b1/tools/verify_b1_record_shards.py --root docs/evidence/b1-b2-20261213/b1 --expected-manifest-sha256 89d36144b571b45c174eccc583a9ba15e2e12fc4f5c92bcf353101855e06874d
```

也可切換到本目錄，執行 `python -B tools/verify_b1_record_shards.py --root . --expected-manifest-sha256 89d36144b571b45c174eccc583a9ba15e2e12fc4f5c92bcf353101855e06874d`。

helper 只讀主 manifest 的公開 JSON，以記憶體還原六份完整報告，不需要候選 bytes、私有輸入、相依套件或原始 log。exit `0` 僅表示主 manifest 索引檔案大小／SHA 與六份完整原始報告 SHA 一致；exit `2` 表示缺檔、修改或格式不完整。補充檔案另由 supplements index 固定。

若重新讀六份實際候選，須先取得固定 bytes、核定本機 source/cache 和不公開的 needle，再使用 repository 的 `tools/verify_release_candidate_readonly.py`。已讀報告不等於已取得這些輸入。
