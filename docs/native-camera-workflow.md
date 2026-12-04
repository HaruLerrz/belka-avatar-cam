# Belka 原生鏡頭流程

## 1. 2026-12-04 使用者決策

同學只需使用 Belka。OBS 並非 Webex 接收影像的必要條件；前一候選使用 OBS 是現有 pyvirtualcam adapter 的實作選擇。使用者要求取消這項安裝依賴後，預設輸出改為 Belka 自己的原生攝影機元件，舊 OBS 下載／啟動入口不再註冊到正式桌面流程。

`0.1.0-dev.1` 舊 ZIP、其 RAW 測試及安裝指引保留作歷史原型證據。它們不代表新的原生元件已安裝或通過驗收。`0.1.0-dev.2` 是原生路徑施工版本；原生元件建置、安裝、OS 接收及 Webex 顯示分開記錄。

## 2. 使用者流程

1. 安裝並開啟完整 Belka App。
2. 第一次按「安裝鏡頭元件」或 Mac 的「啟用鏡頭元件」，由作業系統提示使用者完成授權，再按「重新檢查」。
3. 選照片、確認預覽，按「開始輸出」。
4. Webex 選擇 Belka 鏡頭，確認個人預覽。Windows 裝置名稱含作業系統加入的 `Windows Virtual Camera` 字樣。
5. 結束時按「停止輸出」。

不要求使用者操作終端機、OBS 場景、Python、JSON 或驅動註冊。外部生成式 AI 工作包沿用原本整合流程。程式不控制 Webex 的背景功能，不開啟實體攝影機或麥克風。

## 3. 平台元件

| 平台 | 元件 | 首次必要操作 | 目前邊界 |
| --- | --- | --- | --- |
| Windows 11 x64 | 自有 MF software-camera source DLL＋BVC1 broker | 將自有元件安裝到受保護 Program Files，註冊自有 CLSID；需要 Windows 管理員授權 | Windows 10 的 DirectShow fallback 尚未實作，不能宣稱 Windows 10 可用 |
| macOS 13+ arm64／x64 | 自有 CoreMediaIO source／sink Camera Extension＋原生 producer＋Electron Node-API 授權橋接 | App 放進「應用程式」，由本人允許系統延伸功能；可能需重新啟動 | 需 Mac SDK、有效開發者簽章／profile、公證及實機；Windows 上的原始碼檢查不能取代 |

Windows 元件不放入 System32、不註冊 GitHub／暫存／使用者可寫目錄內的 DLL、不修改其他攝影機。正式 source 僅接受受保護 broker 並驗證攝影機擁有者；測試 DLL 使用不同身分與明確的建置巨集，不隨使用者套件散布。

## 4. 更新率與證據

每次開始仍獨立隨機選取 7–24 FPS 範圍中的目標值，動畫使用單調時間。這是新照片影格的更新節奏；OS 可能以固定協商格式重送最近一張影格，回執必須區分新影格、重複影格與消費端接收，不能把共同的協商格式當作所有人的動畫更新率。

狀態「元件已就緒」只代表元件存在且註冊／啟用檢查成功。「正在送幀」須收到該 session 的第一幀回報。broker 發布、source 接收、會議軟體真正顯示是不同證據。Webex 接收仍須目標應用實測。

## 5. 官方介面與來源

- [Microsoft MFCreateVirtualCamera](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-mfcreatevirtualcamera)：Windows 11 軟體攝影機介面及平台要求。
- [Microsoft Frame Server custom media source](https://learn.microsoft.com/en-us/windows-hardware/drivers/stream/frame-server-custom-media-source)：source 在系統 Frame Server 執行環境的限制。
- [Microsoft Windows-Camera sample](https://github.com/microsoft/Windows-Camera/tree/626f8b19c5f367602f2e89c6b314573d3776c9df/Samples/VirtualCamera)：固定 revision，保留 MIT 授權；Belka 只使用軟體來源。
- [Apple Camera Extension](https://developer.apple.com/documentation/coremediaio/creating-a-camera-extension-with-core-media-i-o)：自有 source／sink extension。
- [Apple System Extensions](https://developer.apple.com/documentation/systemextensions)：由合法外層 App 提出啟用與使用者授權。
