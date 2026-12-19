# Belka Avatar Cam

用一張照片準備會議人物。先在 Belka 裡預覽，再從會議軟體的攝影機清單選擇虛擬鏡頭。人物會眨眼，你可以用鍵盤或小控制窗讓人物點頭、轉動視線或說話。

## 1. 下載

| 你的電腦 | 下載 | 使用條件 |
| --- | --- | --- |
| Windows 11 x64 | [Windows 開發預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-preview-win11-x64-20261219) | 第一次安裝或更新系統鏡頭時需要管理員同意 |
| Mac（Apple M 系列） | [Mac Apple Silicon 實驗版](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Apple-arm64-candidate.zip) | 157.6 MB，需官方 OBS 鏡頭元件 |
| Mac（Intel） | [Mac Intel 實驗版](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Intel-x64-candidate.zip) | 161.9 MB，需官方 OBS 鏡頭元件 |

Windows 預覽版修正了第二次啟動輸出會讓原畫面中斷的問題。安裝程式未簽章。下載頁列出檔案大小與 SHA-256，請先備份人物與設定。主程式與資料可以一起搬移，系統鏡頭需在每台電腦上各自設定。

**更新舊版時也要更新鏡頭。** 關閉輸出，到 Belka 的「資料位置與移除」按「管理／移除系統鏡頭」。核准 Windows 提示，按「安裝／修復」，完成後按「關閉」。只更新主程式會沿用原本的系統鏡頭。

Windows 輕量模式首次製作可能需要 [Light 元件（約 382 MB）](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01)。請在該頁選「共用 Light 元件」，保留 ZIP 原檔。已安裝相同元件可直接沿用。[其他運算方式與容量](docs/windows-dev6-guide.zh-TW.md#2-下載多少要等多久)

Mac 實驗版使用 CPU 和官方 OBS 相機延伸功能。兩種 Mac 套件均未簽章、未公證，缺少 Mac 實機測試。若系統阻擋開啟，請保留安全設定。

## 2. 第一次製作人物

1. 選一張清楚的照片。依畫面指示儲存附件、複製指令，交給你選用的圖片 AI。
2. 匯入包含人物與房間的完整場景。確認人物外觀、光線和取景。
3. 把確認過的場景與第二輪指令交給圖片 AI。將透明人物和空房間兩張 PNG 一起匯入。
4. 檢查三張圖，選擇製作方式。程式會先顯示所需的下載量與磁碟空間。完成後預覽眨眼、嘴型和髮邊，調整取景。
5. 按「開始輸出」。在會議軟體選取名稱以 **Belka Avatar Cam** 開頭的鏡頭，Mac 實驗版請選 **OBS Virtual Camera**。先在個人預覽確認畫面。

下次開啟程式可直接使用已準備的人物。[Windows 操作指南](docs/windows-dev6-guide.zh-TW.md) · [Mac 操作指南](docs/mac-candidate-guide.zh-TW.md) · [照片與素材](docs/asset-workflow.md)

## 3. 日常操作

按 **1** 點頭、**2** 看左邊、**3** 看右邊、**4** 回到待機、**5** 切換說話。嘴型由你手動切換，沒有和語音同步。聲音仍由會議軟體處理。

Windows 使用其他視窗時，預設按 **Ctrl + Alt + 數字**。若與其他程式衝突，請到「在其他視窗中操作」改鍵或停用全域快捷鍵。

## 4. 照片與隱私

Belka 在本機保存人物、照片與設定。使用圖片 AI 時，只有你自行傳送的指令與附件會交給該服務。傳送前請檢查照片和背景是否含有私人資訊。會議前請確認主辦方或所屬組織允許虛擬鏡頭。

## 5. 過往版本

[歷史下載與校驗清單](https://github.com/HaruLerrz/belka-avatar-cam/releases)提供各版的獨立來源與校驗資訊。需要早期功能時，請優先選擇隱私參照清理版或歷史功能重建版。清理範圍限於對應檔案，舊版 Git 紀錄仍可能含有私人路徑參照。

## 6. 關於這份原始碼

此來源快照對應上方的 Windows 預覽版，使用獨立提交保存。檔案清單與雜湊請見 [來源政策](SOURCE-POLICY.json)，整理範圍見 [來源說明](SOURCE-CURATION.json)。建置使用專案的 Node.js 版本與固定相依，型別檢查和建置指令為 `npm run check` 與 `npm run build`。下載主程式請使用上方安裝程式。

原創程式碼採用 [MIT 授權](LICENSE)。其他程式、模型和素材的授權請見[相依項目](docs/dependencies.md)。
