# 首次設定與平台驗證

## 1. 選擇套件並啟動

- Windows 使用 `win32-x64.zip`，完整解壓縮後開啟 `Belka Avatar Cam.exe`。
- Apple Silicon 的 Mac 使用 `darwin-arm64.zip`；Intel 的 Mac 使用 `darwin-x64.zip`。可在 Apple 選單的「關於這台 Mac」查看晶片種類。
- Mac 使用系統的封存工具程式解壓縮，再開啟 `Belka Avatar Cam.app`。保留整個 app；不要從 Windows 解壓縮後複製其中檔案，以免遺失符號連結與執行權限。
- 套件已包含 Python、鏡頭 helper、原生套件及固定版模型。日常使用不需要安裝 Node.js、Python 或執行終端機命令。

本輪為開發測試候選。Mac 套件尚未由本專案簽章／公證，也尚未完成 Mac 真機及 Webex 驗證。若系統阻擋啟動，保留原始訊息交給專案負責人處理；請勿自行關閉系統安全保護。正式供同學使用的 Mac 版本仍需完成簽章、公證與實測。

## 2. 第一次準備虛擬鏡頭

在本程式展開「第一次設定與鏡頭問題」，按「準備虛擬鏡頭安裝程式」。程式依 Windows／Mac 與 CPU 架構選擇固定的 OBS 33.0.3 官方安裝檔，顯示下載進度並核對 SHA-256 與發行者簽章。完成後按「開啟已驗證的安裝程式」，由本人依系統畫面完成安裝與必要授權。程式不靜默安裝驅動、不自動操作 UAC 或修改安全設定。

安裝完回到預覽測試輸出。Mac 還需在 OBS 首次啟停一次虛擬攝影機，並依系統提示批准 Camera Extension。若下載受網路限制，可使用畫面上的 [OBS 官方下載頁](https://obsproject.com/download)；日常流程不需要終端機或手動尋找 Python 套件。

Windows：

1. 安裝 OBS Studio 並依安裝程式完成虛擬鏡頭元件設定。
2. 開啟 OBS，確認有「啟動虛擬攝影機」操作。若無法使用，先按 [OBS 官方疑難排解](https://obsproject.com/kb/virtual-camera-troubleshooting) 檢查安裝。
3. 停止 OBS 自己的虛擬攝影機輸出，關閉 OBS。之後由 Belka Avatar Cam 提供影格，同一鏡頭不可同時由兩個程式寫入。

Mac：

1. 使用 OBS 30 以上版本。macOS 13 以上採用 Camera Extension 路徑；此專案封裝的 pyvirtualcam 為 0.15.0。
2. 第一次在 OBS 啟動虛擬攝影機，依 macOS 提示由本人批准 Camera Extension。設定入口隨系統版本不同，以實際提示及 [OBS 官方指引](https://obsproject.com/kb/virtual-camera-guide) 為準。
3. 啟動、停止一次 OBS 虛擬攝影機後關閉 OBS，再啟動本程式。必要時重新開啟 Webex。

裝置不存在、權限未完成、裝置占用及 helper 啟動失敗可能有相近的底層錯誤訊息；程式無法可靠分類時應保留原訊息與檢查步驟。

## 3. 日常使用

1. 開啟程式、選擇本人正面或接近正面的單人頭肩照片。
2. 等待本機分析並檢查預覽。原照片背景應保持；必要素材缺少時，依畫面引導完成備料、匯入並覆核。
3. 測試可用的動作，再按「開始輸出」。只有收到鏡頭就緒及實際送幀回報，才可顯示正在輸出。
4. 在 Webex 的視訊設定選擇 OBS Virtual Camera，確認收到動畫。聲音沿用 Webex 的原麥克風。
5. 結束時按「停止輸出」再關閉程式。

本機送幀成功與 Webex 收到畫面各自驗證。若 Webex 未列出裝置，先重新開啟 Webex，再檢查其視訊設定。組織可能限制 Mac 虛擬攝影機，請參閱 [Webex 官方政策說明](https://help.webex.com/en-us/article/njflt38/Configure-virtual-cameras-for-calls-and-meetings-in-Control-Hub)。

## 4. 最小實測紀錄

每一平台／CPU 架構分開記錄：作業系統、CPU、套件檔名與 SHA-256、OBS 版本、Webex 版本及設定。至少完成：

1. 載入同一張合法測試照片，檢查人物／背景與眼口邊緣。
2. 在個人預覽或自行建立的測試會議選到鏡頭，確認待機及鍵盤動作。
3. 將 Webex 放在前景，遮住並最小化本程式，確認動作與送幀持續。
4. 停止後重新開始，確認沒有舊畫面或殘留 helper，並記錄 Webex 停止後呈現方式。
5. 留下 60 秒待機片段與動作片段；自然度由使用者評估。

Windows 的結果只能支持該已測組合。Mac arm64、Mac x64 與不同 Webex 政策分別驗證；缺少真機的組合維持「待驗證」。

## 5. 開發者重現套件

在固定版本依賴已安裝的 repo 中使用 Node.js 22.12 以上與建置用 Python 3.10 以上：

```text
npm ci
npm run check
npm test
node tools/package.mjs --target all
```

可先下載並核對固定輸入，或建立 Windows 原生測試 runtime：

```text
node tools/package.mjs --download-only --target all
node tools/package.mjs --prepare-runtime --target win32-x64
```

後者寫入 `local-data/runtime/win32-x64/python/python.exe`，供開發環境使用；使用者套件內的 runtime 位於 Electron 的 `resources/python`。

套件放在 `release/`，檔名包含版本、UTC 建置時間與平台。每個套件都有 `.sha256` 與 `.receipt.json`，記錄下載輸入、原始碼快照及結構檢查；結構檢查不等於原生 OS／Webex 實測。打包器保留 Mac ZIP 內的符號連結及 Unix 執行權限，並檢查 Electron、Python 與 pyvirtualcam 的二進位 CPU 架構。