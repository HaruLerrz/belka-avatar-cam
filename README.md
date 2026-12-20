# Belka Avatar Cam

用一張照片準備會議人物。先在 Belka 裡預覽，再從會議軟體的攝影機清單選擇虛擬鏡頭。人物會眨眼，你可以用鍵盤或小控制窗讓人物點頭、轉動視線或說話。

## 1. 下載

| 你的電腦 | 下載 | 使用條件 |
| --- | --- | --- |
| Windows 11 x64 | [下載 Windows 即時取景預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-preview-win11-x64-20261220/BelkaAvatarCam-20261220-006f1842eb1d-Setup.exe) · [版本與校驗碼](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-preview-win11-x64-20261220) | 第一次安裝或更新系統鏡頭時需要管理員同意 |
| Mac（Apple M 系列） | [Mac Apple Silicon 實驗版](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Apple-arm64-candidate.zip) | 157.6 MB，需官方 OBS 鏡頭元件 |
| Mac（Intel） | [Mac Intel 實驗版](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Intel-x64-candidate.zip) | 161.9 MB，需官方 OBS 鏡頭元件 |

Windows 11 x64 預覽版 `006f1842eb1d` 可在輸出時拖曳取景框、縮放和切換三個機位。安裝程式未簽章，請從本專案下載。主程式和資料可一起搬移，系統鏡頭需在每台電腦各自設定。

安裝檔大小為 **198,052,697 bytes**。[繁中操作說明](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-preview-win11-x64-20261220/BelkaAvatarCam-20261220-006f1842eb1d-zh-TW.txt) · [SHA-256 清單](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-preview-win11-x64-20261220/SHA256SUMS-20261220-006f1842eb1d.txt) · [獨立來源](https://github.com/HaruLerrz/belka-avatar-cam/tree/9f4304d40d1c0552d8d02bf896f0178e8a7a5484)

**從 12 月 19 日預覽版升級**

如果已安裝 12 月 19 日預覽版（`10afbfaf10e4`）隨附的鏡頭元件，可直接沿用。只要停止輸出、關閉 Belka，備份整個安裝資料夾，再執行新版安裝檔並選擇原資料夾。人物、設定與運算元件會保留在 `data`。 [第一次安裝或從較舊版本升級](docs/windows-dev6-guide.zh-TW.md#camera-setup)

Windows 輕量模式首次製作可能需要 [Light 元件（約 382 MB）](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01)。請在該頁選「共用 Light 元件」，保留 ZIP 原檔。已安裝相同元件可直接沿用。[其他運算方式與容量](docs/windows-dev6-guide.zh-TW.md#2-下載多少要等多久)

Mac 實驗版使用 CPU 和官方 OBS 相機延伸功能。兩種 Mac 套件均未簽章、未公證，缺少 Mac 實機測試。若系統阻擋開啟，請保留安全設定。

### 拖曳取景框，切換鏡頭位置

Windows 預覽版可在主視窗或小窗按「查看圖解」離線閱讀。若舊人物已經裁切，請先停止輸出，按「改用完整人物取景（需重做一次）」並確認原來三張圖。Mac 實驗版沿用固定構圖。

![鏡像小窗中，往右拖框就能看到更多書架。實際輸出的書架在左，沒有框線。下方示範放大、儲存和回到原構圖。](apps/desktop/guide-framing.svg)

1. 按「開始輸出」→「開啟小控制窗」→「鏡頭取景」。勾選「置頂」可讓小窗留在其他視窗上方。
2. 在完整場景上滾動滾輪或按「＋」「−」縮放。按住白框內任一處拖曳，畫面會跟著移動，放開就停。小窗和自拍預覽同向，鏡頭送出原方向。
3. 點「+ 儲存 1」，選一個名稱再按「儲存機位」。三格都能儲存，點機位名稱即可切換。按筆形按鈕可改名、更新取景或清除。
4. 按「回到原構圖」回到人物原本的取景。關閉所有快捷鍵也能用滑鼠完成以上操作。

[完整操作與快捷鍵](docs/windows-dev6-guide.zh-TW.md#live-framing) · [接收畫面對照](docs/verification-live-framing.md)

## 2. 第一次製作人物

![戴眼鏡的示範人物、完整書房、透明人物與空房間。保留整個畫布，避免切頭、白底或房間留有人影。](apps/desktop/guide-materials.svg)

1. 選一張清楚的照片。依畫面指示儲存附件、複製指令，交給你選用的圖片 AI。
2. 匯入包含人物與房間的完整場景。確認人物外觀、光線和取景。
3. 把確認過的場景與第二輪指令交給圖片 AI。將透明人物和空房間兩張 PNG 一起匯入。
4. 檢查三張圖，選擇製作方式。程式會先顯示所需的下載量與磁碟空間。完成後預覽眨眼、嘴型和髮邊，調整取景。
5. 按「開始輸出」。在會議軟體選取名稱以 **Belka Avatar Cam** 開頭的鏡頭，Mac 實驗版請選 **OBS Virtual Camera**。先在個人預覽確認畫面。

下次開啟程式可直接使用已準備的人物。[Windows 操作指南](docs/windows-dev6-guide.zh-TW.md) · [Mac 操作指南](docs/mac-candidate-guide.zh-TW.md) · [照片與素材](docs/asset-workflow.md)

## 3. 日常操作

![Windows 鏡頭設定、開始輸出，以及頭部、身體和鏡頭三種小窗操作。](apps/desktop/guide-windows.svg)

按 **1** 點頭、**2** 看左邊、**3** 看右邊、**4** 回到待機、**5** 切換說話。嘴型由你手動切換，沒有和語音同步。聲音仍由會議軟體處理。

Windows 使用其他視窗時，預設按 **Ctrl + Alt + 數字**。若與其他程式衝突，請到「在其他視窗中操作」改鍵或停用全域快捷鍵。

## 4. 照片與隱私

Belka 在本機保存人物、照片與設定。使用圖片 AI 時，只有你自行傳送的指令與附件會交給該服務。傳送前請檢查照片和背景是否含有私人資訊。會議前請確認主辦方或所屬組織允許虛擬鏡頭。

## 5. 過往版本

[歷史下載與校驗清單](https://github.com/HaruLerrz/belka-avatar-cam/releases)提供各版的獨立來源與校驗資訊。需要早期功能時，請優先選擇隱私參照清理版或歷史功能重建版。清理範圍限於對應檔案，舊版 Git 紀錄仍可能含有私人路徑參照。

## 6. 開發與變更紀錄

- [Windows 即時取景預覽版下載與安裝校驗](docs/evidence/windows-preview-20261220.json)
- [Windows 開發與使用紀錄](https://github.com/HaruLerrz/belka-avatar-cam/pull/9)
- [PR #1：桌面程式整合紀錄](https://github.com/HaruLerrz/belka-avatar-cam/pull/1)
- [PR #3：公開前稽核與修補紀錄](https://github.com/HaruLerrz/belka-avatar-cam/pull/3)
- [公開前核對紀錄](docs/publication-readiness.md)

本專案的原創程式碼採 [MIT 授權](LICENSE)。其他使用的程式、模型與素材可能適用不同條款，詳見[第三方依賴與授權](docs/dependencies.md)。

<details>
<summary>給開發者：原始碼與技術文件</summary>

- [桌面程式](apps/desktop)、[人物動畫核心](packages/avatar-core)、[平台攝影機元件](native)
- [產品規格](docs/product-spec.md)、[架構](docs/architecture.md)、[設計規範](DESIGN.md)
- [第三方依賴與授權](docs/dependencies.md)、[驗收標準](docs/acceptance.md)
- [版本與封裝紀錄](docs/verification-expression-profile-consistency.md)、[平台設定](docs/platform-setup.md)

一般使用者可直接在圖形介面完成設定與日常操作。

</details>
