# dev.6 8ebee20a7172 原生720p返修驗證

## 1. 來源與修正

版本0.1.0-dev.6，build `8ebee20a7172`，來源commit `4ccc16a8255c682ec9098e47607d1b1b2f5f1339`，98個production inputs；fingerprint `8ebee20a7172f5731d8c8a31bc41e546bfe9a1f5e67e7392672777b507c289ef`。main SHA256 `f77290c275eedd2f764ea3657a10a42e26e1dc5bd679d23a8b49528558fb3440`，renderer SHA256 `9d91b064a0acf81a6ecdcdb4a4b6e1df65a1d2d8c9fec0f8088fdf45bfe5a20d`。

本輪針對使用者在46f88指出的反向頭眼、先瞇眼／低FPS漏全閉、320p放大及完全固定待機返修。新流程以原生720p完整中性場景＋實際差異region圖集播放，輕微數位雜訊保留細節，預設各自4–8FPS。左右為本人方向，僅App自拍預覽鏡像；輸出不水平翻轉。待機長段安靜，稀疏短眨眼及偶爾極小頭部姿勢，沒有自動掃視、笑容或獨立全身呼吸模型。

合格照片另有可選AI整理人物與背景入口，仍只需複製指令、附參考PNG、取回一張完整PNG。普通大照片自動縮到2048邊長；低解析照片能先顯示並走AI引導，不再在主程序先以128px門檻擋掉。

## 2. 本機真實模型與素材

實際使用者目前canonical來源SHA `b74b634590d0ea000d80d2df36e0389c2eb4eaa5077cdec29f121137945cf1a5`，1280×720。本輪沒有拿source3或真實影片影格替換來源；照片、影片、landmarks及圖集保持本機忽略檔，不提交Git／主程式。真實影片僅作品質參考，沒有訓練、網路上傳或出貨動作取樣。

既有本機GPU runtime／五個模型沿用，完整生成106格資源、97次真神經呼叫，106.997秒，GPU峰值配置1,202,417,152bytes。這不是CPU／Mac耗時保證。來源PNG bytes保留；neural neutral統一基底以減少切換重建跳變。眼／嘴各幀在各自固定mask之外像素變更0。

八檔ZIP 18,851,883bytes，SHA256 `e49d96b97f6d1799f4e7181e21177a2c766ee0fbba50d8e1a92aeca1998a3dbd`；來源＋全景＋所有padding解碼77,902,592bytes，小於96MiB。idle6@12，manual17@8，speaking49@12；本人的實際說話影格34種獨特像素、動作各9種，包含平滑回程的重用格。

實跑worker SHA73f0f631…；最後d72e123d…僅收緊source-id字元驗證，不改模型、數學或任何影像路徑。實跑來源副本與逐行差異留在私有證據內，沒有將新worker hash冒充已跑舊檔。math固定SHA96b84453872e8136fa5b0ec7ec459641c22ec215c17243ea5ae89572c5eb12ef。

## 3. 軟體驗證範圍

- 完整Node310/310 PASS，TypeScript檢查與production build通過。
- native worker13項小測試通過；沒有重抓模型、訓練或付費CI。
- 新native importer9＋legacy11，均以真RGBA PNG解碼驗region／hash／首尾／padding／預算；已包含在完整Node結果，不重複累加為另一批完整測試。
- 實際本人八檔經production import→motionBundleFiles→再import通過，source／中性基底／PNG hashes／layout一致，hasCurrentCameraMotion兩輪為true。此驗證只有PIL PNG解碼，沒有重跑ML，RGBA只經記憶體。
- 新coordinator檢查八個固定ZIP檔名、source綁定、固定core路徑、取消與逾時；private job清理仍受路徑及reparse限制。進度依真completed／total估ETA，載模型不假估百分比。
- 隱藏Chromium軟體Canvas短測：720p輕雜訊20計測幀p50/p95約36.1/38.8ms，輸出SHA與Node參考相同。此數字未含產品合成、IPC、鏡頭或會議軟體；不能據此宣稱已達實送FPS。
- Mac封裝12項小測試通過，release容量遞迴包含平台子資料夾，不會因整理到macOS資料夾而漏算。

私有證據位置：`artifacts/local/native-motion-integration-proof/`、`native-motion-proof/b74-native-full-20261205T115536Z/`、`native-motion-roundtrip-proof/20261205T120219Z/`、`native-motion-review/20261205T120001Z/`、`ccd-browser-proof/20261205T115757Z/`。不在Git附私人影像。

## 4. 平台與品質界線

使用者提供的會議軟體截圖觀察到舊46f88版本人畫面，且「鏡像我的視訊預覽」已勾。這支持該舊版在其電腦曾接通個人預覽，不代表本次8ebee20的轉向、眨眼、最小化、快捷鍵或長時間輸出已驗收。本輪沒有操作使用者桌面、開會議、實體攝影機、麥克風或真虛擬鏡頭。

Mac兩架構是離線結構核對的首測候選；Finder／Gatekeeper、Mac CPU生成、鏡頭送幀與會議軟體仍待真機。免費路線需要一次OBS host設定，保留為原訂免手動鏡頭設定要求的缺口。Belka App未開發者簽章／公證。自然度仍需本人看完整片段，不以測試數量、幀hash或候選ZIP代替。

PR保持Draft，沒有合併、GitHub Release發佈、workflow dispatch、付費服務或新大型下載。完整新安裝包與隱藏實際renderer檢查的最終收據，完成後另記在本文件及delivery摘要。

## 5. 實際renderer與最後封裝

未改dist renderer的隱藏fixture載入真正8ebee20 renderer、本人八檔素材及mock main bridge。完整454/454檢查、432個720p樣本通過；focused另88/88、66樣本直接核對actual intermediate raw＋CCD結果，均與獨立neutral全景＋region參考相同。預覽／輸出共seed、epoch和FPS，CSS只鏡像預覽；4／6FPS不多停一格half。手動五控制、回中性、可選AI整理與回原照通過。這是受控時鐘和mockbridge，不是原生全域快捷鍵／真鏡頭／會議軟體。

實際renderer4FPS及6FPS各24秒MP4，96／144格、無audio；兩部影片與三張720PNG共9,316,216bytes，沒有PNG影格序列。root與harness作者均實際檢視neutral／closed／left影格，完整自然程度仍由本人觀看。兩個隔離Temp profile精確清理通過。

| 平台 | 完整主程式bytes | SHA256 |
| --- | ---: | --- |
| Windows 11 x64 | 197293064 | `a373d8b79cf106fc3f41821cc425545e00fc746027be609fde3b55166fcab539` |
| macOS Apple Silicon | 159428510 | `cf7b3b7ca0816d27363e6bbc4dcacdccc8c4b3cd4cf38ef79e832dfa2377b07d` |
| macOS Intel | 163884211 | `20e34abee230274ed2833d9128c5ab9602136f929b5ef6d0e1310d4182beadbb` |

Windows完整Setup325項payload逐SHA與19PE x64核對通過；唯讀驗證沒有解出438,640,933bytes應用程式，也沒有開啟產品。Mac每包381項、14symlinks，CRC／逐SHA／原始Mach-O架構及mode通過；兩份都尚未Mac執行。

舊Windows、Mac兩包與Windows中間ZIP按既有SHA退役，真正移除717,379,193bytes；初次清理誤移入保留區後停止的紀錄保留，最後保留區無大型副本。release只留每平台一份，總計約521MB，使用者只拿自己平台的159／164／197MB。照片、模型及runtime沒有搬動或刪除。小型收據仍可追溯。

目前安裝檔只在本機release，未上傳GitHub Release。三平台具有相同8ebee20 production身份；個別SOURCE-CODE快照另列當時docs／testtools差異，不把舊驗證套到新binary。機器可讀摘要為[dev6-native720-summary.json](evidence/dev6-native720-summary.json)。
