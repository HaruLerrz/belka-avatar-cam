# 首次設定與平台驗證

dev.6 Windows 使用 Belka 自有原生鏡頭；Mac 候選使用官方 OBS Camera Extension。兩者首次設定不同，依本平台指南操作，歷史原型收據不代表目前版本已驗收。

## 1. Windows

原生版目前目標 Windows 11 x64。完整解壓縮後開啟 `Belka Avatar Cam.exe`，在「第一次設定與鏡頭問題」按「安裝鏡頭元件」。程式先核對自己整合安裝包的 SHA-256 與大小，再開啟需要 Windows 管理員授權的安裝程式；使用者依系統提示完成。

安裝程式只將 Belka 自有 broker／source DLL 放入受保護的 Program Files，註冊自有 CLSID。安裝後回到程式按「重新檢查」，再載入照片並開始輸出。會議軟體選擇名稱以 `Belka Avatar Cam` 開頭的鏡頭。Windows 會依系統語言加上後綴，例如本機實測的 `Belka Avatar Cam (Windows 虛擬攝影機)`。不需要另裝或操作 OBS。

Windows 10 的自有 DirectShow fallback 尚未實作，不能把 Windows 11 通過寫成 Windows 10 通過。開發候選尚無專案數位簽章時會在收據明列；正式散布體驗仍需驗證。

## 2. Mac 候選

目標 macOS 13+、Apple Silicon／arm64 與 Intel／x64。依[Mac 一般使用指南](mac-candidate-guide.zh-TW.md)完整解壓縮，使用 Finder 將 App 本身拖入旁邊的 BelkaAvatarCam 資料夾，再開啟。照片、模型及設定保存在同層 data，沒有默默改用 App Support 的大型資料位置。

首次依介面取得官方 OBS，完成一次 Start Virtual Camera／Stop 及 macOS 本人允許相機延伸功能，之後關閉 OBS，由 Belka 直接傳送畫面；不需設定場景。已有舊版或不完整 OBS 會引導更新。會議軟體選 OBS Virtual Camera，所屬組織仍可能禁止虛擬鏡頭。

這條路沿用官方已簽章的鏡頭元件，不需自行簽署本專案 source-only extension；Belka App 自身尚未開發者簽章／公證。候選的 Finder／Gatekeeper、CPU 推論、真正送幀與會議軟體仍需 Mac 實機驗證。

## 3. 日常流程

選照片 → 確認預覽 → 開始輸出 → 會議軟體選擇 Belka 鏡頭並確認收到畫面。聲音使用會議軟體原本的麥克風；Belka 不開啟實體攝影機／麥克風，也不啟用會議軟體虛擬背景。

來源照片、AI 工作包、更新率與快捷鍵沿用整合流程。若會議軟體未列出裝置，先重新開啟會議軟體，再檢查其視訊設定與組織的虛擬鏡頭政策。元件註冊、App 本機送幀與會議軟體顯示各自驗證。

## 4. 實測紀錄

記錄 OS／CPU、Belka 套件與 hash、會議軟體版本、來源圖片、解析度、隨機目標 FPS、緩衝、接收端實際影格。驗證待機、鍵盤動作、會議軟體前景、視窗遮住／最小化、停止再開始，以及退出後程序清理。Windows 與兩種 Mac 架構各自驗收；沒有真機的組合保留待驗證。

詳見 [原生流程與證據邊界](native-camera-workflow.md)、[Windows 實作](native-windows-camera.md)、[Mac 實作](native-macos-camera.md)。
