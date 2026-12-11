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

**2026 年 12 月 11 日核對：[dev.6 b6 下載頁](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7)提供含啟動載入修正的開發預覽版，共 14 個附件，大小與伺服器 SHA-256 核對一致。** 只下載自己平台的一份主程式；其他收據與核對檔不必全部下載。

| 你的電腦 | 應選檔案與目前狀態 |
| --- | --- |
| Windows 11（x64） | 完整 Setup，約 198.9 MB；新候選已做靜態核對，本輪未重新實測安裝、啟動與 Webex |
| Mac（Apple M 系列） | Apple-arm64 候選 ZIP，約 158.4 MB；未簽章／公證，尚待真機啟動與 Webex 驗證 |
| Mac（Intel） | Intel-x64 候選 ZIP，約 162.8 MB；未簽章／公證，尚待真機啟動與 Webex 驗證 |

Windows 第一次選用輕量製作、尚未安裝元件時，另需下載約 **381.8 MB** 的 Light ZIP，由程式引導安裝，不必自己解壓縮；全新下載合計約 **580.7 MB**。已有同版元件可沿用。Mac 不使用這份 Windows Light 包，首次元件依程式與平台指南取得，並需設定官方 OBS 與系統權限。

b6 先顯示可操作介面，再背景還原已保存人物與檢查製作元件；驗證及預覽完成前，仍不開放輸出。此版本完成限定靜態核對，仍是開發預覽，Windows 新包實裝、Mac 真機及 Webex 尚未驗收。詳見[三平台交付與驗證範圍](docs/verification-pr5-local-installers.md)；[較早的公開前稽核](docs/publication-audit-report.md#11-2026-12-09-一般使用者預覽版整合與公開收尾)保留歷史。

另有**尚未發布的 BAC-02 Windows 本機候選**：新增安裝後磁碟最佳化，並修正低 FPS 可能漏過閉眼峰值的問題。背景隔離安裝與同包重裝升級已通過，未驗收既有真人資料、前景操作或 Webex；Mac 免 OBS 仍缺編譯、簽章及真機。詳見[本輪修補與驗證範圍](docs/verification-bac02-first-version-20261211.md)。上方 b6 下載不包含這輪新修改。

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
