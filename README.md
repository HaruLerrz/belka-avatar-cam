# Belka Avatar Cam

**讓照片裡的人物動起來，成為視訊會議中的虛擬攝影機畫面。**

選擇一張人物照片，跟著畫面指引準備素材，就能製作會眨眼、輕微點頭與改變視線的角色。會議中可用鍵盤或小控制窗操作；沒有按鍵時，角色也會保留輕微的待機動作。

這個工具以一般 Windows、Mac 使用者為對象。**目前是開發預覽版，已提供 Windows 安裝包與兩種 Mac 候選包；Mac 仍待真機驗證。** 先看[下載及支援狀態](#目前能下載嗎)，再依畫面指引準備照片。

## 可以做什麼？

- 用一張照片開始製作人物，不需要動態捕捉設備。
- 使用介面提供的圖片 AI 指令準備所需素材，再由程式製作動畫。
- 用鍵盤控制點頭、左右注視、說話動作或回到待機。
- 在 Webex 等支援虛擬攝影機的會議程式中選擇輸出畫面。
- 保留準備完成的人物，下次使用不必重新製作。

**要先知道：** 目前每個新人物都需要兩輪圖片 AI 處理。程式會提供指令，使用者仍需把圖片交給自己選擇的圖片 AI，確認結果後匯入。說話動作是手動控制，尚未與麥克風語音同步。

## 目前能下載嗎？

**建議下載 [b6 隱私參照清理版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01)。** 這一版延續照片與人物製作流程，並改善已準備人物的啟動等待：先顯示主畫面，再於背景還原人物與檢查製作元件。

只需下載自己平台的一份主程式。以下為 2026 年 12 月 14 日已發布的檔案；原始碼、收據與雜湊清單供查核，日常使用不必全部下載。

| 你的電腦 | 主程式下載 | 大小 |
| --- | --- | ---: |
| Windows 11（x64） | [Windows 安裝程式](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-win32-x64-Setup.exe) | 197.6 MB |
| Mac（Apple M 系列） | [Mac Apple Silicon 候選包](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Apple-arm64-candidate.zip) | 157.6 MB |
| Mac（Intel） | [Mac Intel 候選包](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01/belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Intel-x64-candidate.zip) | 161.9 MB |

### 使用前須知

- **目前仍是開發預覽版。** Windows 新包的實際安裝／升級、虛擬鏡頭輸出與 Webex 使用尚待驗收。
- **Mac 仍需要官方 OBS 虛擬攝影機元件。** 兩種 Mac 包尚未簽章／公證，Mac 真機、Gatekeeper 與 Webex 尚待驗證。
- Windows 首次使用人物製作功能、程式提示缺少元件時，才另取 [Windows Light 元件（381.8 MB）](https://github.com/HaruLerrz/belka-avatar-cam/releases/download/v0.1.0-dev.6-75eb2d3e1ba6/Belka-Light-win32-x64-onnx-v1-5fb05699f03f.zip)，由程式引導安裝；已有同版元件可沿用。Mac 不使用這份 Windows 元件。

### 其他版本與檢查紀錄

[75eb 隱私參照清理版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5)是較早的功能版本，已提供「照片準備完整場景，再拆分透明人物與無人房間」的兩階段流程；b6 在此基礎上改善啟動流程。兩版都保留程式內的圖片 AI 指引與圖形介面操作。

需要回看更早功能時，可選擇 [28a 歷史功能重建版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-sanitized-rebuild-28a-20261214-r5-547ac3e63e51)或 [94b 歷史功能重建版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-sanitized-rebuild-94b-20261214-r4-89bf63e37230)。這些重建版採用新的來源與檔案身分，實測限制請依各下載頁說明。

上述清理版已完成限定範圍的已知私人參照清理、檔案完整性與下載驗證；這不代表真機使用驗收完成，也沒有清除 GitHub 既有的舊歷史物件。詳細範圍與檔案校驗見[隱私清理與驗證紀錄](https://github.com/HaruLerrz/belka-avatar-cam/blob/d81ddfb3c79ba11651e02fb831ddd7433e26bcf1/docs/privacy-aftermath-publication-20261214.md)。

**GitHub 的「Code → Download ZIP」下載的是程式原始碼，無法直接當成安裝程式。**

## 第一次使用怎麼做？

1. **打開程式，選一張照片。** 人物清楚的照片比較容易檢查效果。
2. **照畫面指引準備房間畫面。** 複製程式提供的指令，交給你使用的圖片 AI，取得包含人物與房間的完整圖片，再匯入。
3. **把人物和房間分開。** 程式會提供第二輪指令，協助取得透明背景的人物圖與沒有人的房間圖。把這兩張圖一起匯入。
4. **製作並預覽動畫。** 確認圖片沒有錯位、邊緣破損；再選擇製作。第一次可能需要下載額外元件，程式會先顯示所需容量。
5. **調整畫面，開始輸出。** 用取景框調整想顯示的範圍，預覽動作後按「開始輸出」。
6. **在 Webex 選擇虛擬攝影機。** Windows 選擇「Belka Avatar Cam」，Mac 候選版選擇「OBS Virtual Camera」，並檢查會議預覽。聲音仍使用 Webex 原本的麥克風。

下次使用已完成的人物，可以直接開啟並預覽。詳細圖文操作仍依各平台的使用指南：

- [Windows 使用指南](docs/windows-dev6-guide.zh-TW.md)
- [Mac 使用指南（待實機驗證的候選版）](docs/mac-candidate-guide.zh-TW.md)

## 照片與隱私

人物照片、製作完成的圖片及動畫快取以本機保存為原則。程式不會自動把照片傳到圖片 AI；當你自行將照片送到外部 AI 服務時，該服務會依其規則處理你上傳的內容。

公開文件與範例只使用確認可公開的素材；使用者自己的照片不會作為公開示範。

不同會議平台與組織可能對虛擬攝影機、身分核對與真人出鏡有不同規定；使用前請先確認是否符合該場合要求。

## 開發與變更紀錄

版本變更、問題處理與驗證紀錄可從以下入口查閱：

- [PR #1：桌面程式整合紀錄](https://github.com/HaruLerrz/belka-avatar-cam/pull/1)
- [PR #3：公開前稽核與修補紀錄](https://github.com/HaruLerrz/belka-avatar-cam/pull/3)
- [公開前核對紀錄與驗收條件](docs/publication-readiness.md)

本專案的原創程式碼採 [MIT 授權](LICENSE)；其他使用的程式、模型與素材可能適用不同條款，詳見[第三方依賴與授權](docs/dependencies.md)。

<details>
<summary>給開發者：原始碼與技術文件</summary>

- [桌面程式](apps/desktop)、[人物動畫核心](packages/avatar-core)、[平台攝影機元件](native)
- [產品規格](docs/product-spec.md)、[架構](docs/architecture.md)、[設計規範](DESIGN.md)
- [第三方依賴與授權](docs/dependencies.md)、[驗收標準](docs/acceptance.md)
- [版本與封裝紀錄](docs/verification-expression-profile-consistency.md)、[平台設定](docs/platform-setup.md)

開發環境與建置方式請依 repo 的程式及文件核對；一般使用者不需要安裝 Node.js、Python 或使用終端機進行日常操作。

</details>
