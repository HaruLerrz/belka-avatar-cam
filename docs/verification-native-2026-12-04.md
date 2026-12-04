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
| BelkaAvatarCamCameraSetup.exe | 617984 | `653de420f6db99e10d878ac3899c4ae67072f5abd740eb904b10755ab850b8da` |

完整來源集合與 binary 綁定：`artifacts/local/native-windows/final-source-binding.json`。

完整 19／19：`artifacts/local/native-windows/tests/2026-12-04T12-02-01.866Z/evidence.json`。之後固定安裝位置檢查與最後 DLL 的針對性 3／3 分別見 `final-fixedroot-20261204.json` 及 `tests/2026-12-04T12-18-08.199Z/evidence.json`。最後空白整理保持內部程式碼及行號，DLL `.text` 與前版相同；對照在 `whitespace-final-binary-check.json`。

涵蓋 BVC1 邊界、8 幀有界佇列、錯誤 SID／session、正式 DLL 拒絕開發位置、三尺寸 RGB32／NV12、明確 BT.601／16–235、來源 MFStart／Stop／Shutdown，以及公開 NASA renderer 影格逐位元保留。直接 DLL 測試使用不同 CLSID 的 Test DLL；正式 DLL 沒有執行時繞過開關。

新版安裝程式驗證：`artifacts/local/native-windows/installer-build/20261204-144536-596146da/camera-installer-manifest.json`。已核對 x64、實際 requireAdministrator manifest、恰好兩個正式內嵌 payload、完整性，以及獨立 asInvoker verifier 的 11 項 ACL 測試。驗證程式不含安裝／註冊程式碼。先前 `01544166...` 安裝程式已由使用者完成 UAC 授權，成功安裝同一組 broker／DLL；新版 `653de420...` 只調整完成提示，未再次開啟安裝或修改已安裝元件。固定安裝位置、排他鎖、舊版備份、重新解析點／hardlink／ACL 拒絕另經來源審查。

## 4. Mac 來源與封裝流程

Mac 原生來源維持 SOURCE_ONLY_UNCOMPILED_UNVERIFIED。6 項來源靜態檢查、TypeScript／Python 協定位元組及兩份固定 Electron cache 的 SHA／CRC／CPU／各 14 個 framework symlink 檢查通過。最終紀錄為 `artifacts/local/native-macos-final-static-20261204.log`、`native-macos-final-staging-check-20261204.log`。

獨立來源審查修正 host profile 的 application／team entitlement、成功 enqueue 的新／重複幀統計，並讓 host status 回傳 teamID 供主程式核對。審查紀錄：`artifacts/local/mac-native-source-review-20261204T121423109Z/SOURCE-REVIEW.json`。最後只清除 EOF 多餘空行，重新執行同組檢查。

未執行 Swift／Objective-C++ 編譯、Developer ID 簽章／profiles／公證、system extension 啟用、sandbox role-user 的 Security.framework 授權檢查、OS 接收或 Webex。`tools/stage-native-macos.py` 拒絕把 Windows 上的 source-only 檔案做成可用 Mac App；正式 ZIP 只在 Mac 並通過簽章／公證檢查後產生。

## 5. 待完成的交付門檻

Windows 的管理員安裝、COM 註冊與 FrameServer／LocalService 真正接收已在當晚完成，詳見第 7 節。Webex 依使用者遠端連線時的明確要求暫不測試。元件存在與 broker 發布不能代替接收端證據；自然程度仍需要以片段判斷。Windows 10 fallback 尚未實作，本機候選未經專案 Authenticode 簽章。

Mac 的編譯、簽章／公證、真機與兩種 CPU 的會議接收驗證須在可用 Mac 環境完成。沒有真機的項目不能以 Windows 或靜態測試替代。

## 6. 真正封裝版與下一步

原生 Windows ZIP：`release/belka-avatar-cam-0.1.0-dev.2-native-20261204T122138Z-win32-x64.zip`，192,066,969 bytes，SHA256 `df2a0161d6a07391c4613ef96ce567e640b71cc3c035af7d555b9d3c938b628e`，來源為乾淨 commit `3aae6c52506a887562544f9724faa89f26788df0`。Source snapshot、runtime、三個正式元件與模型都已綁定。

獨立套件稽核35／35：`artifacts/local/native-package-audit/audit-20261204T122514Z.json`。確認官方 Electron 位元組、135 個乾淨來源檔、source maps、內嵌安裝 payload，且未包含測試 DLL、SDK、OBS 或 Python runtime。

直接開啟解壓後的 `.exe`，4／4 通過：`artifacts/local/native-setup-smoke/2026-12-04T12-24-24-639Z/evidence.json`。`app.isPackaged=true`，模型與鏡頭元件存在，內嵌安裝程式通過完整性檢查、安裝按鈕可用，開發環境模擬／OBS 覆寫均被忽略；未安裝時拒絕輸出。這一輪只檢查，沒有執行安裝程式。

`tools/native-os-consumer-smoke.mjs` 已備妥供安裝後測試；目前僅通過語法與唯讀 preflight。真正執行時使用獨立 Edge 測試 context，只允許精確選取 Belka 虛擬鏡頭、audio=false，找不到或有多個 Belka 裝置即拒絕，不回退實體鏡頭。預期保存原生接收影格、8秒影片與 source ACK；實測完成前維持 NOT_RUN。Webex 仍須另驗。

交付入口：`release/START-NATIVE-20261204T122138Z.md`；機器可讀索引：`release/NATIVE-DELIVERY-20261204T122138Z.json`。這個初始候選當時尚待 Windows 管理員授權；之後已完成，實際結果接續記錄於第 7 節。

## 7. Windows 真實接收及本地化修正

2026-12-04 晚間由使用者本人完成 Windows 授權，受保護的 broker 唯讀回報 installed=true、supported=true、protectedInstallLocation=true。安裝檔案實際 SHA 與第 3 節的 broker／DLL 相同。

第一輪接收測試失敗，原因是測試把英文 `Windows Virtual Camera` 當成名稱必要條件；失敗證據完整保留於 `artifacts/local/native-os-consumer/2026-12-04T14-32-13-904Z/evidence.json`，當時未回退到任何實體鏡頭。

修正名稱辨識後，原生系統接收通過：`artifacts/local/native-os-consumer/2026-12-04T14-35-42-403Z/evidence.json`。Windows 實際裝置名稱為 `Belka Avatar Cam (Windows 虛擬攝影機)`；以該裝置的 exact deviceId 請求，且確認 track ID／名稱相符、audio=false／沒有音訊 track。

- 原始封裝 runtime 來源：`3aae6c52506a887562544f9724faa89f26788df0`；接收端 Microsoft Edge 158.0.4370.45。
- 實際影格 640×360，約 7.95 秒的取樣有 167 次 callback、103 個不同影格 hash，非純黑，照片方向與背景已檢視。
- 最後 native 回報新影格170、來源 ACK170、實際發布12.979 FPS，該輪目標13 FPS。
- 實際影格及錄影：同資料夾 `consumer-frame.png`、`consumer-8s.webm`。
- 此證據涵蓋 Windows 攝影機服務及獨立接收端，**不代表 Webex 驗收**。

產品介面與說明已改為選擇名稱以「Belka Avatar Cam」開頭的鏡頭，Windows 後綴依系統語言顯示；內部 probe 的固定英文識別仍嚴格驗證。新的非桌面檢查66／66與型別／建置通過，紀錄為 `artifacts/local/localized-guidance-node-tests-20261204.log`。

使用者後續明確要求暫不做 Webex 測試，因其正在遠端連回電腦；已停止 Webex 及桌面操作。後續只做來源修正、封裝與靜態／非 GUI 檢查，沒有再次啟動會議軟體或影像來源。Mac 編譯、簽章、公證及實機驗證仍維持未完成。

## 8. 本地化新版封裝與暫停範圍

新候選：`release/belka-avatar-cam-0.1.0-dev.2-native-20261204T144743Z-win32-x64.zip`，192,076,378 bytes，SHA256 `b24fdd9942c6a911432be1769b6db2b5eee72b0242745282e355400fd24d7135`，來源為乾淨 commit `406e38153e24ae8312d4c6ca304d21d94b1e3262`。

靜態稽核37／37：`artifacts/local/native-package-audit/audit-20261204T145033Z.json`。137個來源檔、runtime／source maps、模型、原生元件、安裝程式實際內嵌資源與完整性皆核對通過；installer建置時的基底HEAD與封裝的乾淨commit分別記錄，實際sourceFiles SHA與封裝來源一致。

新版已解壓但未開啟 App。broker／DLL與第7節真實接收成功的元件逐位元相同，不必重裝這台電腦的鏡頭。新installer只調整完成提示，沒有再次開啟安裝或更改Program Files／登錄。使用者暫停桌面／Webex測試後，只執行66項非GUI檢查、建置、封裝與靜態稽核。

交付入口：`release/START-NATIVE-20261204T144743Z.md`；完整索引：`release/NATIVE-DELIVERY-20261204T144743Z.json`。Windows原生通路可供本機試用；Webex保留為依使用者要求暫不測試，Mac仍待建置／簽章／真機驗證，不能宣稱跨平台首版已全部驗收。
