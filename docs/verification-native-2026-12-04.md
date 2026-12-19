# 2026-12-04 原生鏡頭候選驗證

## 1. 版本與決策

`0.1.0-dev.2` 預設採 Belka 自有 Windows MF／Mac Camera Extension，取消一般使用者的 OBS 安裝依賴。照片、AI 工作包與動作流程沿用既有核心。舊 `dev.1` 套件與 RAW 失敗／通過證據保留，不能當作新原生路徑已驗收。

來源位於 `C:/GitHub/belka-avatar-cam`。Windows 本機為 Windows 11 Pro build 26300、Intel i7-10875H、x64；使用 VS2022、SDK 10.0.26100.0、Release /MT。Mac 在此環境沒有 SDK、簽章身分或真機。

## 2. 桌面與資料流程

- TypeScript 檢查通過；Node 65／65，原始紀錄 `artifacts/local/native-final-node-tests-20261204.log`。
- 最終 desktop runtime 的照片／鍵盤／送幀／最小化／停止重啟／版面 12／12：`artifacts/local/desktop-smoke/run-2026-12-04T12-17-01-653Z/evidence.json`。送幀明列 simulated，沒有 OS 鏡頭或會議軟體接收主張。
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

未執行 Swift／Objective-C++ 編譯、Developer ID 簽章／profiles／公證、system extension 啟用、sandbox role-user 的 Security.framework 授權檢查、OS 接收或會議軟體。`tools/stage-native-macos.py` 拒絕把 Windows 上的 source-only 檔案做成可用 Mac App；正式 ZIP 只在 Mac 並通過簽章／公證檢查後產生。

## 5. 待完成的交付門檻

Windows 的管理員安裝、COM 註冊與 FrameServer／LocalService 真正接收已在當晚完成，詳見第 7 節。會議軟體依使用者遠端連線時的明確要求暫不測試。元件存在與 broker 發布不能代替接收端證據；自然程度仍需要以片段判斷。Windows 10 fallback 尚未實作，本機候選未經專案 Authenticode 簽章。

Mac 的編譯、簽章／公證、真機與兩種 CPU 的會議接收驗證須在可用 Mac 環境完成。沒有真機的項目不能以 Windows 或靜態測試替代。

## 6. 真正封裝版與下一步

原生 Windows ZIP：`release/belka-avatar-cam-0.1.0-dev.2-native-20261204T122138Z-win32-x64.zip`，192,066,969 bytes，SHA256 `df2a0161d6a07391c4613ef96ce567e640b71cc3c035af7d555b9d3c938b628e`，來源為乾淨 commit `3aae6c52506a887562544f9724faa89f26788df0`。Source snapshot、runtime、三個正式元件與模型都已綁定。

獨立套件稽核35／35：`artifacts/local/native-package-audit/audit-20261204T122514Z.json`。確認官方 Electron 位元組、135 個乾淨來源檔、source maps、內嵌安裝 payload，且未包含測試 DLL、SDK、OBS 或 Python runtime。

直接開啟解壓後的 `.exe`，4／4 通過：`artifacts/local/native-setup-smoke/2026-12-04T12-24-24-639Z/evidence.json`。`app.isPackaged=true`，模型與鏡頭元件存在，內嵌安裝程式通過完整性檢查、安裝按鈕可用，開發環境模擬／OBS 覆寫均被忽略；未安裝時拒絕輸出。這一輪只檢查，沒有執行安裝程式。

`tools/native-os-consumer-smoke.mjs` 已備妥供安裝後測試；目前僅通過語法與唯讀 preflight。真正執行時使用獨立 Edge 測試 context，只允許精確選取 Belka 虛擬鏡頭、audio=false，找不到或有多個 Belka 裝置即拒絕，不回退實體鏡頭。預期保存原生接收影格、8秒影片與 source ACK；實測完成前維持 NOT_RUN。會議軟體仍須另驗。

交付入口：`release/START-NATIVE-20261204T122138Z.md`；機器可讀索引：`release/NATIVE-DELIVERY-20261204T122138Z.json`。這個初始候選當時尚待 Windows 管理員授權；之後已完成，實際結果接續記錄於第 7 節。

## 7. Windows 真實接收及本地化修正

2026-12-04 晚間由使用者本人完成 Windows 授權，受保護的 broker 唯讀回報 installed=true、supported=true、protectedInstallLocation=true。安裝檔案實際 SHA 與第 3 節的 broker／DLL 相同。

第一輪接收測試失敗，原因是測試把英文 `Windows Virtual Camera` 當成名稱必要條件；失敗證據完整保留於 `artifacts/local/native-os-consumer/2026-12-04T14-32-13-904Z/evidence.json`，當時未回退到任何實體鏡頭。

修正名稱辨識後，原生系統接收通過：`artifacts/local/native-os-consumer/2026-12-04T14-35-42-403Z/evidence.json`。Windows 實際裝置名稱為 `Belka Avatar Cam (Windows 虛擬攝影機)`；以該裝置的 exact deviceId 請求，且確認 track ID／名稱相符、audio=false／沒有音訊 track。

- 原始封裝 runtime 來源：`3aae6c52506a887562544f9724faa89f26788df0`；接收端 Microsoft Edge 158.0.4370.45。
- 實際影格 640×360，約 7.95 秒的取樣有 167 次 callback、103 個不同影格 hash，非純黑，照片方向與背景已檢視。
- 最後 native 回報新影格170、來源 ACK170、實際發布12.979 FPS，該輪目標13 FPS。
- 實際影格及錄影：同資料夾 `consumer-frame.png`、`consumer-8s.webm`。
- 此證據涵蓋 Windows 攝影機服務及獨立接收端，**不代表會議軟體驗收**。

產品介面與說明已改為選擇名稱以「Belka Avatar Cam」開頭的鏡頭，Windows 後綴依系統語言顯示；內部 probe 的固定英文識別仍嚴格驗證。新的非桌面檢查66／66與型別／建置通過，紀錄為 `artifacts/local/localized-guidance-node-tests-20261204.log`。

使用者後續明確要求暫不做會議軟體測試，因其正在遠端連回電腦；已停止會議軟體及桌面操作。後續只做來源修正、封裝與靜態／非 GUI 檢查，沒有再次啟動會議軟體或影像來源。Mac 編譯、簽章、公證及實機驗證仍維持未完成。

## 8. 本地化新版封裝與暫停範圍

新候選：`release/belka-avatar-cam-0.1.0-dev.2-native-20261204T144743Z-win32-x64.zip`，192,076,378 bytes，SHA256 `b24fdd9942c6a911432be1769b6db2b5eee72b0242745282e355400fd24d7135`，來源為乾淨 commit `406e38153e24ae8312d4c6ca304d21d94b1e3262`。

靜態稽核37／37：`artifacts/local/native-package-audit/audit-20261204T145033Z.json`。137個來源檔、runtime／source maps、模型、原生元件、安裝程式實際內嵌資源與完整性皆核對通過；installer建置時的基底HEAD與封裝的乾淨commit分別記錄，實際sourceFiles SHA與封裝來源一致。

新版已解壓但未開啟 App。broker／DLL與第7節真實接收成功的元件逐位元相同，不必重裝這台電腦的鏡頭。新installer只調整完成提示，沒有再次開啟安裝或更改Program Files／登錄。使用者暫停桌面／會議軟體測試後，只執行66項非GUI檢查、建置、封裝與靜態稽核。

交付入口：`release/START-NATIVE-20261204T144743Z.md`；完整索引：`release/NATIVE-DELIVERY-20261204T144743Z.json`。Windows原生通路可供本機試用；會議軟體保留為依使用者要求暫不測試，Mac仍待建置／簽章／真機驗證，不能宣稱跨平台首版已全部驗收。

## 9. 恢復會議軟體預覽後的人像品質退件（2026-12-05）

使用者回到電腦前，明確批准恢復會議軟體的本機視訊設定預覽，未加入會議。使用者選取 Belka 鏡頭並回報看到 NASA 測試人像；當時 source ACK 持續增加。這只證明原生鏡頭能被會議軟體選取及接收，**人像品質未通過**。

- 使用者觀察：解析度過高且不自然、更新率過高、人像沒有足夠可見的動態，來源笑容有恐怖谷感。
- 課堂表情要求：閉嘴、嘴角平直、自然放鬆；移除微笑動作，既有帶笑 NASA 素材不再作為候選預覽。只有取消控制或把嘴部參數歸零，不能改變照片內已有的笑容。
- 該次預覽程序及停止紀錄：`artifacts/local/native-preview/2026-12-04T16-29-41-006Z/evidence.json`。使用者以實體 Escape 停止桌面控制後，已停止本專案的鏡頭持有程序；後續不再操作桌面、會議軟體或任何攝影機。
- 舊像素差異、影格 hash 與送幀統計不構成點頭、視線、眨眼或呼吸的可見效果驗收。既有 interior-mask 合成不能移動頭髮及頭部輪廓，因此需以新的真實動態片段驗證替代方向。
- 正在修正的原始碼將預設更新率改為 320×180／4–8 FPS，保留每次開始獨立抽選；舊封裝及上述預覽仍使用 640×360／13 FPS，不包含這些修正。

目前整體首版仍未可交付同學：Windows 通路已有實測，人像動畫退件；Mac 仍未完成原生編譯、簽章、公證及真機驗收。新的離線人像 proof 只供研發檢視，不能作為已完成的產品或跨平台安裝包。

## 10. 中性真人動態與短眨眼候選（2026-12-05，尚非完整交付）

使用合法公開中性、閉嘴照片 Pexels 8499301，MediaPipe canonical PNG SHA256 為 `289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f`。本機核心繞開 InsightFace／stock Cropper／203 landmark；CPU 8 個實際語意影格成功，RTX 2080 GPU 生成完整 16 秒／6 FPS 試作。實際點頭、注視及閉眼影格已檢視，不使用像素 hash 差異代替動作語意。

使用者退回其中 500／333 ms 左右的閉眼停留效果。A/B 另製短試作：總 250 ms、12 FPS 最多一格全閉眼、下一格半開，使用者回覆「好多了」。這是相對改善回饋，尚不是完整 App、所有照片或會議軟體品質驗收。新候選採 recipe `lp-neutral-bank-v2b`，低 FPS 正常取樣可漏掉部分眨眼，不延長閉眼以保證每次被拍到。

- 完整舊研發 proof：`artifacts/local/neutral-motion-proof/render-gpu-v2-20261204T171929Z/`，保留使用者眨眼退件紀錄。
- 短試作：`artifacts/local/neutral-motion-proof/blink-AB-20261204T173501Z/B-short-blink/`。
- 新工作包：`artifacts/local/neutral-motion-proof/bank-short-b-20261204T174532Z/motion-short-b.zip`，8,351,099 bytes，SHA256 `521fd9eaafec9ccf27f6f1d0db6d86fc2ad1d2e0740b23af15c96c58466d280a`。
- 舊 no-blink 包的實際 Electron 原生 PNG 解碼／TS parser／播放器驗證通過：`artifacts/local/motion-bank-validation/20261204T174042Z/evidence.json`；新 short-B manifest／idle 已另通過 `artifacts/local/motion-bank-validation/20261204T180119Z-short-b/evidence.json`，實際像素僅四格改變，其他來源與圖集 SHA 不變。
- 新版來源整合 Node 102／102 通過：`artifacts/local/neutral-integration-tests-20261204T173846Z.log`；型別與建置通過。沒有因此宣稱完整 GUI／OS 接收／會議軟體通過。
- 獨立 CPU runtime 實際神經一幀及 12,543 檔驗證通過：`artifacts/local/motion-runtime-proof/20261204T175324Z/CPU-PROOF.json`、`STAGE-VERIFICATION.json`。Python 3.11.18、CPU PyTorch 2.14.1，CUDA build=null；約 29 秒包含該次載模、來源快取與一幀生成，不能當作完整動態包生成時間。

使用者後續要求零額外付款；遠端 Mac CI 保留草稿 PR #2，未合併、未 dispatch、未因本次檢查產生費用。Mac 仍缺可用編譯／簽章／真機資源，不能用此 Windows 候選替代。


隔離 renderer 最終 280／280：`artifacts/local/neutral-motion-proof/renderer-final-20261204T180741Z/evidence.json`。實際 renderer SHA256 `a761e7beb66fb535d2e421b7c8a3dcbd36773f6b89cc209934f90b2f281b69d7`；包含 258 個 canvas 實際像素樣本、四動作、4／8 FPS 等時、epoch 同步及匯出按鈕到 mock bridge。建立的是隱藏測試頁，沒有載入產品 main，沒有操作桌面、真實鏡頭或會議軟體；AdGuard 注入的四次外連與 background-sync 權限均被拒絕，原失敗斷言紀錄保留。實際主程序與真實排程吞吐仍需另驗。

CPU 封裝函式已通過 12,543 檔實際驗證與獨立來源審查；7 項小型邊界 fixture 修正後通過（原 GPU DLL 漏拒失敗保留）。匯出改為同目錄暫存完成後再取代，退出等待持久化及匯出，重複 quit 不繞過清理；取消／來源修復操作均綁定目前照片，原始照片與歷史素材保留。

## 11. dev.3 Windows 真正封裝候選與待恢復的鏡頭檢查

乾淨 worktree 來源為 `561b24fc5cf6269e30374bfcb02d1f4c15d9ad61`；型別、102 項 Node、建置重跑通過。因 node_modules junction 的 esbuild 註解路徑及 CRLF，clean renderer bytes 與原 ROOT build 不同，已實際重驗，不假設 byte 等價：`478046ff76da260c9ee1ce8108cd5ac5c51b13224b7a9a5dca1135fa5643b649`，280／280 通過。證據 `.cache/deliver-dev3-561b24f/artifacts/local/neutral-motion-proof/renderer-final-20261204T183932Z/evidence.json`。

ZIP：`release/belka-avatar-cam-0.1.0-dev.3-native-20261204T184138Z-win32-x64.zip`，938,405,536 bytes，SHA256 `61ae4fc3cd332d27a6cee1d35f57b8f825f7ca59805c0050b86d3664c27c1cf8`，完整解壓 1,824,623,368 bytes。來源 snapshot SHA `e625fc6e9db26bb2d550386d662ad5023b3f2a7db7606b4aa200a22b2e216897`，包含 172 檔來源，沒有私人照片／模型二進位；實際 source bytes 對 clean working tree 相符，依 Git attributes 換行正規化後亦對 commit OID 相符。

獨立 ZIP 稽核通過、0 failures：`artifacts/local/windows-zip-audit/audit-20261204T184845Z/evidence.json`。12,543 runtime 檔、五 worker、全部 dist、固定原生元件、官方 Electron／模型／授權均核對；沒有 OBS、pyvirtualcam 或 CUDA DLL。稽核未執行 App／installer／鏡頭。原 ZIP 內舊英文 camera 後綴指引差異已記為已知限制，實際選擇仍以前綴「Belka Avatar Cam」及 GUI 為準；外部說明 `release/START-DEV3-20261204T184138Z.md` 已對齊。

候選已全新解壓至 `.cache/v3-review/`，未因此啟動 App。`tools/native-motion-consumer-proof.mjs` 已準備真 short-B clips profile，未預填 neutralAnalysis，以便真正啟動後重新分析來源。預設／`--preflight` 只讀、不執行 broker；`--prepare-profile` 只準備檔案；只有 `--execute` 會啟動已稽核候選與 exact Belka 軟體鏡頭，audio=false、沒有裝置 fallback，也不開會議軟體。

使用者先前以 Escape 停止電腦操作；已重新詢問是否恢復限定軟體鏡頭的本機接收測試，**新同意尚未收到，所以未 execute**。預備檢查 8／8、清理純 mock 三情境與獨立 guard review 通過。原生 media type 的協商容器仍為 30 FPS，工具必分別記錄 container／callback、producer 4／8 FPS、內容更新／重複與 source ACK，不會把容器 30 說成 OS 4／8。

目前狀態仍是 Windows 驗收候選，並非完整 Windows／Mac 首版交付。Mac 實際 SDK 編譯、CPU 推論、完整 bundle／簽章公證、啟用及會議接收缺少可用且零新增付款的 Mac／既有團隊資源；沒有啟動任何付費遠端 job，也不要求一般同學各自購買開發者會員。
