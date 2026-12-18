# 照片匯入與快捷鍵返修紀錄（2026-12-05）

## 1. 問題與修正

使用者提供的照片觸發本機表情修正規則後，舊介面先清除播放器與畫面，卻沒有繪回原照，造成黑色預覽。照片修正操作又位於輸出及動作面板下方。全域快捷鍵欄位直接顯示 Electron 的 `CommandOrControl`，一般使用者無法對應鍵盤。

修正後，選照片、匯入動態包、啟動還原及 AI 結果匯入都先保留原照，標示「原照片 · 尚未生成動態」。原照顯示不依賴 FPS 欄位的有效性。需要修正時，在照片旁顯示理由與「準備照片修正包」；一次操作先儲存附件，再複製指令。取消儲存不更動剪貼簿。AI 結果的格式讀取與表情／動態準備分開回報，避免錯稱已通過。

表情規則與閾值未變更，尚待修正的照片不開放輸出。模型可能判錯；原照出現不等於已產生人物動態，也不代表自然程度已驗收。

Windows 預設顯示 `Ctrl + Alt + 3`，Mac 顯示 `⌘ + ⌥ + 3`，並解釋實體鍵名。欄位可直接按組合鍵設定；錄製時暫停全域註冊，離開欄位或視窗後恢復，按 Esc 還原。保留未修改預設的跨平台意圖，衝突訊息使用中文動作及實體鍵名。

## 2. 已執行的本機檢查

| 檢查 | 結果與證據 |
| --- | --- |
| TypeScript 與建置 | 通過；最終 renderer SHA-256 `9094417c11c9676a37d48abab47c77106d9b8211cc2c9a3e5c15f4e2ab5457f7` |
| 資料／生命週期／快捷鍵 | 111／111；`artifacts/local/import-shortcut-tests-20261205.log` |
| 使用者照片與真實本機 MediaPipe、實際編譯 renderer | 30／30；`artifacts/local/renderer-import-ui-proof/2026-12-04T21-12-40-670Z/evidence.json` |
| 既有中性動態包播放回歸 | 280／280；`artifacts/local/neutral-motion-proof/renderer-import-fix-20261204T210804Z/evidence.json` |
| Windows PowerShell 5.1 更新器交易 | 9／9；`artifacts/local/desktop-ui-update-proof/20261205T000000Z-baseline-gate/self-test-results.json` |
| 更新基準完整性 | 原 dev.3 ZIP SHA 與解壓 app 全部 13 檔比對通過；同目錄 `baseline-gate.json` |

照片檢查涵蓋四個入口、空 FPS、修正包取消／成功順序、可見原照、輸出阻擋、快捷鍵顯示與 portable 設定。實際檢視離屏截圖，確認修正卡及原照均可見。照片與畫面僅留在忽略追蹤的本機證據目錄，沒有上傳。早期 fixture 失敗與不完整輸出保留，不列入通過計數。

照片測試採隔離的隱藏 Electron 視窗；載入產品 renderer 與本機模型，但 main bridge、匯出、剪貼簿、熱鍵及匯入 bundle 使用明示 mock。三個替代入口使用仍帶笑的 mock 來源，驗證失敗顯示，不能代表真實 bundle 解碼或 AI 修復成功。鍵盤與視窗 blur 使用合成 DOM 事件，未證明 OS 全域快捷鍵。動態回歸使用確定性時間，不能代表即時吞吐量或人類自然度驗收。

更新器使用專用 temp 假資料驗證更新、重複套用、未知版本／額外檔、損壞 payload、manifest、junction 拒絕及備份後回滾。執行中拒絕的情境為模擬。未在使用者現有程式上套用、未執行產品主程式、未開啟任何鏡頭、麥克風或會議軟體。

## 3. 小更新與交付界線

`tools/create-desktop-ui-update.mjs` 在乾淨提交與既有建置上產生全新時間戳的 Windows dev.3 小更新 ZIP。固定原候選完整 app inventory SHA `39c19b28a040a76287ed0ee60f2773cd852f95b14cdd19547b777abc2898e21c`，只替換 `resources/app` 的 `dist` 與 `package.json`。更新器核對全部檔案、拒絕執行中的程式及重新解析點，保留同卷唯一備份；重新命名前再次驗證，失敗嘗試回復並保留現場。模型、備料 runtime、原生鏡頭與個人素材不屬於更新範圍。

維持 app 版本 `0.1.0-dev.3`，另外標記 `belkaUiRevision=import-preview-shortcuts-v1`。使用者解壓更新包、關閉舊程式、雙擊「更新程式.cmd」，用圖形介面選原本的程式即可；不需重抓模型。只適用已核對的原 dev.3 完整包，不適用 Mac 或任意修改版本。

這次修正與小更新沒有降低同學首次安裝完整備料的 938 MB 總下載；下載體積工作仍待完成，見 [體積預算](package-size-budget.md)。Mac 編譯、簽章、公證、真機與新版 OS／會議軟體驗收仍待完成。沒有執行付費工作、合併或發佈 release。
