# 2026-12-04 第一版施工驗證

## 1. 來源與交付狀態

專案資料夾為 C:\GitHub\belka-avatar-cam，沿用 PR #1 的 docs/initial-spec-and-work-order 分支。原始規格起點 eea5c27261dbc1441f573ccad5f1f1e10aa85fe8。程式、照片品質、封裝、原生鏡頭與會議軟體分別驗證；本文件的通過狀態僅適用於列明的層級。

App 版本 0.1.0-dev.1；Electron 45.6.1；建置使用 Node.js 24.22.3。Windows x64 本機執行，離屏 probe 回報作業系統 Microsoft Windows NT 10.0.26300.0。隨包 Python 3.11.18、NumPy 2.2.6、pyvirtualcam 0.15.0；實際 OS 鏡頭元件及會議軟體版本尚待完成設定後記錄。

## 2. 靜態與邏輯

| 檢查 | 結果 | 足以支持的範圍 |
| --- | --- | --- |
| TypeScript 嚴格檢查 | 通過 | main／preload／renderer／共用套件的型別 |
| Node 測試 | 60/60 通過 | 來源契約、生成結果、ZIP 邊界、幾何相似變換、動作時間、影格及程序生命週期 |
| 隨包 Python 測試 | 11/11 通過 | 分段影格、佇列／緩衝、回執、EOF／啟停／錯誤清理 |
| 建置 | 通過 | 本機 Electron main、隔離 preload、renderer 與本機 WASM |

生成結果 Schema 通過只代表規劃或檔案關聯符合契約。原始 canonical PNG、hash 與尺寸另行核對；生成圖可保留工具原生解析度，受限解碼後進入程式的尺寸整理與幾何對齊。人像與背景需使用相同實際畫布。閉眼圖需另外通過人臉、錨點及閉合判定。

## 3. 真實照片與 AI 素材

NASA 官方公開照片實際經本機 Face Landmarker IMAGE mode、SelfieMulticlass 及 mesh-avatar WebGL。canonical 763×960、偵測一張臉、人物覆蓋率約 0.407；點頭的遮罩內有 15,796 個變更像素，遮罩外為 0。

60 秒真人照片實錄位於 artifacts/local/photo-proof/idle-and-actions-60s.webm；本 session 抽選 10 FPS、seed 989997695，實錄 60.022 秒、599 次更新。自然程度仍由實際片段評估；近似眼皮柔軟、張嘴停用及小幅動作限制保留。

內建 imagegen 兩次以同一公開來源生成閉眼圖，實際皆為 1117×1408，且其他細節重繪。RAW 與兩份完整提示詞原樣保存在 artifacts/local/ai-workflow-fixture/，PROVENANCE-RAW.json 記錄工具模式、來源與檔案雜湊。這項失敗促成 app 內的自動尺寸處理；沒有外部縮圖來冒充原始生成工具遵守尺寸。

真正 RAW V1 已由本機五錨點相似變換對齊為精確 763×960：scale 0.6728776、rotation -0.1403°、RMSE 2.2865 px、最大錨點誤差 3.2250 px。結果只保留眼區羽化補片：眼區內 1,669 個變更像素、眼區外為 0。未閉眼原圖拒收 closed-eyes-not-closed，空白生成圖拒收 face-count。

證據：

- artifacts/local/photo-proof/diagnostics.json 與 SOURCE.json
- artifacts/local/ai-workflow-fixture/PROVENANCE-RAW.json、prompt-v1.txt、prompt-v2.txt
- artifacts/local/generated-alignment-proof/evidence.json、aligned-eyes.png、closed-composite.png、eyes-before-after.png

幾何對齊及只改眼區均不能證明人物身份與自然程度；程式要求預覽確認。外部平台由使用者主動傳送照片，app 不自動上傳。

實際 RAW AI 圖片亦完成 app 內的 ZIP 拖入、自動整理／對齊與群組檔案復原；1117×1408 的原生圖在 app 內整理為 762×960，再對齊到原 canonical 763×960，RMSE 約 2.317 px。保存的眼區補片只有 1,815 個非零 alpha 像素，眼區外 alpha 為 0；背景與 canonical hash 不變。結果 JSON 由 AI 助理依程式的固定來源模板整理，未宣稱純 imagegen 工具會輸出 JSON。

FINAL C 延續 6/6 通過：artifacts/local/ai-workflow-fixture/c-continuation-2026-12-04T10-37-06-329Z/evidence.json。包括未閉眼負例、可用預覽、實際非同步剪貼簿修正指令、真正 RAW 群組復原、R5 原生匯出與程序退出。工作包實際有 10 個檔案、3 個唯讀區域與兩個原尺寸遮罩，檔案／來源／manifest 雜湊核對通過。10 秒實際 canvas WebM 已解碼 146 幀；它是 software 圖片預覽證據。

整合索引：artifacts/local/ai-workflow-fixture/DELIVERY-AI-WORKFLOW-v1.json。提示詞、RAW、公開範例結果 ZIP 與原生匯出工作包都在該目錄，沒有私人照片或外部手動縮圖。

## 4. 完整桌面流程

FINAL C：artifacts/local/desktop-smoke/run-2026-12-04T10-38-23-241Z/evidence.json，12/12 通過。前後建置位元組相同：

- main.cjs：84fc16a4c373d6fb3f1fe296fa14360324dd89ea1d3019f7863c1cd1c93e91b3
- preload.cjs：5281b853ad675424f6ec2cedfcae50e8ce979f9d88083b05341501b3619cf6d4
- renderer.js：2dc5835c54aabaa389d415a77a336d418979b8b7fa693cb7a1f49e0c11838ed7

驗證涵蓋實際照片選取／準備、前景動作、主視窗最小化、模擬第一幀與後續回執、停止與新 session 重啟、啟動中取消、helper PID 及 handle 清理、720 px／200% 文字、單行動作按鈕及可見焦點。兩次 session 分別抽選 13／22 FPS；最小化後送幀 129→142，實際送幀約 12.91 FPS，新輸入幀持續增加。helper 38064／51680 均退出；無未捕捉 renderer 錯誤。保留兩筆上游 TFLite 的 Created TensorFlow Lite XNNPACK delegate for CPU INFO 訊息，沒有當成產品失敗或刪除原始資料。

本輪鏡頭層級為 simulated。實際送入 OBS 或由會議軟體接收尚待另行驗證。

## 5. 官方元件安裝引導

FINAL B：artifacts/local/obs-setup-smoke/run-2026-12-04T10-19-43-101Z/evidence.json，6/6 通過，與上述同一建置綁定。

實際 Electron main-process IPC 核對固定 OBS 33.0.3 Windows x64 官方安裝檔 SHA-256 與 Windows Authenticode，發行者 OBS Project, LLC；快取下載入口回傳 ready，UI 安裝按鈕已啟用。測試沒有開啟安裝程式或操作系統授權，app 正常退出。Mac 原生簽章核對路徑仍待 Mac 實機驗證。

早前真正 Windows helper probe：artifacts/local/packaging/native-obs-probe-20261204.json。原生依賴可載入，但 OBS 虛擬鏡頭裝置不存在，回報 camera_unavailable、零送幀。已請使用者完成官方安裝；此狀態不標成鏡頭通過。

## 6. 保留的失敗

保留原始資料，不以重跑覆蓋：

- Node 18 不符合 Electron 45 安裝器要求。
- detached runtime canvas 被調為零尺寸。
- 未處理 DPR 的 runtime 合成導致五官錯位。
- Windows 無框離屏多出 2 px，造成第一幀遭尺寸驗證拒收；獨立 probe 後以 thickFrame:false 修正為精確 640×360。
- 隱藏視窗的測試 RAF／截圖等待、測試時建置變動等原始 QA 失敗，與產品錯誤分開。
- 舊 dist 缺 PowerShell 模組路徑整理，導致官方簽章查詢失敗；修正後另作同建置的真實原生驗證。
- AI 工具兩次未遵守精確原圖尺寸，RAW 保留；由 app 自動對齊取代使用者手動處理。

## 7. 三平台封裝與剩餘驗收

Windows x64、Mac arm64、Mac x64 的 19 個來源輸入已固定大小及 SHA-256。Electron／Python／pyvirtualcam 架構預檢通過；Mac Electron 最低系統 13.0，原始框架符號連結保留。套件帶獨立 Python、模型、來源與授權；封裝結果另附版本檔名、雜湊、SOURCE-CODE.zip 與收據。

結構與來源驗證完成後，仍需：

1. Windows 原生 OBS 送幀及會議軟體接收、前景快捷鍵與停止／重啟。
2. Mac 套件簽章／公證、arm64／x64 真機啟動、OBS Camera Extension、會議軟體接收與前景控制。
3. 真人樣片自然度，以及使用者本人照片的預覽驗收。

目前沒有 Mac 實機；相關項目維持待驗證。第一版可供同學使用的完成判準保持原工單要求，沒有以模擬通過或封裝檔存在代替。


## 8. 封裝結果與已知限制

三平台 ZIP 已由乾淨 runtime commit 4c1d8a1033c47309ed62a634fc4d734510f30b8b 產出，版本檔名時間為 20261204T104320Z。三包共用同一份 SOURCE-CODE.zip（SHA-256 6b4ca3970142384d8d2d62c00bc947551d7b583467280a11a4fdddb4080986c3），四個執行檔與 FINAL C QA 位元組相同。原始碼與 Git 的比較明確處理 checkout 的 CRLF／LF 正規化；沒有忽略程式差異。

Windows ZIP 235,060,961 bytes；Mac arm64 199,847,797 bytes；Mac x64 211,054,700 bytes。兩個 Mac 包各保留 24 個框架及 Python 符號連結、最低 macOS 13.0。完整雜湊與逐包收據位於 release/PACKAGED-QA-20261204T104320Z.json 與 BUILD-BINDING-20261204T104320Z.json。

真正解壓後的 Windows EXE（app.isPackaged=true）原生檢查 9/9 通過：套件資源、兩個固定模型實際回傳的大小與 SHA、隨包 Python／NumPy／pyvirtualcam、官方安裝檔及 UI 簽章橋接、預期的缺裝置錯誤及程序釋放。實機為 Windows 11 Pro 10.0.26300／Intel i7-10875H／x64。原生 helper 回報 camera_unavailable、零送幀；沒有宣稱 OBS 或會議軟體接收通過。完整證據在 artifacts/local/packaged-smoke/20261204T104320Z/qa-2026-12-04T10-51-52-352Z/evidence.json。

已知介面限制：若在輸出中手動重新載入主視窗，快取人物就緒到下一次 helper 回報之間，按鈕可能短暫顯示開始；本機實測約 331–887 ms。此時主程序會拒絕重複啟動，原 helper 仍持續送幀，下一筆回報恢復停止按鈕；沒有第二個 helper 或殘留程序。證據在 artifacts/local/reload-probe/C-issue-evidence.json。一般開始、停止、最小化及啟動中取消均已另行通過。

以上套件仍是驗收候選。Windows 的真實鏡頭／會議軟體、Mac 簽章／公證／原生實機／會議軟體、以及真人自然程度與本人照片驗收均保留待完成。封裝 runtime commit 與後續文件 tip 分別記錄，文件更新沒有改動已驗證的程式位元組。
