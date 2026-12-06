# 完整表情圖包的一致性驗證

日期：2026-12-06。本文記錄本輪原始碼、分層實證與實際離線封裝；來源、建置及交付檔案身份列於文末。下列素材與詳細紀錄位於本機 ignored artifacts，不隨產品附上 QA 人像或影片。

## 1. 問題與本輪行為

舊 `lp-expression-v1/v2` 是待機專用表情表。選擇放鬆後，轉頭、點頭或說話仍會回到原圖包的表情；這不符合「同一人物在各動作保持所選表情」。本輪改為完整表情家族，不能用正面待機 patch 覆蓋轉頭後的臉來假裝解決。

| 選擇 | 值 | 共用生成偏置 |
| --- | ---: | ---: |
| 原照 | 0 | 保留原始圖包 |
| 嘴角稍揚 | 1 | +0.25 |
| 微笑 | 2 | +0.60 |
| 嘴角放鬆（減少笑意） | 3 | −0.30 |

非零選擇各自延遲生成完整七個 clip：idle、nod、look-left、look-right、speaking、look-control、look-camera。中性基底、動作、說話與視線都使用同一偏置，不附待機專用 `expression.png`。這是通用表情控制，不是從任何笑容保證重建中性臉，也不是音訊嘴型同步。

## 2. 來源、保存與切換契約

- 原照 0 永久作為此家族的基底。profile 的 `source.png` 仍是同一份原 C；新的中性影格與中性 RGBA hash 可以不同，不能把它誤綁成原照中性影格。
- `preparation.expression_profile` 綁定固定版本、level、`base_bundle_sha256` 與 `base_neutral_sha256`。家族成員另驗相同 source ID/SHA/尺寸、模型收據及 source revision／recipe。新圖包不能冒充另一張照片或另一個基底。
- 家族索引只保存受管相對資料夾與內容 key。相同內容重用既有圖包；取景／一般 metadata 更新不重寫 PNG，不重新製作人物。模型元件不因表情選擇複製。
- 未快取時只保存 desired 選擇，active 圖包保持不變，顯示需要準備；必須明確按準備，並先停止輸出，才啟動模型。不以舊待機表假預覽新效果。
- 已快取選擇可在輸出期間切換。`prepare → ACK → durable selector → commit` 保留共用 epoch、aim、body、speakingSince、lastAction、取景與畫質。主窗與輸出窗先凍結已畫畫面，釋放舊解碼資源，再載入唯一目標圖包；不是同時解碼兩整套圖包。
- 載入或保存失敗會 rollback 舊圖包。Stop 移除已關閉的輸出 consumer，剩餘預覽可以完成；全部 consumer 關閉或退出才取消。準備作業在等 ACK 時仍可取消；進入最後保存階段後明確停用取消。
- desired 與 active 尚不一致時，主程序與 UI 都拒絕開始新輸出；停止輸出仍可用。
- validated family 備份成功還原人物後，才將偏好同步到備份的 active。偏好寫入失敗不撤銷已保存的人物：保留本次 active 選擇並回「人物已還原，表情偏好尚未儲存」警語，不假稱偏好已落盤。

舊 idle-only 表情圖包仍可讀；它不被視為新的完整表情 profile。另修復 `restoreAvatar()` 固定檔案清單漏掉 `expression.png` 的實際問題，避免舊 v1/v2 人物重開時嚴格匯入失敗。

## 3. 容量與備份

| 對象 | 上限／規則 |
| --- | --- |
| 每套 MotionBundle | 解碼總量 96 MiB（100,663,296 bytes）；ZIP 32 MiB |
| family wrapper | 外層 129 MiB；最多 5 個固定檔案 |
| 內層 ZIP | 每個仍 32 MiB；總和最多 128 MiB |
| 備份內容 | `family.json`、`original.zip`，以及已快取的 `expression-1.zip`／`2`／`3` |
| 原照備份 | `original.zip` 沿用 motion＋三張原始場景素材的 project 流程 |

family 上限沒有放寬單套 MotionBundle 的上限。還原逐套嚴格驗證來源、parent 身份、PNG 與預算，保存完成後才切主指標。不能只備份當前 profile 而丟掉原照 0；超限時拒絕不完整備份。舊單一人物備份仍走既有匯入流程。

## 4. 後端與 focused 測試

證據：[backend evidence](../artifacts/local/expression-family-proof/backend-2026-12-06T08-12-54-817Z/evidence.json)、[final additions／來源 SHA](../artifacts/local/expression-family-proof/backend-2026-12-06T08-12-54-817Z/final-additions.json)。這一層使用合成 transport PNG、自有 Temp 檔案與受控 consumer／儲存替身；沒有操作已安裝 App 或執行模型。

| 群組 | 結果與範圍 |
| --- | --- |
| family storage／backup／protocol | 原 7 個 focused 通過；包括原照與 variant 保存／搬移、錯誤 parent／未知檔保留、wrapper 邊界、雙 consumer 與回復 |
| 後補生命週期 | Stop 關閉輸出 1 個、所屬準備在 ACK 前取消 1 個，分別通過；final-additions 重列這兩項，不再加算 |
| 實際 main 選擇函式 | 4 個通過：未快取不生成、快取中輸出切換、失敗回復、輸出中拒絕未快取選擇 |
| 人物持久化 | 相關 5 個通過，包含 v1/v2 expression 還原、取景重存不寫 PNG |
| 原有 main 場景／備份／匯入 | 相關 18 個通過，保留既有流程 |
| family 還原偏好 | 另 1 個實際 handler case 通過，涵蓋偏好保存成功及失敗警語；不重加到前述 18 |
| 型別與差異 | 記錄當時全 TSC、diff check 通過；最後整體 build 另行記錄 |

fixture 調整期間的缺少新 mock、泛型擷取起點與 const 模擬錯誤均有保留，沒有把錯誤原因不符的拒絕當成產品測試通過。

模型／core 由各 owner 分組記錄，不寫成合併全套數字：native Python 35、Light Python 14、coordinator focused 26 通過。[core evidence](../artifacts/local/expression-profile-core-proof/evidence.json) 的 `checks.coreCompatibilityFocused.pass=30`（同一組 profile 6＋FG 13＋舊 expression 11），取代早先 19 的較窄範圍；之後背景 PNG 保留 2 個 targeted（其中 1 個與 FG 13 重疊）、actual profile getter mismatch 1 個、四個 attacher 的 early guard 1 個分別通過，不能直接再加總成一輪 final suite。

consumer focused 最終為 **9/9**，已涵蓋後補 source lock／restore／Stop，不與先前 8 個再加總。另有共用 UI 狀態 3 個通過。最後 UI guard、TSC／diff check 與來源 SHA 記於 [final-ui-closeout.json](../artifacts/local/expression-profile-ui-proof/final-ui-closeout.json)。真實模型與真實 renderer 的執行證據如下分開判讀。

## 5. 單一公開照片的完整模型實證

[final-model-evidence.json](../artifacts/local/expression-profile-proof/full-level3-2026-12-06T08-06-58-139Z/final-model-evidence.json)；SHA256 `39d16e3380c1c900b144fdb5ddc76c1390badc727522cbeee950a80ef7a99cfa`。

- 唯一一次完整 level 3 profile 作業：124 次神經 render，包含 1 次偏置中性與 123 個記錄姿勢；之前另有 4 個 mix probe。不是重新生成三個完整 level。
- 通過正式 coordinator、raw strict import、FG converter、FG strict import 與序列化重匯入。所有記錄偏置為 −0.30；原 C bytes、原照基底及人物 alpha 保留。
- raw 10 檔、解碼 49,740,000 bytes；FG 11 檔、解碼 **53,426,400 bytes**。七個 clip 齊全，沒有 `expression.png`；FG 散檔合計 6,891,699 bytes。
- 已安裝元件下 child 為 127.39 秒；coordinator＋嚴格轉換為約 146.82 秒。此為本機單次測量，不包含下載／首次安裝，也不是其他同學電腦的速度保證。
- 執行環境為既有 DirectML runtime，可依算子使用 CPU fallback；沒有下載或複製模型，沒有操作已安裝的人物。

parent bundle digest：`120c863a6484d49c39eb802b0bc790e4876acfb050ed9ad15e53ea02c2a6dc4e`。原照中性 RGBA：`44b0a3893093bd71d65a9e8b42aea341ecfe42b9c8c02d40fd0f0be1220f8256`。profile 使用自己的中性 hash；不能要求兩者相同，否則會把正確的新表情錯當來源漂移。

這只涵蓋一個既有公開授權 QA 人物、level 3。levels 1／2 有共用有界程式與合成契約測試，未各做一遍完整實際生成；沒有驗收所有身份、自然度或任意笑容的改善。

## 6. 真實 Electron renderer 與資源生命週期

最終 [actual evidence](../artifacts/local/expression-profile-renderer-proof/2026-12-06T08-24-04-056Z-1zuQG7/evidence.json)，SHA256 `81719f02b0ea49339617515f9bd698964d9e8c86d6bc60263ff64162dd1d54c6`；[decode-cache audit](../artifacts/local/expression-profile-renderer-proof/2026-12-06T08-24-04-056Z-1zuQG7/decode-cache-audit.json)；[closeout](../artifacts/local/expression-profile-renderer-proof/2026-12-06T08-24-04-056Z-1zuQG7/closeout.json)。

- 8 個實際流程通過。使用兩個隱藏 Electron consumer、真實 `ImageBitmap`、Intel UHD Graphics 的 WebGL2／ANGLE 及正式兩階段 protocol；不是只以固定 JS 物件假裝圖像載入。
- 使用已完成的原照與 profile 3 PNG，驗證 3→0→3 快取切換、頭部與眼區、身體保持、共用說話起點與 epoch；沒有新增神經推論。
- 人為提供真截斷 PNG，實際 decoder 回覆失敗，兩 consumer 轉新 rollback revision 並恢復同一舊圖包。
- 最終每套新圖包首張解碼開始時，前套 live bitmap 為 0；每 consumer 同時最多 9 張此圖包的 bitmap。preview 建立／關閉 49/49，output 47/47，結束 live 均為 0。這是受測圖包的實測資源紀錄，不是對所有瀏覽器程序總記憶體的 96 MiB 保證。

首輪 [lifecycle-followup.json](../artifacts/local/expression-profile-renderer-proof/2026-12-06T08-20-06-896Z-PsfTwj/lifecycle-followup.json) 保留為 **粗略 PASS，未完成生命週期接受**：畫面與最終清理正確，但 rollback 的首張新圖解碼時，前次局部載入仍有 3 張舊 bitmap。根因是只 dispose 已提交的 clipImages，沒有等本地非同步 decoder 收尾。新增 drain barrier：先使舊 generation 失效，等舊載入 settle／關閉，再開始新圖包解碼。最終 08:24 輪才具備前述資源證據，不能用首輪通過取代此修正。

實際 renderer 證據釘選 source SHA `173cd3cc78a7a1ce6801e45de24cd13fe7692fe52deddf8ccd0e26c941d0b22d`；私有測試 bundle 只移除自動 boot 並附加檢視出口。之後 sourceBusy／入口鎖定改動由最終 consumer focused 9 個測試補覆蓋，沒有重新執行一輪 hidden Electron。該 UI closeout 的後續 renderer source SHA 為 `a2310bd19038b3444186db8a806158c325fd2fec054633d20e4b3d914d4712b2`；影像 mount／bitmap 函式未再改，但不把先前 source 快照冒稱為對最後 dist 重跑同一輪真實 Electron。

此實證未使用 production main/preload：受控測試 main 提供預驗圖包與 ACK，正式 family 磁碟／selector 由前節後端測試驗證。共用 clock 為受控內容時間，不是效能 benchmark。未開實體或軟體鏡頭、麥克風、Webex，未操作使用者 App 或前景；只使用自有 loopback。

## 7. 尚未涵蓋

Mac 實機、Gatekeeper、OBS／相機延伸功能及 Webex 接收未在本輪執行。完整 GUI 端到端還原／資料夾搬移與所有三表情、多人自然度也不能由以上單一照片或替身測試推論。

本輪原始碼提交 `8f15aedeb5e016edc99b9c10c4f064dfd3683189`，建置 `94b07fb411ad`，完整 production fingerprint `94b07fb411ad48a8709e3420f212aec172ca4165c59156c9a8de1cb6ec5f13e3`，132 個 production source 檔案。這是來源／建置身份，不是安裝或會議接收驗收。

Mac 即使通過離線 ZIP／Mach-O 檢查，仍只可稱候選，不能改寫成本機已驗證的 Mac 版本。

## 8. 本機離線封裝與交付

每份主程式低於 200,000,000 bytes。下列四份二進位為 release 唯一保留版本；Light 原檔未重建、複製或下載。

| 平台／元件 | 檔名 | bytes | SHA256 |
| --- | --- | ---: | --- |
| Windows x64／安裝介面2 | Belka-Avatar-Cam-0.1.0-dev.6-94b07fb411ad-SetupUI2-win32-x64-Setup.exe | 198,643,674 | `34b5181b587f90aba15a3869353e0f63dffcb8eeac290b9fa2c8790236433a3b` |
| Mac Apple 晶片候選 | belka-avatar-cam-0.1.0-dev.6-94b07fb411ad-macOS-Apple-arm64-candidate.zip | 160,764,530 | `7b4433ef969998dd86e63268ef2259edd4f2e270b5c2afa737ab988a9d26357b` |
| Mac Intel候選 | belka-avatar-cam-0.1.0-dev.6-94b07fb411ad-macOS-Intel-x64-candidate.zip | 165,220,192 | `0ce3f25fe86e4f80279320f8f4782ad8bb7502d97ec456524e43ac877e59a5b9` |
| Windows Light選用元件 | Belka-Light-win32-x64-onnx-v1-8d95d0d36c26.zip | 381,790,103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

Windows payload 逐 336 檔核 CRC／SHA、x64 與原生安裝器綁定；App 展開 441,616,707 bytes。Mac arm／Intel各逐 392／392 entries驗 CRC、每檔SHA、Mach-O架構與14個相對框架連結；展開分別 330,039,396／334,503,011 bytes。全包內 dist 檔案逐收據對本輪建置SHA相符。

release 最終 906,665,601 bytes；本輪觀測峰值 1,105,121,171 bytes，低於1,200,000,000 bytes。驗證新包後才逐SHA真刪被取代的68fe Windows、c907兩Mac與已嵌入的新Windows中間ZIP，共 722,967,122 bytes。歷史小收據與原catalog／兩入口保留於本輪audit；沒有把大舊包搬到其他資料夾隱藏用量。

先前68fe屬文案修正前的未完成交付輪：Windows已驗而暫保留，尚未交付的arm中間候選由root依SHA刪除，c907 Mac fallback保留到新包驗證後才退役。這段另見 [prior interrupted round](../artifacts/local/release-refresh-94b07fb411ad/preflight.json) 與 [68fe arm intermediate receipt](../artifacts/local/release-refresh-94b07fb411ad/prior-68fe-superseded-arm-intermediate.json)，不與本輪removed bytes重複相加。

三入口 delivery.json／開始使用.txt／先選平台.txt 已統一指向94b。說明改為每表情『準備「嘴角放鬆」的全部動作（一次）』；三個非零表情各需完整動作一次，舊待機四格素材不能當成全動作。原照與已安裝模型保留，已快取切換不用重算、不需模型下載。

[完整封裝／retention收據](../artifacts/local/release-refresh-94b07fb411ad/result.json)；[唯讀check-release結果](../artifacts/local/release-refresh-94b07fb411ad/release-check.json)：PASS、4 artifacts、issues空、stalePackageBytes=0。

封裝與保留清理階段只做離線封裝與唯讀驗包，沒有安裝或執行App、沒有新增神經推論、下載、付費CI，沒有碰使用者已安裝資料、照片、攝影機、麥克風或Webex。Windows安裝／實際會議接收為NOT_RUN；Mac未簽章、公證、真機執行、Gatekeeper及相機延伸／Webex驗收皆NOT_RUN。封裝檢查不能當成這些項目通過。


帳務分開：gross 已刪二進位 722,967,122 bytes，包含本輪建立後內嵌的中間 ZIP；相對本輪起點 release 906,474,698 bytes，最終目錄淨變化為 +190,903 bytes。這不是淨釋放前述 gross 大小；新包已替換舊包，小收據另有保留。
