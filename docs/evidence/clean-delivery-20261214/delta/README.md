# 新六候選獨立 delta 取證

六份新候選均已由同一 frozen verifier `9446f2e0c574e796b4c3ff22a2902b97adb43d0bdd3837667c359c1a87bc809d` 實讀，actual child exit 全為 `3`，技術 gate 通過、指定已知定位命中為 0。各包 SOURCE 395 檔、policy 與 Git raw bytes／canonical archive、三項原始 byte pin 均相符；Windows 332 個 outer member 原 bytes 未變，另六項來源／身分 metadata 改動；Mac 390 個未變，另五項 metadata 改動。五份 map 的 168 個來源內容重新綁定，僅接受 raw exact 或明確 CRLF→LF。

判定維持 `LOCAL_VERIFIED_WITH_SCOPED_LIMITS`、`SUPERVISOR_BYTES_UNVERIFIED`、`HISTORY_EXPOSURE_OPEN`、`NOT_PUBLISHED`。相同 runtime／模型／TAR／notice SHA 不會清除 opaque 語意未知或舊待複核項目。兩個新 SFX stub 和舊 stub 的 SHA 不同，仍為 `OPAQUE_UNKNOWN`；另有 root 的 stub／sidecar 限定靜態補證。這些紀錄不構成完整隱私或法律驗收、真機功能驗收或發布許可。

## 1. 完整紀錄與索引

- `manifest.json` 保持 SHA `63336a03e8fca01d779ee6e5c988331d128093db42698f7a4e920faa2335165e`，固定完整六報告的所有 summary／分片與實際 execution JSON。所有欄位都可重組，沒有只留下摘要取代完整紀錄。
- `supplements-index.json` 固定此 README、六包彙總、來源／fixture source 及獨立重組執行收據等新增公開檔；外層 delivery index 另固定兩個 index 的 SHA。
- `known-reference-catalog.json` 只有 alias／規則／摘要；真正 literal 輸入不公開。所有 `.private` 檔、本機硬編路徑 runner、原始 `.log`／transcript 和候選 binary 均未放入此目錄。
- `local-only-log-evidence.json` 只列本機原始 log 的相對 alias、大小、SHA 與 `LOCAL_ONLY_NOT_PUBLISHED`。fixture log 已由執行者及 source reviewer 實讀，沒有宣稱外部監工已親讀。
- `sources` 是實際 frozen verifier、generic execution wrapper 和 fixture source，供獨立原始碼審查。fixture source 保留原實跑的 sibling artifact layout：`bac02-clean-delivery-20261214/{verifier,test}` 與 `bac02-b1-b2-20261213/verify_release_candidate_readonly.py`；其 reader dependency 必須為 SHA `6201405163e783b036fe59bc7c75de1f57a9f266e497b1ee4f9ec30a31e8c522`。此處不複製含舊來源身分的舊 reader source。

## 2. 不讀候選／私有輸入的獨立完整重組

在 repository 根目錄執行：

```text
python -B docs/evidence/clean-delivery-20261214/delta/tools/clean_delta_record_shards.py verify --root docs/evidence/clean-delivery-20261214/delta --manifest-sha256 63336a03e8fca01d779ee6e5c988331d128093db42698f7a4e920faa2335165e
```

或切換到本目錄，執行 `python -B tools/clean_delta_record_shards.py verify --root . --manifest-sha256 63336a03e8fca01d779ee6e5c988331d128093db42698f7a4e920faa2335165e`。

這項 exit `0` 僅證明所有 core 索引檔大小／SHA、完整六報告的原 LF／CRLF serialization SHA，以及 raw execution JSON→實際 child exit／tool／manifest／原報告的綁定一致；不會讀安裝包、原始 log、私人定位或執行產品。`reassembly/actual.execution.json` 保存本次另起 subprocess 執行該命令的實際收據；原始 stdout／stderr 僅留本機。

要重新讀六包本體，仍須先取得固定候選與 sidecar bytes、相符的新 source Git objects／既有依賴及核定私有定位輸入，再依 `sources/verify_clean_candidate_delta.md` 的命令執行。報告可取得與原始安裝包可取得是分開條件。
