# Release 下載資訊更新與驗證（2026-12-14）

## 1. 已完成的雲端變更

依 [PR #5 正式工單](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7688900602)（修訂時間 `2026-12-14T05:42:17Z`），已完整替換八個既有 Release 的標題與內文，逐頁 GET 後與八份指定稿完全一致；沒有追加舊內文。此次 API 寫入欄位僅為 `name`、`body`。

| 目前頁面 | 原有上傳附件數 |
| --- | ---: |
| [94b 歷史版本](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-94b07fb411ad) | 0 |
| [28a 歷史版本](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-28a4942d4d10) | 0 |
| [75eb 開發預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-75eb2d3e1ba6) | 14 |
| [b6 開發預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7) | 14 |
| [94b 歷史功能重建版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-sanitized-rebuild-94b-20261214-r4-89bf63e37230) | 8 |
| [28a 歷史功能重建版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-sanitized-rebuild-28a-20261214-r5-547ac3e63e51) | 8 |
| [75eb 隱私參照清理版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5) | 8 |
| [b6 隱私參照清理版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01) | 8 |

全部 **60 件上傳附件**的 ID、檔名、大小、伺服器 digest、state、下載 URL 及其餘已記錄身分均保持一致。八個 tag refs、Release target、建立／發布日期、draft／prerelease 旗標及原有 PR 狀態保持不變。GitHub 畫面的 Assets 數另包含每頁兩份自動原始碼封裝，因此不直接等於 API 上傳附件數。

## 2. 此次實際查核與沿用成果

- 修改前已重新讀取八頁與工單，保存遮罩後的標題、內文、tag、target 摘要與附件清單。公開證據保留前後標題／內文 SHA-256，舊敏感 Git 定位只保留身分雜湊。
- 寫入前逐頁比對新鮮 GET；寫入後逐頁 GET，最後再取得完整八頁集合。這些是 client-side 漂移檢查，沒有宣稱伺服器端原子比較交換。
- 指定稿共 36 個 href、27 個獨立連結，其中 17 個獨立下載 URL 均以匿名 HEAD 得到 200，Content-Length 等於實際資產大小，顯示的一位小數十進位 MB 正確。未重新下載大型安裝包正文。
- b6「先顯示主視窗，再背景還原人物／檢查元件」有固定乾淨來源的靜態順序證據；未以此宣稱新增人物自然度能力或真機效能保證。
- 本輪沿用既有安裝包與其限定安全驗證；未重包、上傳二進位或重跑同質全量隱私掃描，未執行安裝、App、相機、Mac 真機或 Webex。

## 3. GitHub 實際排版預覽

已在 hidden、未登入的 GitHub 瀏覽器，以 **1280×720** 與 **375×812** 兩個 viewport 檢查全部八個 Release，共 16 個實際呈現視圖；README 草稿另檢查兩個視圖。觀察包含標題、繁中換行、標題層級、三平台表格與 href 對應、下載先於查核細節的閱讀順序。

未發現阻擋使用的排版問題。375px 時 Release 與 README 內容寬度／scrollWidth 均為 294px，平台表格可在內部正常換行，沒有頁面或內容水平溢出。指定稿的兩個「Mac 候選包」連結依架構列辨識，href 分別對應正確平台；README 採獨立的架構連結名稱。截圖與完整 DOM 觀察記錄於本次工具回執，機器證據檔是實際觀察的精簡整理，沒有使用合成 renderer。暫時 viewport 已還原。

## 4. README 的具體交付界線

[Draft PR #8](https://github.com/HaruLerrz/belka-avatar-cam/pull/8) 已以正常工作分支提出：優先推薦 b6 清理版、三平台直接下載、較早 75eb 照片／完整場景流程說明，以及 28a／94b 歷史入口。Windows Light 僅在程式提示需要時取得，Mac 的 OBS、未簽章／公證及真機未驗限制緊鄰下載。

README／DESIGN 內容提交為 `2fb362ce093e7c8341d1e15e39f9c62905b61e6f`；已核對下載節以外的 README 內容保留、15 個相對連結存在、標題不跳階、details／summary 成對，`git diff --check` 通過。三項設計技能的實讀參照與採用規則記於 [DESIGN](../DESIGN.md#2026-12-14下載入口的資訊層級)。

**未合併 main。** main 仍為 `2f41154ab6d99ead61cae034cde3b73b7abb8cbb`，首頁 README 的實際切換須待 PR 整合；此次授權要求提交分支 PR，沒有授權合併。八個 Release 的純文字變更已經公開生效。

## 5. 可核對證據與剩餘限制

- [八頁實際修改回執](evidence/release-information-20261214/release-text-update-receipt.json)：每頁原／新標題及內文 SHA-256、保護欄位前後 SHA-256、60 個資產 ID 與身分摘要、工單／指定稿身分。
- [文案事實與下載核查](evidence/release-information-20261214/fact-and-link-audit.json)：日期、大小、來源／tag 與 17 個匿名 HEAD 結果；本檔的 mutations=false 只描述該獨立唯讀查核階段。
- [實際桌面／手機預覽摘要](evidence/release-information-20261214/visual-preview-summary.json)：18 個 GitHub 呈現視圖的觀察範圍與幾何資料。
- [啟動流程靜態來源證據](evidence/release-information-20261214/startup-source-evidence.json)：兩版固定乾淨來源的最小程式片段。

此次完成的是下載資訊與導覽更新。Windows 安裝／升級、Mac 真機／Gatekeeper、虛擬鏡頭與 Webex、人物自然度驗收仍依原有界線處理；GitHub 舊歷史的私人參照也沒有因此清除。**Support 維持總監取消狀態，未恢復登入、填表或送件。** 未刪除、替換或撤銷附件，未改寫歷史、force push、合併 PR 或啟動付費 CI。
