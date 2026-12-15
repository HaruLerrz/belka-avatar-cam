# Belka Avatar Cam — 本機整合候選來源

這份來源包含照片人物、兩階段圖片 AI 準備及日常 GUI 流程。一般使用者從程式選照片、確認完整場景，再匯入透明人物與無人房間；日常使用不需命令列或手改 JSON。

本來源是尚未發布的整合候選。正式下載入口與使用狀態請見 https://github.com/HaruLerrz/belka-avatar-cam/releases 。Windows 前景安裝／升級、壓縮後 GUI 啟動與 Webex 尚待驗收；Mac 公開候選仍需 OBS，自有鏡頭未完成真機／簽章／公證。

開發環境依 package.json 與 lockfile 使用 Node.js 22.12 以上及固定相依。本輪採既有 Node 24。型別檢查為 npm run check，建置為 npm run build；Windows 核心測試需序列執行以避免大量平行 PowerShell 查詢逾時。

SOURCE-POLICY.json 綁定此封存的完整來源位元組；SOURCE-CURATION.json 說明整理範圍。這些檢查僅涵蓋已知參照與完整性，沒有授予發布權限，也不代表所有 opaque binary、裝置或人物自然度均已驗收。
