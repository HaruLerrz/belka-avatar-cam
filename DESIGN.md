# 介面與操作設計

狀態：第一版設計規則。此 PR 未產出可執行 UI 或完成視覺驗收。

## 1. 用途與主視覺

一般使用者在上課前完成設定，會議期間只需少量操作。採安靜的深色工具介面，人物預覽為主要內容；同一畫面保留一個明確的開始／停止輸出操作。

awesome-design-md 已讀 catalog 與 Raycast 參考，採其中的中性深色層次、緊湊元件、清楚主操作。依本專案的繁體中文、離線與桌面用途調整字體及密度。

| 樣式變數 | 初版值 |
| --- | --- |
| 背景／一般面板／提高層級面板 | #07080A／#0D0D0D／#101111 |
| 主要文字／內文／次要文字 | #F4F4F6／#CDCDCD／#9C9C9D |
| 主操作背景／文字 | #FFFFFF／#000000 |
| 面板細邊框 | #242728；可互動邊界與焦點另設清楚輪廓 |
| 圓角 | 8 px |
| 間距 | 8／12／16／24／32 px |
| 字體 | system-ui、PingFang TC、Microsoft JhengHei、sans-serif |
| 頁標題／區塊標題／內文／輔助 | 24／18／16／14 px |
| 內文行高 | 1.6；狀態與按鈕文字保持易讀 |
| 按鈕高度 | 至少 40 px；圖示與文字並列 |

數值為本專案第一版規格，實作時依實際排版與對比檢查調整。重要狀態以文字與圖示並用，灰階仍須可辨識。照片預覽維持原比例。

## 2. 畫面結構

- 上方：照片名稱、變更照片與目前準備狀態。
- 中央：大預覽，載入前有清楚的選照片操作。
- 下方：主要輸出按鈕、鏡頭狀態與少量動作按鈕，每個動作顯示快捷鍵。
- 次要設定：畫質、快捷鍵、必要的第一次設定；診斷資訊預設收合。
- 窄視窗時垂直堆疊，保持主要按鈕可見；720 px 寬與 200% 文字縮放需測試捲動、截斷與焦點。
- 使用系統已安裝字體與本機資源，避免開啟介面時另行依賴外部字體服務。

## 3. 狀態與回饋

- 覆蓋未選照片、分析中、準備素材、需要換照片／覆核、可預覽、缺鏡頭元件、啟動中、正在輸出、停止中與失敗。
- 等待狀態顯示目前階段與取消／重試；已知數量才顯示百分比。
- 鏡頭狀態與動畫預覽狀態各自呈現。預覽可動不能自動顯示「Webex 已收到」。
- 「正在輸出」至少須有 helper 就緒及實際送幀回報；送幀逾時應更新畫面狀態。
- 錯誤訊息包含下一步，例如「尚未安裝虛擬鏡頭元件：開啟設定指引」，技術細節另外展開。

## 4. 鍵盤與動畫

awesome-design-systems 已讀 catalog，並查閱 Apple HIG Keyboards／Accessibility 的官方內容。採用完整鍵盤操作、保留系統慣用快捷鍵、少量自訂常用動作與可理解的操作名稱。

- Tab／Shift+Tab 依視覺順序移動，焦點有明顯外框；按鈕具備文字名稱。
- 前景操作與全域快捷鍵使用同一動作處理器。編輯文字時不誤觸單鍵動作。
- 全域快捷鍵可改、可停用，註冊失敗時提示衝突。
- open-design 已讀 design-brief 與 animation-discipline。一般介面狀態回饋以約 150 ms 為起點，尊重減少動態偏好；不把這個時長套成人物動作時長。
- avatar 動畫是核心輸出功能，其動作幅度與節奏由產品規格及樣片驗證。提供可見的預覽暫停／輸出停止操作。
- 狀態文字在減少介面動態時仍能完整傳達結果。

## 5. 參考與採用範圍

1. [awesome-design-md](https://github.com/VoltAgent/awesome-design-md)：已讀技能、catalog、Raycast 資源；採用深色中性面板、字級與間距層級。
2. [awesome-design-systems](https://github.com/alexpate/awesome-design-systems)：已讀技能與 catalog，延伸查閱 [Apple HIG Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards.md) 與 [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)；採用鍵盤與操作辨識原則。
3. [open-design](https://github.com/nexu-io/open-design)：已讀技能、design-brief、animation-discipline；採用先確定用途與狀態、集中樣式變數、控制介面動畫及減少動態支援。

此階段是桌面工具的規格工作，行銷頁版型與手機網站範本不適用。參考資源不改變已確認的 Electron／TypeScript／WebGL 技術方向。
