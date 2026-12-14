# 1. 限定目的與狀態

此唯讀工具核對 b6／75eb 的六份本機 `SANITIZED_CLEANUP` 新候選。它不執行產品、不展開檔案到磁碟、不連線、不匯入封裝 producer 或 source helper，也不修改既有安裝包。

工具固定 SHA 匯入兩份獨立 reader，對新包重新讀取完整 SHA、外層每個 member 的 CRC／SHA、SFX 邊界、相對 symlink 及 ZIP mode。舊包完整掃描結果只沿用已與目前 server digest 綁定的歷史證據；另 fresh 讀取舊包兩個小 metadata 來核對允許差異。

- `exit 3`：本輪 source／metadata／byte delta／已知引用閘門通過，仍保留 `HISTORY_EXPOSURE_OPEN`、opaque `UNKNOWN`、`NOT_PUBLISHED` 及真機待驗證。
- `exit 2`：閘門失敗或未完成，完整去識別報告保留實際失敗；不重包或覆寫來掩蓋結果。

這項工作不授權再次發布、刪換既有雲端附件、改寫 Git 歷史或合併 PR。

# 2. 實際檢查

固定六 row manifest、舊外層清單、舊 SOURCE 逐檔清單及 private input 的原始 SHA。每份新包必須保留原有 outer member 集合、SHA 與 mode；允許變更僅 SOURCE、build-info、BOOTSTRAP 來源 metadata、原本存在的四份來源文字。新增檔只有與 SOURCE 同目錄的 `SOURCE-CLEANUP-PROVENANCE.json`。app/package.json 五欄原始 bytes、五份 maps、runtime、notices、第三方 source TAR 保持原 SHA。Windows SFX stub 另外以新身分編譯，核對其完整 SHA、PE、C#／builder／既有編譯器 bytes SHA；它的未知二進位語意仍保留。

SOURCE 必須等於獨立 `git archive`、獨立 Git blobs 與 standalone SOURCE 附件，來源 commit 為零 parent，policy 完整綁定每個 regular file 的 bytes／SHA／mode。三個封裝 byte pins 採原實包 CRLF bytes；75eb 舊 SOURCE 的兩個 LF 表示差異有獨立補證。sourcemap 的 sourcesContent 僅允許 raw 相同或 CRLF／LF 差異。

已知引用組涵蓋既有個人 home 完整前綴及 escape／UTF-16 變體、七個敏感歷史 blob、歷史來源／fingerprint 等。Git／fingerprint 最短比對為七個 hex 字元；不把一般 `C:\Users` 片段當成個人定位。完整新包、outer 展開內容、SOURCE、JSON decoded strings、maps sourcesContent、TAR 全 raw bytes 均掃描這些組。fresh generic 規則只套新／變更 metadata、所有 raw-changed SOURCE 及新 stub，不重跑 unchanged runtime 的 generic 大掃描。

# 3. 重現與私人輸入

執行 `python -B verify_cleanup_candidate_readonly.py --help` 查看必要參數。稽核者需具備 manifest 所列的實包、standalone SOURCE、sidecar、兩族新 root 的本機 Git 物件、已固定的舊清單、兩份 reader、對應 node_modules bytes，以及 Windows 實際既有編譯器。工具不會為缺少的物件下載、安裝或啟動任何服務。

私人引用透過另行受信任提供的 `--private-input` 與其完整 `--private-input-sha256` 載入，勿把原值放入公開命令、source 或報告。輸入每組包含 `alias`、`kind`、`literal`、`prefix`；本輪正式實跑固定 22 組。公開報告只保留 aliases、長度、input SHA、offset 與遮罩 context SHA。只更換成合成 needles 的執行，不等同本輪實包安全判斷。

執行收據包含 Python 版本、實際退出碼、報告 bytes／SHA、stdout／stderr 的 SHA 及用 placeholder 表示本機私人位置的命令。原始 `.log`、private input、原定位對照及本機 runner 不公開。公開報告不代稱外部監工已取得或親讀完整二進位檔。

# 4. 有證據的效能修補

75eb Windows 首包使用 `verify_cleanup_candidate_readonly.py`（版本 0.1.0、SHA `31fe09695e11b9a99da9832b52d2b1c2ba3e0971593698396e09e1ec841bf58c`）實跑 524.672 秒、exit 3、technical gate 通過、known 0；有效結果保留，不為效能修補重掃。

`verify_cleanup_candidate_readonly_v2.py`（版本 0.1.1、SHA `0b73ad02131b1712b262b5c5897690cab755ebe76e24493bcff33ee1d4d6527d`）只以 SHA 固定匯入 `known_nohit_prefilter.py`。每個原有 chunk 若所有既定 encoding literal 都不可能出現，才略過 regex；任何可能命中仍執行完整原始 matcher。原本的左至右、最長／non-overlap、alias、offset、context、seen 和跨 chunk 行為保持。

三個各 2 MiB 的合成 fixture 實跑，ordered hits／context／seen／facts 完全一致，包含大小寫、長短 shadow、重複 alias、UTF-16 及跨 chunk。這是保守篩選的等義與效能證據，實包結果仍分別綁各自 reader SHA；不把合成時間當成實包速度保證。兩版相同 13 個小契約 fixture 均 exit 0。
