# 本機清理來源身分

此 SANITIZED_CLEANUP 快照是零 parent 的新根，功能來源與依賴保留對應版本。三項 runtime 包裝輸入採原包的 CRLF 原始位元組；相對 Git LF 的變更僅為換行表示，使用 -text -eol 固定，未變更內容語意。

公開 provenance 只綁定新 sourceRevision、來源政策、精確來源 ZIP 與新 build identity。原包 SHA、舊來源參照及轉換路徑留於內部稽核。清理不表示原有歷史附件已被覆寫或刪除，也不表示此候選已公開。

重新封裝的應用程式及 runtime 維持情形，須由實際候選的逐檔差異紀錄判定。Windows 安裝器如因新模組身分重新編譯，應使用本來源保留的原 C# 功能來源與原 UI2 編譯旗標，並獨立列明 PE 位元組差異。不得以來源政策代替實包查核。
