# 1. 用途與界線

這支程式獨立於 producer 與新版 clean-source helper。只重用 SHA 已固定的 B1 1.0.3 reader 容器解析程式，不 import 或執行產品、installer、相機、模型或新的封裝 helper；不連網、不解包到磁碟、不修改候選。

成功的限定狀態為 `LOCAL_VERIFIED_WITH_SCOPED_LIMITS`、`SUPERVISOR_BYTES_UNVERIFIED`、`HISTORY_EXPOSURE_OPEN`、`NOT_PUBLISHED`。技術 gate 通過時仍回傳 exit `3`，保留 opaque 語意未知與待複核項目；exit `2` 表示失敗／不完整。它不核發發布許可，也不證明不存在所有私人資料。

# 2. 固定輸入與實讀

- 新六候選 manifest 以當次完整 raw SHA-256 固定。每份候選及 sidecar 的檔名、大小、完整 SHA 都必須吻合。
- 舊六份完整 B1 報告各有固定 raw SHA，作為逐檔差異與既有風險的證據，不能拿舊 producer/audit 的 PASS 代替新取證。
- 舊 reader source 固定為 `6201405163e783b036fe59bc7c75de1f57a9f266e497b1ee4f9ec30a31e8c522`。
- 公開 known-reference catalog 固定為 `75cf73c2861d9d4c7e71cac2e5bf0a1452d948afe7071f7a95cb9e525377425a`；實際定位只由不公開的私有輸入提供。公開程式不包含舊 commit／tree／blob 定位原值或人物家目錄。
- Git 僅讀 manifest 指定的兩個完整新 root commit、tree、blob 與 canonical archive。驗證無 parent、完整 SOURCE member 與 Git raw bytes、policy、metadata 及 ZIP comment；不讀舊 Git baseline，不 fetch。Git executable 與該已核定本機 repository 是信任邊界。
- 三個既有 source byte pins 另綁固定舊 B1 的完整原始 SHA／大小。SOURCE member、Git blob 與原 pin 必須 raw 完全相同；Git／policy／ZIP 相互一致，仍不足以取代這項檢查。

# 3. 比較範圍

每份新包實讀完整外包 SHA、SFX 分段／footer／manifest、全部 outer member CRC／SHA、mode 和檔案集合。只有 SOURCE ZIP、app package、build-info、provenance、BOOTSTRAP inputs、license BUILD-SOURCE-REVISION 可改動。其餘 runtime、五份 maps、TAR、模型與 notices 必須和舊 B1 的原 expanded bytes 相同；stub physical SHA 差異另外揭露。

SOURCE 的檔案集合與 raw bytes 必須逐筆符合新 root Git blob／policy，且完整 archive bytes 必須等於獨立產生的 canonical Git archive。Sourcemap 的 168 個來源內容會重新綁定；只接受 raw exact 或既有 CRLF→LF 差異，保留雙方 raw SHA，不使用其他正規化。

所有已知定位會掃完整 physical package、expanded outer、SOURCE、decoded JSON key／value、decoded sourcesContent，以及 ungzipped TAR（含 header／PAX／padding）。Git／歷史 fingerprint 使用最短七字明確前綴，涵蓋較長前綴及 tag12；個人 home 只使用完整已知 prefix 與完整 escape／separator／UTF16 變體，不把一般家目錄片段當作私人定位。其他動態編碼、未識別內容及 opaque 語意仍有未知。

未改動 bytes 的既有 pattern／opaque 結果用完整 SHA 繼承；新或 raw 改動的 SOURCE／metadata 才補跑 generic pattern。舊 physical container offset 不沿用到新包。不得把相同 SHA 解讀成 opaque 內容已安全。

# 4. 再現命令

```text
python -B tools/verify_clean_candidate_delta.py --manifest "<固定新六包manifest.json>" --manifest-sha256 <manifest完整SHA256> --family 28a --target win32-x64 --candidate "<固定新候選>" --sidecar "<固定新sidecar>" --git-root "<包含核定新root的完整repository>" --dependency-root "<既有固定node_modules>" --baseline-report "<重組後完整舊B1報告>" --reader-source tools/verify_release_candidate_readonly.py --needle-catalog "<公開catalog-v2.json>" --private-input "<核定私有定位JSON>" --output "<新的redacted報告.json>"
```

其他組合為 28a／94b × win32-x64／darwin-arm64／darwin-x64。既有輸出會被拒絕，不覆寫。舊完整 B1 報告可依其已公開分片還原並核對固定 raw SHA；讀到報告不表示已取得新候選 bytes 或私有輸入。

`run_clean_candidate_delta.py` 只提供 hidden child 執行與收據；記錄 actual child exit、tool／manifest／報告 SHA、stdout／stderr SHA。wrapper exit `0` 表示收集到 child `0` 或 `3`，實際 verifier exit 以 JSON receipt 為準。所有原始 `.local.log` 留本機，沒有改名或編碼公開 transcript。
