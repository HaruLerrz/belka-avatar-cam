# 2026-12-04 原生鏡頭候選驗證

## 1. 版本與決策

`0.1.0-dev.2` 預設採 Belka 自有 Windows MF／Mac Camera Extension，取消一般使用者的 OBS 安裝依賴。照片、AI 工作包與動作流程沿用既有核心。舊 `dev.1` 套件與 RAW 失敗／通過證據保留，不能當作新原生路徑已驗收。

來源位於 `C:/GitHub/belka-avatar-cam`。Windows 本機為 Windows 11 Pro build 26300、Intel i7-10875H、x64；使用 VS2022、SDK 10.0.26100.0、Release /MT。Mac 在此環境沒有 SDK、簽章身分或真機。

## 2. 桌面與資料流程

- TypeScript 檢查通過；Node 65／65，原始紀錄 `artifacts/local/native-final-node-tests-20261204.log`。
- 最終 desktop runtime 的照片／鍵盤／送幀／最小化／停止重啟／版面 12／12：`artifacts/local/desktop-smoke/run-2026-12-04T12-17-01-653Z/evidence.json`。送幀明列 simulated，沒有 OS 鏡頭或 Webex 接收主張。
- 正式程序管理器接真實 C++ broker 的 13／7 FPS、100／0 ms、停止重啟及未安裝拒絕：`artifacts/local/native-supervisor-smoke/2026-12-04T12-10-04-713Z/evidence.json`。模擬輸出仍標示 simulated；未安裝拒絕發生在 MFCreate 前。
- 原生設定實際 Electron 檢查：`artifacts/local/native-setup-smoke/2026-12-04T12-13-13-607Z/evidence.json`。預設 native-mf、沒有 OBS 下載 API／按鈕，缺少註冊時不建立輸出視窗或假報送幀。

## 3. Windows 原生元件

| 元件 | bytes | SHA256 |
| --- | --- | --- |
| BelkaAvatarCamBroker.exe | 339968 | `0faa451a506c90ca5c724dd24dd079bb607f3533327315b19f1ee93bcd8faf2c` |
| BelkaAvatarCamSource.dll | 250368 | `722550154272e76c7646eb036754df2d050b993666abb89f6c2b8858d7f2ee36` |
| BelkaAvatarCamCameraSetup.exe | 617984 | `01544166a9a36608b3f14d82fbd952345ef6884bc21e3b5e849641d112888a0a` |

完整來源集合與 binary 綁定：`artifacts/local/native-windows/final-source-binding.json`。

完整 19／19：`artifacts/local/native-windows/tests/2026-12-04T12-02-01.866Z/evidence.json`。之後固定安裝位置檢查與最後 DLL 的針對性 3／3 分別見 `final-fixedroot-20261204.json` 及 `tests/2026-12-04T12-18-08.199Z/evidence.json`。最後空白整理保持內部程式碼及行號，DLL `.text` 與前版相同；對照在 `whitespace-final-binary-check.json`。

涵蓋 BVC1 邊界、8 幀有界佇列、錯誤 SID／session、正式 DLL 拒絕開發位置、三尺寸 RGB32／NV12、明確 BT.601／16–235、來源 MFStart／Stop／Shutdown，以及公開 NASA renderer 影格逐位元保留。直接 DLL 測試使用不同 CLSID 的 Test DLL；正式 DLL 沒有執行時繞過開關。

安裝程式驗證：`artifacts/local/native-windows/installer-build/20261204-121836-72667eb2/camera-installer-manifest.json`。已核對 x64、實際 requireAdministrator manifest、恰好兩個正式內嵌 payload、完整性，以及獨立 asInvoker verifier 的 11 項 ACL 測試。驗證程式不含安裝／註冊程式碼；正式安裝程式尚未執行。固定安裝位置、排他鎖、舊版備份、重新解析點／hardlink／ACL 拒絕另經來源審查。

## 4. Mac 來源與封裝流程

Mac 原生來源維持 SOURCE_ONLY_UNCOMPILED_UNVERIFIED。6 項來源靜態檢查、TypeScript／Python 協定位元組及兩份固定 Electron cache 的 SHA／CRC／CPU／各 14 個 framework symlink 檢查通過。最終紀錄為 `artifacts/local/native-macos-final-static-20261204.log`、`native-macos-final-staging-check-20261204.log`。

獨立來源審查修正 host profile 的 application／team entitlement、成功 enqueue 的新／重複幀統計，並讓 host status 回傳 teamID 供主程式核對。審查紀錄：`artifacts/local/mac-native-source-review-20261204T121423109Z/SOURCE-REVIEW.json`。最後只清除 EOF 多餘空行，重新執行同組檢查。

未執行 Swift／Objective-C++ 編譯、Developer ID 簽章／profiles／公證、system extension 啟用、sandbox role-user 的 Security.framework 授權檢查、OS 接收或 Webex。`tools/stage-native-macos.py` 拒絕把 Windows 上的 source-only 檔案做成可用 Mac App；正式 ZIP 只在 Mac 並通過簽章／公證檢查後產生。

## 5. 待完成的交付門檻

Windows 的管理員安裝、COM 註冊、FrameServer／LocalService 真正啟用與 Webex 擷取仍需另留實測證據。元件存在與 broker 發布不等於接收端顯示；自然程度也需要以實際片段判斷。Windows 10 fallback 尚未實作。本機候選未經專案 Authenticode 簽章。

Mac 的編譯、簽章／公證、真機與兩種 CPU 的會議接收驗證須在可用 Mac 環境完成。沒有真機的項目不能以 Windows 或靜態測試替代。
