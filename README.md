# Belka Avatar Cam 清理來源快照

此 SANITIZED_CLEANUP 來源延續對應版本的照片人物、兩階段圖片 AI 準備與日常 GUI 功能。一般使用者依安裝包內入口操作，不需要 CLI 或手改 JSON。

## 1. 來源與交付

本快照使用新的零 parent 來源身分，SOURCE-POLICY.json 逐檔綁定位元組、Git mode 與 package 設定。舊來源對照與原包身分只保留於內部轉換紀錄。包內精確已知歷史導路的移除，不會清除外部既有 Git 物件、下載副本或一般產品搜尋。

原應用程式、原生元件、worker、固定依賴與 lock、必要建置工具、授權、上游來源 pins 均保留。實際候選是否維持已編譯檔與 runtime 位元組，由獨立交付收據記錄；來源存在不代表候選已發布。

## 2. 開發者操作

使用 package-lock 固定的相符依賴執行既有 check、build、test 與 photo-proof 指令。封裝工具的 cleanup marker 只接受完整、乾淨、已提交的新來源根，並產生精確 Git archive 與來源 provenance。詳細範圍見 SOURCE-CONTENTS.md 及 SOURCE-CLEANUP.md。

Windows 安裝／升級、資料保留、Webex 與人物自然度另有實測門檻。Mac 沿用此版本的 OBS Camera Extension 流程；未宣稱完成專案簽章、公證或真機驗收。來源完整性與本次清理不構成全面隱私、執行安全或法律合規保證。
