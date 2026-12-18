# dev.5 綠色版位置、搬移與移除驗證

## 1. 交付與理由

主程式來源：`d9141a5f53b4751f88b2c474b53be71909eb5667`。本機交付：`release/Belka-Avatar-Cam-0.1.0-dev.5-20261205T025825Z-win32-x64-Portable.exe`，**195,100,819 bytes**；SHA-256 `8359efbf314b1821215ea5e5e28ff12836cb658e779b446d2343634b27cdff64`。它是可選目的資料夾的自解壓綠色版，完成後可刪原始自解壓檔；不登錄主程式解除安裝入口，捷徑預設不建立。

程式、照片、模型、人物動態、設定與必要快取集中在解出資料夾及其 `data/`。用自解壓引導的理由是讓一般使用者完整放好檔案，無須知道 ZIP 內哪些檔要保留；主程式沒有固定藏在 AppData 的必要。

Windows 系統鏡頭另有小型管理程式。現行系統影像服務需要已登記的自有媒體來源；本實作將 DLL 放在受保護的 Program Files，再註冊供 Windows 鏡頭列舉。這項系統整合不要求大型模型或主程式一起安裝到系統目錄。相關官方介面：[MFCreateVirtualCamera](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-mfcreatevirtualcamera)。

## 2. 已實作行為

- 預設「下載／BelkaAvatarCam」，目的欄可編輯，也可用系統瀏覽選資料夾。支援新位置與既有空資料夾；有不明檔案時保留並拒絕覆蓋。
- exe 旁固定 `belka-portable.json` 只接受三欄 `schemaVersion:1`、`kind:belka-portable`、`dataDirectory:data`。四條 Electron 持久路徑在 ready／instance lock 前設定到 `data`；無效或不可寫位置清楚報錯，不 fallback AppData。
- 程式內顯示程式及資料的實際路徑，兩個開資料夾按鈕只接受可信的 app／data 目標。輸出中不能開啟鏡頭管理；只讀狀態檢查不啟動 UAC 或移除。
- 更新既有綠色版時，合法收據與 marker 才允許保留 `data`。私人資料以原子搬移移交，不複製 1.4 GB、不遍歷內容；失敗回復，不能回復時保留兩邊並明示位置。清理函式遇仍含 data 的樹一律拒絕刪除。
- 鏡頭管理視窗明確提供安裝／修復與移除，不在開啟視窗時自動安裝。新版鏡頭安裝會保留受保護管理程式與專屬 Windows 移除入口；主程式不建立這種入口。
- 舊 dev.4 無收據／ARP／管理程式的鏡頭，只在固定路徑、CLSID 與本包 broker／DLL SHA 完全相同時允許明確移除。未知檔案與舊備份保留。最後自身管理檔案只排程固定已驗名稱於重新啟動清理，不執行可寫 Temp 的提升權限 helper、不殺會議軟體、不自動重啟。

## 3. 本輪驗證

| 項目 | 結果與界線 | 本機證據 |
| --- | --- | --- |
| Node／型別／建置 | 153／153，0 fail／skip；tsc及build通過 | `artifacts/local/dev5-portable-tests-final.log` |
| Portable helper | 13 項：位置、重解析、可寫、搬移、分副本、test override、open-folder enum | `artifacts/local/portable-storage-proof/20261205T024250Z/evidence.json` |
| 元件路徑搬移 | tiny 完整安裝後搬 components，7路徑跟隨、5模型bytes保留、0新增下載／worker | `packages/avatar-core/test/component-installation.test.ts` 中 relocation case |
| SFX | 29／29：選位置、捷徑預設false、長路徑、空folder、data移交／取消／回復、未知檔保留 | `artifacts/local/bootstrap-installer-proof/20261205T025059Z/evidence.json` |
| 新包完整解壓 | 318 檔、433,346,372 bytes，原 production 演算法完整展開／逐 SHA；無捷徑或 OS 登記 | `artifacts/local/bootstrap-full-package-proof/20261205T030214Z-a0c11703/evidence.json` |
| 真 portable App | 32／32；未設 test user-data，真四路徑、搬移nonce保留、兩副本同時資料隔離；三個PID正常exit0 | `artifacts/local/packaged-start-proof/2026-12-05T03-03-33-222Z/evidence.json` |
| 真 main 照片流程 | 14／14，實際main／preload／renderer及MediaPipe，照片與來源綁定AI內容，test profile隔離 | `artifacts/local/desktop-start-proof/2026-12-05T03-00-03-687Z/evidence.json` |
| 隱藏 UI | 45／45，位置顯示與兩目標folder橋接；Explorer／管理程式為mock，無真開啟 | `artifacts/local/renderer-import-ui-proof/2026-12-05T02-54-02-920Z/evidence.json` |
| 鏡頭管理 | 25項替身交易、11項ACL、requireAdmin／asInvoker與資源／來源binding核對；生產GUI未啟動 | `artifacts/local/native-windows/installer-build/20261205-025105-7a068e67/` |

新鏡頭管理程式 634,368 bytes，SHA `d5e80443f48f34bb948e99d9408d295088773678c1ea2ba435be993a0c09dd38`。broker／DLL bytes 沒有改動。本輪沒有真實安裝或移除系統鏡頭、寫 ARP、執行重新啟動排程、開會議軟體或加入會議。這些系統整合仍需要實機驗收，不能以 mock 取代。

五個動態 workers、CPU元件 manifest、模型均未改動，沿用 [dev.4完整196格CPU及renderer證據](verification-dev4-bootstrap.md)，沒有重跑數十分鐘相同推論。首次元件仍另下載789,711,373 bytes，安裝payload1,395,437,567 bytes，暫存上界2,189,343,244 bytes；這些不含主程式及個人資料。

## 4. 舊版本與容量

dev.4固定位置主程式在 `%LOCALAPPDATA%\Programs\BelkaAvatarCam`，照片與模型在 `%APPDATA%\belka-avatar-cam`。新綠色版不自動搬移或刪除舊資料。若沿用舊版鏡頭且尚未用新管理程式安裝／修復，Windows程式清單可能沒有入口；刪綠色版前可直接從新管理視窗移除舊鏡頭。

已清除此輪自建data5,883,651 bytes及兩份受控App測試副本。兩App為hardlink，logical866,795,022 bytes；去重內容433,397,530 bytes，沒有誤稱釋放866MB。C槽該次實測增加433,848,320 bytes；清理證據 `artifacts/local/portable-start-proof/cleanup-a66b5de6-20261205T030500Z/evidence.json`。

release只保留一份dev.5自解壓檔、小收據、SHA及開始使用文字，總計 **195,104,337 bytes**。舊dev.4檔及本輪中間ZIP已移除，小metadata歸檔：`artifacts/local/release-cleanup/dev5-final-20261205T030906Z/evidence.json`。原模型／下載快取／runtime／私人照片未動，沒有上傳安裝檔或私人照片。

一般使用步驟：[Windows dev.5綠色版指南](windows-dev5-portable-guide.zh-TW.md)。視覺與互動沿用本對話已讀的三份設計技能，具體資料與映射見 [DESIGN.md第7節](../DESIGN.md)。Mac仍沒有可用交付包；PR維持draft，未合併或執行付費CI。
