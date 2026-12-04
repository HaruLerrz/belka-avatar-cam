# 首次設定與平台驗證

目前預設版本採 Belka 原生鏡頭。舊 `0.1.0-dev.1` OBS 原型收據與指引只屬歷史證據，不適用新的 `dev.2` 原生路徑。

## 1. Windows

原生版目前目標 Windows 11 x64。完整解壓縮後開啟 `Belka Avatar Cam.exe`，在「第一次設定與鏡頭問題」按「安裝鏡頭元件」。程式先核對自己整合安裝包的 SHA-256 與大小，再開啟需要 Windows 管理員授權的安裝程式；使用者依系統提示完成。

安裝程式只將 Belka 自有 broker／source DLL 放入受保護的 Program Files，註冊自有 CLSID。安裝後回到程式按「重新檢查」，再載入照片並開始輸出。Webex 選擇名稱以 `Belka Avatar Cam` 開頭的鏡頭。Windows 會依系統語言加上後綴，例如本機實測的 `Belka Avatar Cam (Windows 虛擬攝影機)`。不需要另裝或操作 OBS。

Windows 10 的自有 DirectShow fallback 尚未實作，不能把 Windows 11 通過寫成 Windows 10 通過。開發候選尚無專案數位簽章時會在收據明列；正式散布體驗仍需驗證。

## 2. Mac

目標 macOS 13+ 的 Apple Silicon 與 Intel。完整簽章／公證的 Belka App 放入「應用程式」，開啟後按「啟用鏡頭元件」，依 macOS 提示由本人允許 Belka Camera Extension。需要重新啟動時依系統提示完成。

Mac 原生元件目前須由有 Mac SDK 與有效開發者簽章環境的建置主機編譯；Windows 上保留的 source-only 檔案不構成可用安裝包。不得要求同學停用系統保護或自行執行終端機指令來補足未完成封裝。

## 3. 日常流程

選照片 → 確認預覽 → 開始輸出 → Webex 選擇 Belka 鏡頭並確認收到畫面。聲音使用 Webex 原本的麥克風；Belka 不開啟實體攝影機／麥克風，也不啟用 Webex 虛擬背景。

來源照片、AI 工作包、更新率與快捷鍵沿用整合流程。若 Webex 未列出裝置，先重新開啟 Webex，再檢查其視訊設定與組織的虛擬鏡頭政策。元件註冊、App 本機送幀與 Webex 顯示各自驗證。

## 4. 實測紀錄

記錄 OS／CPU、Belka 套件與 hash、Webex 版本、來源圖片、解析度、隨機目標 FPS、緩衝、接收端實際影格。驗證待機、鍵盤動作、Webex 前景、視窗遮住／最小化、停止再開始，以及退出後程序清理。Windows 與兩種 Mac 架構各自驗收；沒有真機的組合保留待驗證。

詳見 [原生流程與證據邊界](native-camera-workflow.md)、[Windows 實作](native-windows-camera.md)、[Mac 實作](native-macos-camera.md)。
