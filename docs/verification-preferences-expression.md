# 2026-12-06：偏好保存與小幅待機表情

## 偏好保存

修正重開程式後畫質、質感、緩衝、自訂 FPS、自然眨眼、訊號效果與全域快捷鍵勾選回到預設的問題。新版本在既有資料資料夾寫入有界、版本化的 preferences.json；運算選擇沿用既有儲存，取景沿用人物資料。

小控制窗保存置頂、眼睛跟隨、放開保持模式、控制部位與待機表情。輸出、說話與實際保持姿勢不隨偏好恢復。舊 localStorage 快捷鍵僅在尚無新映射時遷移一次。還原設定不觸發畫質 change，因此不會覆蓋自訂 FPS。

偏好更新依序合併、原子落盤；讀取至多16 KiB。格式錯誤、未知版本、外部變更及寫入失敗保留原檔。關閉時等待已接受的寫入；關閉後拒絕新寫入。取消全域快捷鍵先立即停用本次註冊，再保存下次偏好；失敗會明確區分兩者。

驗證分組，不重複加總：

- 真實小型 Temp 檔案儲存測試8項、實際 main 偏好 handler 3項、受控 worker 的 expression main handler 3項、既有 scene main 18項：同輪32/32通過。後續有界讀取重跑儲存8項通過，屬重跑。
- 實際 main 的延遲寫入退出測試1/1：commit 前不退出；關閉後4條新寫入拒絕；commit 後落盤且只退出一次。
- 隱藏 Electron 的真實 renderer/controller DOM：49/49，含主畫面 reload、小窗銷毀重建、七個輸出欄位、自訂 FPS、全域停用、一次遷移、控制窗選擇及失敗訊息。這組 IPC 是明示記憶體替身，實體落盤由上組驗證。後續僅新增表情 fallback、跨視窗同步與停用快捷鍵寫入失敗的12/12邊界檢查，沒有重跑49項。主畫面與小窗截圖已實際檢視。最後僅針新發現的非同步快速開關競態追加1/1：較早的啟用儲存回覆不能在停用後重新註冊；錄鍵 focus 也使較早請求過期。

本機證據：

- artifacts/local/preferences-proof/2026-12-06T06-16-17-036Z/evidence.json
- artifacts/local/preferences-proof/shutdown-2026-12-06T06-23-00Z/evidence.json
- artifacts/local/preferences-ui-proof/2026-12-06T06-14-04-424Z-ZV8hbl/evidence.json
- artifacts/local/preferences-ui-proof/2026-12-06T06-20-04-930Z-ibRGpZ/evidence.json
- artifacts/local/preferences-ui-proof/2026-12-06T06-28-16-317Z-P9HrFT/evidence.json

## 小幅待機表情

預設保留原照，新增嘴角稍揚、微笑兩級。這是現有模型的表情推論，不宣稱能讓本來微笑的照片還原中性。首次按「準備表情微調」才製作，沿用現有模型；不新增權重下載、不訓練照片，日常選擇直接播放已保存圖集。

每級保留對應的開眼及三個閉眼程度，沿用既有自然眨眼時序。原照一列複用可信 idle 格，兩個新增表情各四次神經推論；同一12格圖集。保留中性、來源、idle、模型與前景處理的綁定，超過既有96 MiB解碼上限時在模型運算前拒絕，不放寬32 MiB壓縮與檔數上限。

轉頭、點頭與說話時先使用原照表情，回待機後恢復所選表情；不將固定微笑臉貼在轉頭或說話臉上。微笑待機不套原照的微頭部姿勢，避免笑容短暫消失。缺少新圖集時保留偏好、實際回原照，介面顯示原照，準備後再沿用偏好。

實際模型證據位於 artifacts/local/expression-motion-proof/actual-public-2026-12-06T06-16-26-639Z/evidence.json。使用有來源收據的公開授權長髮人物 QA，非針對使用者照片調整。既有圖集58,902,400 bytes，新圖集6,571,200 bytes，合計65,473,600 bytes，低於100,663,296 bytes。8次真實模型推論及可信 opaque reference 的嚴格 attach 通過；前景轉換11/11另行驗證（artifacts/local/expression-converter-proof/evidence.json）：strict opaque attach 後轉換、idle PNG 雙向綁定與半透明邊緣、原照列逐RGBA複用。這不代表重製、升級或修改了使用者已安裝的人物。

初期幅度樣片差異太小，保留為未採用候選。核對固定上游官方 smile 控制單位後，以公開QA驗證泛用值0／0.25／0.60；原照仍是預設，沒有個人臉部參數或牙齒貼圖。最終12格（包括眨眼）樣片已實際檢視，嘴角與臉頰可辨但沒有新加大張口；這只驗證小幅表情控制，不代表所有人照片的自然度。

最終公開QA證據：artifacts/local/expression-motion-proof/final-visible-20261206T062436Z/final-evidence.json；兩次張眼推論後確認幅度，再補六次閉眼推論，最終共八次；連同兩批未採用的小幅候選，本輪總計24次本機神經推論。原照四格沿用可信idle，保留先前小幅候選及來源相容性記錄。core／coordinator29/29，native Python33/33與既有Light Python13/13；初次以系統Python跑Light測試缺少cv2，保留該環境失敗，重驗沒有安裝套件。轉換、介面與模型測試各自分組，不重複加總。最終全TypeScript與diff檢查通過。

## 範圍

不操作已安裝程式、照片與模型資料，不測攝影機、麥克風或會議軟體，不加入會議。Mac 封裝與實機／簽章驗收分列；Windows 的控制與模型測試不代替 Mac 實機驗收。所有真人 QA 圖片與大型輸出留在忽略的本機證據，不提交。

## 本機封裝與整理

App：0.1.0-dev.6 · b6491ac9367a；sourceRevision bc6187834c112d5be30f4ecc20f1c43b6c209bdc，128個production來源。後續補交測試／文件不改App來源指紋。

- Windows完整Setup：Belka-Avatar-Cam-0.1.0-dev.6-b6491ac9367a-SetupUI2-win32-x64-Setup.exe，198,535,449 bytes；SHA256 815652eb5ebf115ff3102ea4c9102a19dbc35cfa284063e63ac141e9ae34f90f。安裝介面2沿用；嵌入payload逐336檔驗證通過，不執行安裝。
- Apple Mac候選：belka-avatar-cam-0.1.0-dev.6-b6491ac9367a-macOS-Apple-arm64-candidate.zip，160,656,312 bytes；SHA256 174377bc55ddf06caca272a69d4801afaa34265ae746a4bf6c6cd939bb06bf23。
- Intel Mac候選：belka-avatar-cam-0.1.0-dev.6-b6491ac9367a-macOS-Intel-x64-candidate.zip，165,111,969 bytes；SHA256 dad683121086b9f1d90df4087691b6d434d4ef8b8f45882672e43f277cc94224。

兩Mac包各392entries的CRC／逐檔SHA／MachO架構／14個相對符號連結驗證通過，App來源同Windows。無Mac執行、簽章、公證、Gatekeeper、模型或會議軟體真機驗收；仍是候選，沒有宣稱跨平台正式版完成。

各替換包驗證後刪除對應舊主包，並刪除已驗證嵌入Setup的中間ZIP，保存小收據與原入口。Light沿用，模型、照片、人物、設定與已安裝資料均未修改。退役3個舊主包＋1個本輪中間ZIP；最終release 906,340,564 bytes，與更新前同為約906MB；未以搬移舊二進位檔隱藏用量。

必要的唯讀 python -B tools/check-release.py --json：PASS，issues空、stalePackageBytes=0。入口delivery.json、開始使用.txt、先選平台.txt同步指向當前檔案。完整收據：artifacts/local/release-refresh-b6491ac9367a/result.json、release-check.json。沒有付費CI、API或新模型下載。
