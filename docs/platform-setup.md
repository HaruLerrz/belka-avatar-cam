# 首次設定虛擬鏡頭

Windows 11 x64 使用 Belka 自有鏡頭。Mac 實驗版使用官方 OBS Camera Extension。

## 1. Windows

執行下載的 Setup，選擇可寫入的資料夾，再開啟 Belka。首次使用時，在「第一次設定與鏡頭問題」按「安裝鏡頭元件」。從舊版更新時，先停止輸出，再到「資料位置與移除」按「管理／移除系統鏡頭」。

程式會核對鏡頭安裝程式的大小與 SHA-256。核准 Windows 的管理員提示後按「安裝／修復」。完成後按「關閉」，回到 Belka 按「重新檢查」。鏡頭與管理程式保存在受保護的系統目錄，主程式與人物資料可以一起搬走。Windows 不需安裝 OBS。

本版限 Windows 11 x64，安裝程式未簽章。詳見 [Windows 使用指南](windows-dev6-guide.zh-TW.md)。

## 2. Mac 候選

目標 macOS 13+、Apple Silicon／arm64 與 Intel／x64。依[Mac 一般使用指南](mac-candidate-guide.zh-TW.md)完整解壓縮，使用 Finder 將 App 本身拖入旁邊的 BelkaAvatarCam 資料夾，再開啟。照片、模型及設定保存在同層 data，沒有默默改用 App Support 的大型資料位置。

首次依介面取得官方 OBS，完成一次 Start Virtual Camera／Stop 及 macOS 本人允許相機延伸功能，之後關閉 OBS，由 Belka 直接傳送畫面；不需設定場景。已有舊版或不完整 OBS 會引導更新。會議軟體選 OBS Virtual Camera，所屬組織仍可能禁止虛擬鏡頭。

Belka 的 Mac 實驗版未簽章、未公證，缺少 Mac 實機的啟動、人物生成和輸出紀錄。若 macOS 阻擋開啟，請保留系統安全設定與錯誤訊息。

## 3. 日常流程

確認人物預覽後按「開始輸出」。在會議軟體選取名稱以 `Belka Avatar Cam` 開頭的鏡頭（Mac 選 `OBS Virtual Camera`），確認個人預覽能看到動作。聲音沿用會議軟體的設定。Belka 不會開啟實體鏡頭或麥克風。

來源照片、AI 工作包、更新率與快捷鍵沿用整合流程。若會議軟體未列出裝置，先重新開啟會議軟體，再檢查其視訊設定與組織的虛擬鏡頭政策。元件註冊、App 本機送幀與會議軟體顯示各自驗證。

## 4. 實測紀錄

記錄 OS／CPU、Belka 套件與 hash、會議軟體版本、來源圖片、解析度、隨機目標 FPS、緩衝、接收端實際影格。驗證待機、鍵盤動作、會議軟體前景、視窗遮住／最小化、停止再開始，以及退出後程序清理。Windows 和兩種 Mac 架構分開記錄，缺少裝置時註明測試環境。

詳見 [原生流程與證據邊界](native-camera-workflow.md)、[Windows 實作](native-windows-camera.md)、[Mac 實作](native-macos-camera.md)。
