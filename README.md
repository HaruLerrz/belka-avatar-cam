# Belka Avatar Cam

**讓照片裡的人物動起來，成為視訊會議中的虛擬攝影機畫面。**

選擇一張人物照片，跟著畫面指引準備素材，就能製作會眨眼、輕微點頭與改變視線的角色。上課時可用鍵盤或小控制窗操作；沒有按鍵時，角色也會保留輕微的待機動作。

這個工具以一般 Windows、Mac 使用者為對象。**目前是開發預覽版，已提供 Windows 安裝包與兩種 Mac 候選包；Mac 仍待真機驗證。**先看[下載及支援狀態](#目前能下載嗎)，再依畫面指引準備照片。

## 可以做什麼？

- 用一張照片開始製作人物，不需要動態捕捉設備。
- 使用介面提供的圖片 AI 指令準備所需素材，再由程式製作動畫。
- 用鍵盤控制點頭、左右注視、說話動作或回到待機。
- 在 Webex 等支援虛擬攝影機的會議程式中選擇輸出畫面。
- 保留準備完成的人物，下次使用不必重新製作。

**要先知道：**目前每個新人物都需要兩輪圖片 AI 處理。程式會提供指令，使用者仍需把圖片交給自己選擇的圖片 AI，確認結果後匯入。說話動作是手動控制，尚未與麥克風語音同步。

## 目前能下載嗎？

**2026 年 12 月 9 日核對：[新版 dev.6 下載頁](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-28a4942d4d10)已發布修補預覽版，共 14 個附件，大小與伺服器 hash 核對一致。**只下載自己平台的一份主程式；其他收據與核對檔不必全部下載。

| 你的電腦 | 應選檔案與目前狀態 |
| --- | --- |
| Windows 11（x64） | 完整 Setup，約 198.7 MB；新候選已做靜態核對，本輪未重新實測安裝、啟動與 Webex |
| Mac（Apple M 系列） | Apple-arm64 候選 ZIP，約 158.2 MB；未簽章／公證，尚待真機啟動與 Webex 驗證 |
| Mac（Intel） | Intel-x64 候選 ZIP，約 162.7 MB；未簽章／公證，尚待真機啟動與 Webex 驗證 |

Windows 第一次選用輕量製作、尚未安裝元件時，另需下載約 **381.8 MB** 的 Light ZIP，由程式引導安裝，不必自己解壓縮；全新下載合計約 **580.5 MB**。已有同版元件可沿用。Mac 不使用這份 Windows Light 包，首次元件依程式與平台指南取得，並需設定官方 OBS 與系統權限。

Repo 目前仍是私人，下載者需要存取權。新候選的靜態隱私與指定授權項目已通過，但 GitHub 仍可讀取部分舊 PR 歷史，**公開放行仍為 BLOCKED**。詳見[最新修復與待辦](docs/publication-audit-report.md#9-授權後修復)；靜態通過不代表完成 Windows／Mac 安裝、Gatekeeper 或 Webex 實測。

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

這個公開範例不使用開發者、同學或其他真人的私人照片。日後如需展示圖片，應使用確認可公開的示範素材。

不同課程、公司或會議可能對虛擬攝影機、身分核對與真人出鏡有不同規定；使用前請先確認是否符合該場合要求。

## 想看這個專案怎麼協作？

這裡也保留了使用 **ChatGPT 討論／監工、Codex 實作、GitHub Pull Request 記錄工單與驗收** 的協作過程：

- [PR #1：從需求規格到實際實作的開發紀錄](https://github.com/HaruLerrz/belka-avatar-cam/pull/1)
- [公開前核對紀錄與驗收條件](docs/publication-readiness.md)

本分支已依 [PR #4](https://github.com/HaruLerrz/belka-avatar-cam/pull/4)記錄的作者決定整合[原創程式 MIT 授權](LICENSE)，尚待審查整合至 main。第三方程式、模型與二進位元件各有條款；公開前處理範圍見[稽核報告](docs/publication-audit-report.md)。

<details>
<summary>給開發者：原始碼與技術文件</summary>

- [桌面程式](apps/desktop)、[人物動畫核心](packages/avatar-core)、[平台攝影機元件](native)
- [產品規格](docs/product-spec.md)、[架構](docs/architecture.md)、[設計規範](DESIGN.md)
- [第三方依賴與授權](docs/dependencies.md)、[驗收標準](docs/acceptance.md)
- [版本與封裝紀錄](docs/verification-expression-profile-consistency.md)、[平台設定](docs/platform-setup.md)

開發環境與建置方式請依 repo 的程式及文件核對；一般使用者不需要安裝 Node.js、Python 或使用終端機進行日常操作。

</details>
