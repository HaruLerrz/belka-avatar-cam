# 交付檔案保留

每次新包完成並驗證後，整理舊主程式與重複中間包：release 每平台保留一份最新主程式／候選包及所需 Light 元件，各平台可有不同 build；小型收據與歷史證據另存。清理仍依當次已確認範圍進行，保護 runtime、模型、照片與使用者資料。交付前執行 `python -B tools/check-release.py --json`，修正過期清單、缺檔或雜湊差異，且 release 與指定 retained 快取中的舊 Setup／bootstrap ZIP 殘留須為零後再交付。工具唯讀、不會自動刪除；`--self-test` 只使用並清理自身的小型 Temp 測試檔。
