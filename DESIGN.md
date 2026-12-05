# 介面與操作設計

狀態：第一版介面已實作；依本輪實際畫面與操作持續驗證，功能測試不代替一般使用者操作驗收。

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


## 6. 2026-12-05：照片、首次安裝與長任務

主視覺沿用既有 Raycast 深色中性層次、白色下一步操作與系統字型，不引入行銷頁大標、外部字體、React 元件庫或新裝飾。桌面將照片與需要時才出現的 AI 操作放在同一工作區；窄視窗先顯示原照片再放操作。原照不因內容或模型錯誤消失。

每個階段只強調下一個有效動作。照片選入後仍可換圖；側面、表情、去背或白底需要補素材時，顯示現成 AI 指令與附件操作。一般 AI 回傳一張完整 PNG 即可，由程式關聯來源；不用讀懂或編輯 JSON。備份／還原與技術診斷收合，不以「動態包」作一般入口。背景由使用者選定的 AI 依本人照片製作並保存，沒有內建隨機背景輪播。

主程式與首次 AI 元件下載分列；下載前顯示固定清單的實際 bytes、安裝空間及 CPU 耗時說明。明示是現成模型推論，不是訓練使用者照片、不要求 NVIDIA，日常播放沿用結果。只有可計數的 bytes、檔案或畫面才顯示量化進度；其他階段標示等待中、已等候時間與取消。15 秒沒有新回報時補提示，保留照片與重試；不把推估畫成假進度。相關階段清楚標示用途，避免下載百分比被誤當整個安裝已完成。

本輪實際補讀：

- awesome-design-md：技能、catalog、Raycast 分析的色彩角色、字體與表面層級。
- awesome-design-systems：技能與 catalog 的 Apple／Fluent 項目；[Fluent Progress bar](https://fluent2.microsoft.design/components/web/react/core/progressbar/usage)、[Apple Progress indicators](https://developer.apple.com/design/human-interface-guidelines/progress-indicators.md)，採真實可量化進度、固定位置、狀態文字與取消操作，未引入其框架。
- open-design：技能、catalog、Raycast DESIGN／tokens、frontend-design，以及 state-coverage、laws-of-ux、typography-hierarchy、typography。採空白／載入／失敗／可用／邊界狀態、保留輸入、一次一個主要操作與繁中 1.75 內文行高、零負字距。這是工具介面，原型範本及行銷 hero 不適用。

## 7. dev.5 綠色版位置與移除

沿用本對話已讀三份技能與 Raycast／Fluent／Apple／open-design 參照。資料位置選擇使用系統熟悉的路徑欄位與瀏覽，不新增自製檔案瀏覽器；捷徑預設不勾，一個主要「解壓縮」動作。實際完整路徑可讀、可複製，繁中說明不與操作爭搶層級。程式內將位置與移除放在收合區，長路徑可換行；模型與照片跟隨程式，Windows 鏡頭例外明確說明。這次不需要新品牌、外部字型或框架。

## 8. dev.6 安裝措辭、裝置與進度

對外一律稱安裝、安裝資料夾及移除，不再以綠色版稱呼目前版本；內部資料標記保持相容。沿用先前讀取的三組參考：awesome-design-md 的 Raycast 資訊層級、awesome-design-systems 所引 Apple／Fluent 的進度與錯誤回饋、open-design 的狀態覆蓋與繁體中文排版。

相容 NVIDIA 建議 GPU，CPU 是可見的較慢選項；選擇前顯示各自完整下載量及尖峰磁碟需求。人物卡顯示目前裝置與更換入口，沿用唯一選單。切換、安裝、製作或輸出時鎖定相關操作。

只使用一組進度，跟隨目前操作出現在元件區、照片區或人物卡；階段、實際計數、已等候時間與取消在同組。技術套件檔名只在診斷中，不在主要流程重複顯示。無法計算的 CUDA 啟動等階段維持不定進度，不把 0/1 當成 MB。安裝失敗直接提供失敗步驟、可理解原因與重試方式，保留有界診斷紀錄。

## 9. 剩餘時間與顯卡辨識

主要時間資訊改為「此階段預估剩餘」，已用時間只留在較小的次要行。下載／安裝依至少兩秒的實際增量估速，人物製作使用 worker 回報的剩餘秒數；沒有足夠資料時顯示「正在估算剩餘時間」。階段、總量改變、倒退或快取沿用會重設估速。十五秒沒有回報或估算到期仍未完成，就重新估算，避免假倒數到零。

Windows 辨識 NVIDIA／AMD／Intel，包括內顯加獨顯。NVIDIA 是否可用仍以可信驅動工具、架構、VRAM及真CUDA測試為準。本版 AMD／Intel 無加速後端，須在原人物卡與運算方式處明說使用較慢CPU；不可稱沒有GPU，也不下載NVIDIA元件冒充支援。

## 10. 可辨識的版本與一致安裝狀態

原生標題、document.title與頁面版本badge共用「Belka Avatar Cam 版本 · 12碼建置hash」。hash來自實際production source內容，與Git revision分開記錄，能識別尚未commit的程式內容；HTML不得把原生版號覆蓋成無版本名稱。封裝收據帶同一份build identity。

安裝成功時同時更新元件區、照片workflow與人物卡的失敗訊息，依有無照片、AI整理或已完成預覽給下一步。取消與失敗的舊文字不能留到後續成功；取消後不主動重新啟動GPU檢查。

## 11. 手動說話

第五個控制為「開始說話／停止說話」，數字5；4或其他動作也停止並經共用閉嘴錨點銜接。按鈕明確顯示目前模式及aria-pressed，說明採預生成嘴型、手動切換，沒有音訊同步。一般照片流程自動準備原四段與說話；說話準備為第二階段，沿用同模型，不增加依賴下載。舊人物用「補上說話動態」重分析原圖，像素SHA與尺寸一致時只補說話，保留原四圖集。

預覽與輸出使用同一speakingSince，在第一draw前套用；輸出重開的epoch及說話狀態同一IPC更新。原四快捷鍵保留，新增5若已占用則選安全候選，不覆蓋使用者自訂鍵。
