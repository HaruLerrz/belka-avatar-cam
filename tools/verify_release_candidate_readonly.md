# 1. 用途與判定

這是 B1 接續工單的獨立實作、離線唯讀取證程式，供監工／維護者使用；不改一般使用者的 GUI 流程。程式只接受 `c5355e188ecf6aea8c1542296d25626bc48b726e` 的固定候選宣告及其兩份 source revision，重新讀取現有六份候選，不載入舊 producer/audit 程式、不沿用其 PASS。

它讀取完整外包大小／SHA、SFX ZIP/manifest/footer、outer members、SOURCE-CODE.zip、Mac GPL 對應來源 TAR、五份 sourcemap 的 sourcesContent、notice、設定與 sidecar；全程不執行 App、installer、helper、模型或相機，也不連網、不解包到磁碟、不修改候選。

每份結果持續標示 **`INDEPENDENT_BYTES_ACCESS_BLOCKED`**。本機執行這支程式不會讓外部監工取得原始六包，也不核發發布許可或法律全面合規結論。

# 2. 固定輸入

- 固定公開宣告：`docs/evidence/release-restoration-review-20261213.json`，LF 正規化 SHA-256 為 `9fc45c2a658b46da7ccbf1d60aa3d615d30a467765b4e9cdeb34d862a5c7c591`。結果同時記錄當次實際 raw bytes/SHA，避免把工作副本 CRLF 和固定 Git 內容混為一談。
- `--candidate`／`--sidecar`：宣告中同一 family／target 的原檔；名稱、完整大小及 SHA 必須一致。
- `--git-root`：已授權、包含固定 source objects 的完整本機 repository。只讀 `ls-tree`、`cat-file --batch-check/--batch`；設定 `GIT_NO_LAZY_FETCH=1`、`GIT_TERMINAL_PROMPT=0` 及禁止 protocol。缺物件就失敗，不自動 fetch。Git stdout 的信任範圍是上述固定兩個 source commits，不是任意大型 repository 的通用資源安全聲明。
- `--dependency-root`：該歷史來源對應的已安裝 `node_modules`。只讀 sourcemap 指向的明確檔案、package metadata 及包內列出的 notice，檢查 sourceContent／檔案 bytes 與 lockfile version；不宣稱重新驗了完整 npm tarball。
- `--reference-cache`：已核定來源 cache，僅讀固定 pyvirtualcam／libyuv 原 TAR；先驗原 archive 大小／SHA，再核對九項已批准非 build 媒體排除、其他成員 bytes 和有效 metadata。
- `--needles-file`：**私下提供且不可提交的 JSON**，格式是 `{"needles":[{"sha256":"<公開紀錄中的摘要>","literal":"<經核定私下提供的40字元值>"}]}`。程式只接受與公開宣告摘要相符的一個值；公開程式、記錄及命令都不含原定位。

# 3. 再現命令

使用 Python 3.10 以上及既有 Git。在隔離維護流程中替換尖括號路徑；日常產品操作不需要這些命令。

```text
python -B tools/verify_release_candidate_readonly.py --expected-manifest docs/evidence/release-restoration-review-20261213.json --family 28a --target win32-x64 --candidate "<原候選>" --sidecar "<原sidecar>" --git-root "<已授權完整repository>" --dependency-root "<對應node_modules>" --reference-cache "<固定cache>" --needles-file "<私有needle輸入>" --output "<新的redacted報告.json>"
```

其他組合為 28a／94b × win32-x64／darwin-arm64／darwin-x64。逐份使用新 output 名稱；已存在輸出會被拒絕，不覆寫。缺少安全 bytes 或私有輸入通道時，記錄阻塞，不能以報告一致性替代監工親讀。

# 4. Exit status 與複核項目

- `0`：取證完成且沒有 pattern review 項目；仍不構成發布批准。
- `3`：取證完成，保留分級 review 項目或 opaque binary 邊界。技術 gate 可同時顯示 `PASS_ACTUAL_CONTAINER_SOURCE_IDENTITY_AND_KNOWN_LOCATOR_GATES`；這不等於六包隱私完整通過。
- `2`：大小／SHA、容器、來源、已知定位或其他必要 gate 失敗／不完整。先保留原檔與失敗報告，停止該項後續結論。

Email／personal-home／token-like 只輸出類別、相對路徑、encoding、byte offset、match/context SHA 及已遮罩標記。NOTICE 中的聯絡資料仍列 `ATTRIBUTION_OR_CONTACT_REVIEW_REQUIRED`，沒有整個 vendor 免審規則。來源範例／語法假命中也保守保留；不把大量已知候選硬改成全面安全。

# 5. 格式與範圍

- SFX 的 stub、ZIP payload、JSON manifest、footer 以完整檔案 physical byte range 及分段 SHA 表示。
- ZIP local header／compressed range 以該 ZIP 容器的邏輯位元組表示；只有外層可額外加上 candidate physical offset。壓縮位元組與 expanded finding 不作一對一映射。
- SOURCE ZIP 成員為外層解壓後的巢狀容器；先讀 EOCD／中央目錄做 declared count／expanded size 上限，再交標準函式庫解析。只接受本輪 classic ZIP EOCD，未支援 ZIP64 EOCD。
- gzip 先在 64 MiB 上限內讀出 raw TAR；完整 TAR（含 header、PAX、padding）另外 SHA／pattern scan，再逐成員核對。TAR member range 屬 ungzipped logical stream。只把冗餘且等效的 PAX path、冗餘 file-type mode bits 視為明確 serialization note；其他 metadata 差異不被概括放行。
- sourcemap `sourcesContent` 以 decoded UTF-8 value 的邏輯 bytes／SHA 表示；JSON escape 使它不能直接映射成原 `.map` physical range。
- PE／Mach-O／WASM／模型／PDF／影像會讀 bytes、辨識有限 header、SHA 及 pattern scan，仍保留 `UNDETERMINED`。本程式沒有解讀所有 opaque 內容、證明不存在所有秘密或辨認所有私人影像。

# 6. 本輪交件紀錄

實際六份 summary、執行 exit／stdout／stderr SHA、完整紀錄分片及其重組 SHA 由 B1 evidence manifest 列出。分片都是 redacted JSON，不含安裝包或私有 needle。原始完整報告與 prototype failure 在本機保留，未改動六包；分片可依 JSON pointer／index 還原完整紀錄，再按記錄的 LF／CRLF 格式核對原報告 SHA。

新 reader 的 tiny fixtures 只測範圍、路徑、CRC、needle 邊界／遮罩、TAR 與 metadata 拒絕條件，不重跑產品 27+11 或舊 audit。本輪 source／完整報告的限定查核與外部監工尚無 bytes 存取，是分開的狀態。
