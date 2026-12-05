# dev.6 驗證紀錄（2026-12-05）

本次範圍為 Windows 安裝用語、CPU/NVIDIA GPU 選擇、按鈕旁的單一進度，以及可理解的安裝失敗與取消。Mac 安裝版、Windows 原生鏡頭安裝／移除／重新啟動與 Webex 不在本輪自動驗證範圍。

## 安裝失敗與回報

使用者截圖中的舊版只顯示安裝未完成；舊 Node 包裝器確實丟棄 Python `failed.code/message`，且沒有持久紀錄，因此無法從該截圖精確還原原始失敗原因。只讀查看發現本次重試會沿用已完成下載，並由 SymPy、OpenCV 繼續前進到人像模型。64 KB 官方 OpenCV Range 測試得到 HTTP 206 與正確範圍；這不證明歷史網路從未中斷，也不把未完成檔案當作根因證據。未停止或修改使用者正在執行的程式及資料。

新版把最後階段、原始原因、分類及有界 stderr 寫入 `data/logs/component-installation-*.json`，主要介面顯示人話的原因與下一步。明確暫時網路或逾時只自動重試一次；完整校驗過的下載可重用。明確拒絕續傳時僅可重置這份 manifest 的該一個一般 partial 檔；不刪未知或私人檔案。校驗、權限與空間錯誤不冒充網路錯誤自動重跑。

安裝前偏好寫入與安裝後 CUDA probe 共用同一次操作的取消訊號，僅停止該次擁有的程序。CUDA probe 的路徑／目錄準備錯誤改為可理解提示，技術原因留診斷。GPU 5.84 GB 的實際進度有獨立上限，不沿用 CPU 5 GiB 限制。

## 介面與設計

使用同一個進度元件，移到目前操作的區域。元件安裝在上方按鈕旁，製作人物時在原人物卡；階段、百分比、計數、已等候時間與取消同組。原始 wheel 名稱只在收合診斷。無可計數的啟動階段使用不定進度。模式切換期間鎖定相關操作。

沿用本對話已實讀的 awesome-design-md／Raycast 層級、awesome-design-systems／Apple及Fluent 真實進度與錯誤回饋，以及 open-design 狀態覆蓋與繁體中文排版；具體規則見 `DESIGN.md`。

## 固定依賴與體積

CPU installer 與 manifest 維持原始 SHA，五個人物 worker 不改。GPU 使用分開的 PyTorch 2.0.1+cu118 CPython 3.11 環境；GPU 清單與小入口隨主程式，共用資產只列一次，不包大型 runtime 或模型。全新 CPU 下載 789,711,373 bytes、安裝後 1,395,437,567 bytes、安裝時預留 2,189,343,244 bytes。全新 GPU 下載 3,284,885,731 bytes、安裝後 5,838,967,820 bytes、安裝時預留 9,128,047,855 bytes，介面在操作前揭露；已核對的共通內容可重用。

## 本機驗證

| 檢查 | 結果與證據 |
| --- | --- |
| Node 全套／TypeScript | 174/174 PASS、tsc PASS；`artifacts/local/acceleration-proof/20261205T040028Z/full-node-tests.log` |
| 安裝與加速 focused | 37/37 PASS，包括逾時有限重試、兩個取消窗口、GPU 5.84 GB 進度與路徑錯誤提示 |
| Python 安裝器 | 23/23 PASS（CPU 及 CUDA 小型受控 fixture） |
| 封裝單元 | 8/8 PASS；首次依賴與模型不打入主程式 |
| 實際 main/preload/renderer 啟動 | 16/16 PASS；`artifacts/local/desktop-start-proof/2026-12-05T04-02-01-822Z/evidence.json` |
| 介面 | 65/65 PASS；`artifacts/local/renderer-import-ui-proof/2026-12-05T03-57-46-219Z/evidence.json`；GPU 下載與推論為 mock |
| SFX 小型交易／版面 | 30/30 PASS；`artifacts/local/bootstrap-installer-proof/20261205T033315Z/evidence.json` |
| SFX 全量工具守衛 | 5/5 PASS；`artifacts/local/bootstrap-full-package-proof/20261205T033329Z-3d2e0e23/evidence.json` |
| 原生管理程式 | 25 小型交易＋11 ACL 檢查，未操作真實系統安裝或移除；`artifacts/local/native-windows/installer-build/20261205-033130-557e18f9/` |

實際 main 測試使用隔離資料，先核對真實硬體建議，再明確選既有 CPU 以驗照片和 AI 附件交接，不安裝大型元件、不操作實體鏡頭／麥克風／Webex；已重用原私人附件，不重複生成或上傳。初次工具失敗與修正後紀錄均保留：原工具只等一次頁面、未展開設定區，以及舊文案判斷，皆已依真實介面修正。

最終 renderer SHA256 `213d0f2bb4ce0863be37d6a479a290a9ccc3166fdd72011df0f9011f24a4c3fb`；之後 main 邊界修正重建的 renderer 相同，65項介面證據仍適用。三張畫面共491,098 bytes，已實際檢視，隔離 profile 已清。

完整安裝檔、真 CUDA 安裝與完整 196 張動態結果仍待同次交付驗證後補入；不以 mock 或小型張量成功宣稱完整人物動態通過。

## 同次追加：ETA、顯卡廠牌、版本與狀態一致性

使用者追加後，進度主時間改為目前階段的 ETA；已用時間移到較小的次要行。實測進度不足時不虛造秒數。ETA七項與AMD/Intel/NVIDIA廠牌辨識整合後全套186/186 PASS，記錄 `artifacts/local/acceleration-proof/eta-vendor-186/full-suite-result.json`；此為程式測試結果，不是完整GPU推論證據。新版介面73/73 PASS（`renderer-import-ui-proof/2026-12-05T04-15-59-964Z`），其後又依使用者要求加入建置標題及安裝訊息一致性，最終版會另行核對。

標題與頁面上方同時顯示版本及12碼production source fingerprint。`dist/build-info.json`記錄完整fingerprint和建置時Git revision，主程式及封裝收據都帶同一identity；不是用會因時間/檔名改變的安裝檔SHA冒充source版本。source未commit的程式變更也會改hash，docs/tests及單純HEAD變動不會混成runtime版號。Native title會阻止HTML把版號撤回。

同一個元件狀態在成功、失敗、取消與重查時同步清除或更新照片區舊訊息；失敗後再成功，不再上方完成、下方尚未完成。取消後不會自動重啟GPU probe，保留完成內容，由下一次明確操作接續。

被這次追加要求取代的04:03候選已保留完整extract/40項搬移及獨立副本證據，兩個大檔393,640,378 bytes逐SHA移除，未當成最終交付。正式最後包仍待本次新版所有檢查完成後列入。

建置標題與狀態同步整合後，完整Node測試188/188 PASS（`artifacts/local/acceleration-proof/final-build-identity-20261205T042548Z/full-node-tests.log`），另外production fingerprint／native title共5項微測試通過。完整最終UI、真main與最後安裝檔會以帶build identity的同一版核對。
