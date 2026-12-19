# Mac 候選版使用說明

一般操作以 [Mac 首次使用指南](mac-candidate-guide.zh-TW.md)為準；本頁保留候選的技術摘要與證據範圍。

## 1. 這份候選版的範圍

從一張照片開始，分兩階段準備完整場景、透明人物與空房間三張圖。Mac 使用 CPU 製作動態，嘴型由你手動切換。這個實驗版缺少 Mac 實機上的啟動、運算與鏡頭接收紀錄。

Mac 鏡頭使用官方 OBS Camera Extension，以及已預先編譯的 pyvirtualcam 0.15.0。首次需要安裝並開啟一次 OBS，日常完成設定後不需要 OBS 場景操作。Windows 安裝版仍使用自己的原生鏡頭元件，不需要 OBS。

## 2. 選擇套件與資料位置

- Apple Silicon 選 `darwin-arm64`，Intel Mac 選 `darwin-x64`；最低目標 macOS 13。
- 完整解壓縮後，使用 Finder 把外層的 **`Belka Avatar Cam.app` 本身拖進旁邊的 `BelkaAvatarCam` 資料夾**，再開啟裡面的 App。目的資料夾中已附 `belka-portable.json`；不要直接開啟外層待安裝的 App。
- 照片、設定、模型和快取都在外層同層的 `data`，不會寫進 `.app`。程式會顯示實際位置。關閉程式後可整個搬移或移除，既有 OBS 元件仍由 OBS／macOS 管理。
- 缺少合法目的資料夾標記、網路／唯讀磁碟時，程式會停止並說明安裝步驟，不會默默在 App Support 安裝大型元件。安裝完成後，關閉 App 即可把整個 `BelkaAvatarCam` 目的資料夾搬到本人選擇的位置。

第一次請移動 App 本身，保留同層的資料標記。程式不會猜測移動前的路徑。詳見 [Apple 的 App Translocation 示範](https://developer.apple.com/forums/thread/724969)。

Belka App 未經開發者簽章或公證。原始 Electron arm64 主程式保留 linker ad-hoc 簽章，Intel 主程式未簽章。若系統拒絕開啟，請保留錯誤訊息並參考 [Apple 開啟 App 說明](https://support.apple.com/zh-tw/102445)。請保留系統安全設定。

## 3. 第一次允許官方鏡頭元件

在「第一次設定與鏡頭問題」依序操作：

1. 由按鈕下載並核對符合架構的官方 OBS 安裝檔，放入「應用程式」。
2. 本人按「開啟 OBS」。**如果已有 OBS 設定，首次開啟可能啟用其中的攝影機／麥克風來源，請先確認自己的來源。** Belka 不背景啟動 OBS，也不修改或終止既有 OBS。
3. 依 macOS 提示允許 Camera Extension。macOS 13／14 在「隱私權與安全性」；macOS 15 以上在「一般 → 登入項目與延伸功能 → 相機延伸功能」。需要本人認證時，由本人完成。
4. 依官方 pyvirtualcam 指引，在 OBS 按一次 **Start Virtual Camera**，再按 **Stop Virtual Camera**，然後關閉 OBS。不需要新增 scene、來源或匯入照片。
5. 回 Belka 按「重新檢查」。若 macOS 要求重開 OBS／重新啟動電腦，先完成該步。

完成系統授權後按「開始輸出」。看到「本機送幀」時，請到會議軟體選取 OBS Virtual Camera，確認個人預覽收到畫面。[OBS 官方啟用說明](https://obsproject.com/kb/virtual-camera-troubleshooting)、[pyvirtualcam 官方一次性步驟](https://github.com/letmaik/pyvirtualcam/blob/v0.15.0/README.md#macos-obs)

## 4. 照片與首次下載

選擇本人照片。需要整理時，仍是「複製 AI 指令 → 儲存 AI 附件 → 匯入一張完整 PNG」；不要求預錄影片、JSON、Python 或自己處理依賴。照片本身先顯示，按下安裝／製作前會揭露下載量與 CPU 時間。

| 完整首次下載 | Apple Silicon | Intel |
| --- | ---: | ---: |
| Python、CPU 模型依賴與鏡頭函式庫 | 733,491,526 bytes | 833,201,926 bytes |
| 官方 OBS 33.0.3（初次安裝另計） | 209,590,030 bytes | 221,815,078 bytes |

上表另計主程式 ZIP。模型展開空間估計上限為 3 GiB。首次安裝請預留約 4.03／4.13 GB，包含下載、展開與暫存。下載與推論都能取消，完成後可重複使用。程式使用現成模型，不會用照片訓練模型。

## 5. 日常使用

先看預覽，測試點頭、左右注視、回到待機及手動說話。待機不自動晃頭；說話不開麥克風、不同步聲音。按「開始輸出」後，到會議軟體視訊設定選 **OBS Virtual Camera**。會議軟體聲音仍使用原本的麥克風。

Mac 的第三方虛擬鏡頭可能被學校／組織管理員關閉。若系統已啟用但會議軟體清單沒有，需確認組織／網站允許虛擬鏡頭，不能由 Belka 假裝解除政策。

## 6. Mac 實機檢查項目

Mac Finder／Gatekeeper 開啟、資料位置檢查、兩架構實際 CPU 生成、Camera Extension sink 輸出、會議軟體個人預覽，以及背景／最小化／快捷鍵都待真機。Windows 上的結構檢查、模擬程序與隱藏 UI 測試會分開記錄，不能取代上述結果。
