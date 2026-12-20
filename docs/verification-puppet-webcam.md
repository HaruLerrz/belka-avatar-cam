# 可置頂人物遙控、通用照片指令與舊筆電成像

## 1. 建置與範圍

App build **6b06c08cc45e**，source `753c581ffece9ed862d8e6cf572e508b2be9b2a2`，109個production inputs；fingerprint `6b06c08cc45e76da25866953a4038b3f056fd96ed241fa106197e73a6640352f`。controller renderer SHA `bc681063fc2021576bc4f219890093a49ff32cbfde5fd68b7d7d627d9be313c4`；main renderer `90c0e5f888c42c24525390da03c2244d53808b0ea165c308f823aa738e99f5ef`。原Light元件ZIP與模型保持不變，沒有新模型下載／訓練／API／CI費用。

## 2. 控制小窗

主視窗『開啟小控制窗』建立單一獨立小窗，置頂可切換；胸上景SVG明標方向示意，不冒充相機預覽。拖曳／方向鍵控制小幅頭部與水平方向，預設放開回正；明確勾保持方向後可切回其他視窗，Esc／回正或關閉／隱藏小窗結束。局部1點頭、5說話；既有五個全域動作保留，啟用全域快捷鍵時Ctrl／⌘＋Alt＋0開關小窗，無法註冊時明確回報。全域方向鍵不註冊。

main保存唯一帶seq／monotonic clock的方向transition；預覽與輸出同座標時間取樣，晚加入先hydrate。拖曳租約／失焦／重載／崩潰與session guard避免卡住按鍵，刻意保持另有明確語意。說話按明確boolean控制，不能每個視窗各自toggle；停止時的null不可落回舊speakingSince。

舊v5仍能用左右authored9級並保持；上下／斜向需按一次『補上方向控制』。新增look-control16格@12、4×4：中心0／15 exactneutral，其餘14個5×3方向，yaw±3°、pitch±2°、eyeY保持0，不能宣稱獨立上下眼球。main只從目前照片重新做IMAGE定位，再由已裝runtime生成附加2檔，來源／完整neutralRGBA／模型／版本均綁定。原5圖集逐bytes保留。

aim時不使用正面的嘴／眼局部patch；點頭或說話先回正。15個方向為有限真實神經姿勢；平滑座標取樣不等於每個浮點座標都生成新臉，也不保證低FPS能顯示所有中間格。

## 3. 真實影像驗證

目前使用者D5來源是本機QA之一，沒有將其臉部尺寸／髮型／眼鏡／房間寫成產品預設。14次addon生成21.422秒、ZIP4,821,264bytes、SHA `61b2b3e7cc36114b48454eece84f2a7ca1d3af36267607e53f6c8432e47cd0b3`；新atlas15,521,280decodedbytes，合併完整包**92,261,568bytes**<96MiB。原8檔像素、0／15中性、真native720切片逐pixel通過；9檔serialize/reimport＋記憶體ZIP strict import通過，ZIP23,280,750bytes<32MB，不保存大副本。

另以不同公開Pexels人物source `289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f`、640×960與該圖478點，使用同worker／模型／參數做10次native Light proof，22.453秒；TorchImported false、forbidden imports空。lip baseline依該圖得到0.0118178、正常peak0.1018178，沒有使用D5的個人數值。已檢視中性、左右與局部嘴型候選；該圖的強閉眼仍有左右開度差，不能把此靜態proof當成自然度或所有人適用的驗收。

## 4. 整景相機成像

新webcam preset在最終整張720p影像做640×360有效luma、320×180chroma、少量高光shoulder／量化／block誤差與暗部彩噪。沒有VHS線、假景深、強制暗房或人臉偵測。四舊preset逐RGBA golden不變，可選原畫面或既有雜訊模式。

三張不同公開NASA／Pexels人物、兩張使用者QA與synthetic細節圖驗證。使用者新AI圖的水平gradient比原圖約0.580（舊noise-only為1.184），meanY差−0.746/255；有效細節確實降低而不以大幅壓暗代替。Node與hidden Chromium同seed/time像素一致；最終720p kernel p50 49.3ms／p95 57.9ms，這不含canvas／雙consumer／IPC，不能單憑此聲稱整app穩8FPS。

私人小證據：`artifacts/local/ccd-webcam-proof/2026-12-05T14-40-30-731Z/evidence.json`，含每來源授權／QA標記與對比圖。原實拍照片只用來診斷成像，不作driver、訓練或出貨資產。

## 5. 生圖工作流

通用prompt移除原先『根據人物原有光線補背景』與共同照明的矛盾，改為先選房間主光，再重建臉、頭頸、服裝、配件及若有眼鏡之反光；整景共用同一普通camera的曝光、柔化與動態範圍。保留身份、自然膚色與本人的服裝偏好，不保留棚拍補光。生活感為有用途的少量日常痕跡，不推測興趣，不固定動漫衣服／書櫃／眼鏡，也不模仿使用者家裡凌亂程度。交付仍一次完整不透明PNG，不要求使用者JSON／分圖手工合成。

## 6. 軟體與目標OS驗證

- 最終TypeScript通過、Node **398／398 PASS**、0 fail／skip（test concurrency2）。初輪高並行397／398，既有Mac隔離安裝fixture超過5秒；同來源獨立15／15與較低並行完整398／398均通過，失敗原log保留，未因此改產品。最後Python-only去pout修正另通過native20／20；Node／renderer碼不變。
- Pure aim／player focused30、可選addon／native／legacy importer focused30、通用prompt focused32、ISP focused14通過；不是額外累加成第二份全suite。
- 實際controller HTML／CSS／JS hidden mockbridge **15／15 PASS**，380×530與最低窗口主要按鈕／繁中可讀，3圖共101,855bytes已檢視，Temp6,011,655bytes已清。Pointer capture為明示DOM shim；不冒充OS真鍵盤、product main或可見置頂驗收。
- 真production look addon coordinator：14次姿勢推論、22.873秒，strict attach 9檔92,261,568bytes、18條player斷言通過；隔離元件618,067,928bytes確實清除。證據 `artifacts/local/look-control-application-proof/2026-12-05T14-45-30-598Z-57d5d718/evidence.json`。
- 真renderer aim＋webcam hidden fixture 79／79、30樣本通過；signal finalrenderer 104／104、30樣本通過，含4／6／8FPS、quiet／off／局部破圖、freeze保前格／clock前進／nod恢復／late consumer／epoch reset。各scope清楚分開，fixture不啟動product main。最後去pout只改Python，final renderer SHA與104項相同，未以重跑無關fixture增加數字。
- 安裝包驗證及精確舊包清理見下列最終封包收據。
- 未操作前景、會議、實體鏡頭／麥克風或全域OS按鍵；Mac真機／Gatekeeper／生成／會議軟體仍待驗，AMD／Intel GPU亦未有全流程實機證據。自然度仍待本人預覽，不宣稱不可辨識。

設計沿用DESIGN.md列明的三技能：Raycast層級、Apple／Fluent狀態與鍵盤規則、open-design繁中／focus／state coverage，沒有增添依賴或外部字型。技術API查閱Electron官方[BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window)與[globalShortcut](https://www.electronjs.org/docs/latest/api/global-shortcut)；全域accelerator失敗需回報，與局部keyup控制分開。


## 7. 可選訊號不穩

開關預設false，獨立於webcam成像。64秒區間內分別有一次隨seed變化的短局部破圖（120–240ms）及較後的短卡格（150–400ms），最早12秒後破圖、18秒後卡格；任30秒事件時間總和<0.64秒。局部區域16px對齊、面積不超過7.5%，alpha及區域外像素不改。低FPS可能漏過短事件，不為了必須看得見而強迫停幀。這是合成封包遺失外觀，沒有網路操控、真H.264編解碼器、datamosh依賴或模型下載。

module只讀當下乾淨RGBA及共用內容時間，不累積壞圖、不保留歷史影像。renderer只在已有上一張畫面時卡格，初次進場及epoch重設必須產出第一格；freeze不倒轉player時間，恢復後直接取當前動作。預覽和輸出沿同一次clock取樣、同FPS內容tick判斷。

`artifacts/local/signal-artifacts-proof/sparse-v1-af867fb3/evidence.json`：focused9/9、hiddenChromium15/15，三張720p公開／synthetic來源Node/browser像素一致；40seed範圍／duty、15seed不同事件、4/6/8FPS>98%安靜，off／quiet逐byte不變。公開contact184,127bytes已由root檢視。概念參照[RFC6184](https://www.rfc-editor.org/rfc/rfc6184)的視訊分片遺失議題及[FFmpeg codecview](https://ffmpeg.org/ffmpeg-filters.html#codecview)的區塊診斷；兩者都沒有提供或驗證本版視覺配方。

## 8. 說話嘴型更新

舊版主要改lip scalar，只改開口量容易成為固定露齒。現有七張ONNX模型可接官方pouting／pursing／close-open表情，不需下載新模型。前置兩個不同人物共18次候選推論完成，root實際檢視新一組8張crop：能分辨收窄、噘唇及合唇；只代表模型可以產生不同嘴形，不能當作音素、語音同步或整段自然度驗收。私人QA影片與照片仍不出Git。

上游控制來源為釘選LivePortrait revision的[app.py](https://github.com/KwaiVGI/LivePortrait/blob/9b294b3d0536135442ea73cb01e6cb3ca7029dd3/app.py#L101-L104)與[gradio_pipeline.py](https://github.com/KwaiVGI/LivePortrait/blob/9b294b3d0536135442ea73cb01e6cb3ca7029dd3/src/gradio_pipeline.py#L93-L116)。說話不使用grin、smile、頭部或眼球表情。


使用者指出歪嘴後，唯讀478量測確認原候選pouting把嘴中點橫移：D5 B/C約7.17／11.26px，另一公開人物12.05／18.19px。官方pouting控制implicit keypoint19.x，不能直接當作對稱圓唇音素。4次最小去pout對照後變成D5 0.065／0.185px、公開人物0.330／0.799px，減少95.6–99.1%，保留開口與收唇差異。root親看兩組對照；沒有依人臉補位移、改牙齒或個人校準。**最終recipe全部pouting=0**，保留通用pursing／close-open與小開合，grin／smile始終0。先前含pout的b57候選未做為最終交付。

新native math SHA `723e395ce60a18f5efeddf14b3d8d844a2d36dd67c7764da0af23872e071aa32`、worker `e7097fffa2b78f559bd1bd693f5beef6bbe3dcae785b661f693e2413fc532794`；Light `fd9755934fe7d78e3b0d43486cfe2bfaf43b784b239924f31ee898c0877d89b5`，七模型catalog不變。20個native、12個Light focused通過（native20含最終去poutrecipe斷言）。

Private QA：`artifacts/local/native-motion-proof/speaking-v2-asymmetry-20261205T151504Z/evidence.json`（舊影像唯讀診斷）與 `official-lip-no-pout-20261205T151614Z/asymmetry-comparison.json`（兩人共4次候選）。這些量測不認證自然說話或聲音同步。最終D5完整49格及strict/player重驗接續列在最終收據。


最終去pout D5 directworker 49格／47次推論52.35秒，39格不同影像，全部pouting=0、遮罩外原像素及0／48 neutral anchor exact；frame4／8／16／12對核准候選逐RGBA差0。ZIP776,128bytes。本機root已看 `centered-actual-atlas-mouth-contact.png`；6秒實際圖集前後片88,789bytes，只是視覺審閱，不是聲音同步認證。

final6b06使用這份現成圖集的strict attach／完整9檔／記憶體ZIP roundtrip／pureClipPlayer 4、6、8FPS PASS。證據 `artifacts/local/mouth-atlas-player-proof/2026-12-05T15-21-26-671Z-50d850b8/evidence.json`；0新模型呼叫、0runtime/model讀取、535,894bytes小證據。另一公開人物的去pout兩姿勢已實看及量測；先前該人的完整49格含pout，標為priorcandidate，沒有當成修正後49格或完整真人播放器驗收。

## 9. 來源與交付保全

本輪所有修改、建置及大檔都在 `C:/GitHub/belka-avatar-cam`。使用者指定刪除的OneDrive舊『救救前鏡頭』僅餘26,413bytes Git初始化資料及指向emptytree的Codex內部參照；確認無原始碼／分支提交／reparse後，留15,834bytes ZIP小備份並以exact LiteralPath移除。沒有改ACL／終止Codex／搬移使用者資料，真正C:/GitHub Git庫完整。此清理不放入產品安裝流程，也不改使用者模型／照片資料夾。


附加生成與取消不直接替換人物；只有完成後由既有avatar:set提交。獨立只讀審查確認來源／錨點、取消token、說話狀態與look-control重啟還原，未發現本輪新阻擋。既有磁碟提交邊界仍需保留：avatar:set在persistAvatar之前更新main memory，若最後磁碟寫入失敗，舊磁碟人物仍完整，main memory可能已是新人物而預覽仍顯舊版。這不當作原人物資料遺失或已完成原子回滾；應保留錯誤訊息並重開既有保存人物。


## 10. 最終本機封包

| 平台／元件 | bytes | SHA256 |
| --- | ---: | --- |
| win32-x64 / desktop-setup | 197,950,551 | `f82be5fba665ea003b61ec50dbb73344810303bc1aff884bdc765fd29c60fca0` |
| darwin-arm64 / desktop-candidate | 160,075,766 | `f968ba1d3be1fc47c9cbe7dc11813efc0e81ae73fcf788c9b44d0e635b65cc80` |
| darwin-x64 / desktop-candidate | 164,533,432 | `eb78af7b91b78ee78fa5055187f0157765a5a397efd6f182c8c28ecd3539f80b` |
| win32-x64 / optional-light-components | 381,790,103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

三平台都釘選build6b06與同一109檔production fingerprint，Win333entry／PE／逐SHA／readonlySetup驗證通過，兩Mac全部CRC／SHA／14內部symlink／Mach-O架構通過。未執行任何安裝／App／相機／會議軟體；Mac候選不是Mac真機通過。Win新安裝包完整展開440,032,822bytes，主程式＋Light首次下載 579,740,654bytes；模型ZIP沿用原SHA。

本輪舊2810三包及中間WindowsZIP exact SHA確認後實際移除 **720,272,561bytes**，小metadata保留。release封包驗證時 **904,592,259bytes**、4個binary，峰上界 **1,104,402,223bytes** <1.2GB。說明文字最後更新只增加少量文字，不將移到同磁碟當作釋放空間。大檔未上傳GitHub Release，來源／說明依工作分支推送，PR保持Draft不合併。

本機完整收據：`artifacts/local/offline-package-preparation/20261205T1521-await-speaking-fix/evidence.json`；可公開摘要：[dev6-puppet-webcam-summary.json](evidence/dev6-puppet-webcam-summary.json)。安裝者依[Windows指南](windows-dev6-guide.zh-TW.md)或[Mac候選指南](mac-candidate-guide.zh-TW.md)操作，不用讀工程證據。
