# 歷史 Release 安全恢復（BAC-02，2026-12-11）

## 1. 授權與分支

依 [正式工單 7612045926](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7612045926) 的 2026-12-11T06:21:54Z 修訂執行。這是與 PR #6 程式／UAT 分開的工作：本分支基於 PR #5 固定 head `dc591759bca913939f1366057ed60a0536327047`，不包含 PR #6 新瘦身／眨眼／Mac接線改動。main、歷史 tag、75eb／b6 附件保留。

工單授權安全盤點、最小去識別化、安全重建、限定 QA、Release 文案草稿及 Draft PR；真正 binary 上傳前須先交監工複審，並取得總監對具體版本／檔案的最終確認。初始提交22b36cf時狀態 **NOT_BUILT／NOT_PUBLISHED**；最新安全暫停狀態見第5節。

## 2. GitHub 及原檔可恢復性

本輪實際 GitHub GET：28a Release `474580723`、94b Release `473385866` 各零附件；兩頁仍為退役文案。75eb `474699740` 與 b6 `477626135` 各14附件。完整 before body／asset metadata／tag 指向保存在[唯讀快照](evidence/release-restoration-before-20261211.json)，不覆寫舊 [恢復盤點](release-recovery-inventory.md)。

28a tag 與包來源對應 `0de3f21352c8affc8df88e8af580430f88f80cd1`；94b 現保留 tag 指 `c953ea17ecc09d0a79842f4d0f421fe5e7f83be5`，與舊包內來源不同。94b 的不安全舊來源定位不再公開；不能從目前 tag 名稱推斷已恢復舊 binary。

原26個已授權專案範圍及兩個已知 donor 子目錄，共觀測1,029個 regular files／260目錄，未沿reparse，沒有符合六個歷史原包尺寸的候選。六份小收據新讀SHA及欄位與原清冊相符；下列hash是歷史收據，不是找到原包後重算。

| 原版本 | 平台 | 原 bytes | 原 SHA-256 | 結果 |
| --- | --- | ---: | --- | --- |
| 94b07fb411ad | win32-x64 | 198643674 | 34b5181b587f90aba15a3869353e0f63dffcb8eeac290b9fa2c8790236433a3b | REBUILD_REQUIRED |
| 94b07fb411ad | darwin-arm64 | 160764530 | 7b4433ef969998dd86e63268ef2259edd4f2e270b5c2afa737ab988a9d26357b | REBUILD_REQUIRED |
| 94b07fb411ad | darwin-x64 | 165220192 | 0ce3f25fe86e4f80279320f8f4782ad8bb7502d97ec456524e43ac877e59a5b9 | REBUILD_REQUIRED |
| 28a4942d4d10 | win32-x64 | 198675937 | 34c371adf46542a5ba144a5ff9dc7ff1bfeee8ece90c0e844b94df59c923a5a2 | REBUILD_REQUIRED |
| 28a4942d4d10 | darwin-arm64 | 158208208 | e88816d9a96c5176fb70f880a942be4fca1030aa5bd6856d20e0acc477c6c582 | REBUILD_REQUIRED |
| 28a4942d4d10 | darwin-x64 | 162663857 | 71cd7053bba5b254b566e358715e65ceae040d0cf12cf5656316438992b99870 | REBUILD_REQUIRED |

本輪沒有擴大至任意 Downloads、OneDrive、私人照片、已安裝 userData 或外接磁碟。新盤點回執是成功工具觀測的轉記，沒有冒稱另存了逐byte原始stdout，也沒有重算不存在的原包hash。

## 3. 安全重建設計

先28a、後94b。各自從固定歷史安全來源建立獨立 source commit；保持歷史 App、SetupUI2、sourcemaps、依賴及平台差異，只做必要隱私／授權／可重現封裝補丁與新重建身分。不能用 b6／2c3 dist 改名替代。

94b 的目前安全來源維持原 production fingerprint，已知家目錄預設在四份 QA 工具的六處已去識別化；這只是來源差異查核，並不代表新包已通過。重建前須補固定 MIT／Undici notice、精確九項非build媒體排除／對應來源索引，以及乾淨已提交 source snapshot gate。

現有本機固定依賴與三平台 Electron archive 可復用；不啟動付費CI或重新下載大型輸入。Mac歷史路線是Windows離線組裝OBS候選ZIP，不需要藉新Mac native功能補缺。簽章、公證、Gatekeeper、arm64／Intel真機、鏡頭及Webex仍分別待驗。

新成品一律 `SANITIZED_REBUILD`，使用明確rebuild標識、新source SHA／FP／檔名／hash與獨立Release計畫；原tag與原binary身分不變。候選將先放本機、完整實包逐項檢查後交監工。此文初始提交尚無候選，也未授權公開新binary。

## 4. 交付項目與門檻

預期交付六項可恢復性矩陣、候選及最小差異／隱私／授權收據、兩份歷史頁面草稿與新重建下載連結方案、具體blocker及NOT_PUBLISHED狀態。來源ZIP、PE／Mach-O可查文字、嵌套ZIP/TAR、腳本／metadata／receipts／LICENSE／NOTICE均需新包實讀，不能移用舊scoped GO或將regex零命中當全面安全。

歷史頁面的原文已保存；新增文案不得刪頁、挪tag或覆寫75eb／b6附件。未有安全包時也要保留歷史功能／日期／平台與尚缺下載的真實敘述。實際頁面或上傳操作將依具體審查結果及工單的發布保護條件處理。

## 5. 依總監要求安全暫停（2026-12-11）

總監因準備離開，要求在安全施工點停止。所有本次producer及audit子程序已退出；不自動續做、不清理候選／中間包、不開始94b，也不更新Release或上傳binary。

28a本機安全重建來源已固定 `802df7c5873b3b70c3d38d93cfec0aea3646ac28`，FP `1615926eaab9ee87e9b03077cb5849e6842b70beae1ac74769198dbff3875272`、132 production inputs；source branch尚未push，工作樹clean。App／worker／lock／SetupUI2／五maps保留；兩份Windows byte pin以原CRLF還原，Mac補上重建marker；型別／build／binding通過。

以下三包已完成producer的封裝、SHA／CRC／結構檢查，仍全部 **BUILT_LOCAL／REVIEW_REQUIRED／NOT_PUBLISHED**，不代表隱私／授權審查完成或真機通過：

| 平台 | 新候選檔名 | bytes | SHA-256 |
| --- | --- | ---: | --- |
| win32-x64 | belka-avatar-cam-0.1.0-dev.6-rebuild-28a-20261211-r2-1615926eaab9-win32-x64-Setup.exe | 198707404 | 006cbe8771e5c331d73af0c41d605ba03676a5815a7c3e0d7ef9d966d07c5f11 |
| darwin-arm64 | belka-avatar-cam-0.1.0-dev.6-rebuild-28a-20261211-r2-1615926eaab9-macOS-Apple-arm64-candidate.zip | 158240337 | 1c4be46c5237e6ad44f597e6c823b72b2a34fba4e74a7a123c0ab0e534c0401d |
| darwin-x64 | belka-avatar-cam-0.1.0-dev.6-rebuild-28a-20261211-r2-1615926eaab9-macOS-Intel-x64-candidate.zip | 162695981 | 345209f418407c4c7f55fd6010ec8f429e5c8a3fb83a78f22ac9b8b2e88019e2 |

獨立audit正在判讀的原始候選清單已保存：Windows剩52項待上下文複審，不能解讀為52處已確認洩漏；Mac的TAR表示差異（等效PAX path、regular-file type高位）已定位，但新版audit尚未跑完。source archive與當前canonical Git archive相同，部分raw Git blob的換行不同，不宣稱逐raw byte全部一致。所有候選均無privacy/license最終PASS。

[完整安全暫停checkpoint](evidence/release-restoration-checkpoint-20261211.json)保留來源、三包身分、原始producer及paused audit receipt hash、未完項目與接續步驟。既有原包盤點與GitHub before快照不改，28a／94b原六份原始binary仍未找回。原r1 Mac中間件、Windows中間ZIP與所有證據保留；沒有刪除、搬移或釋放容量主張。

94b尚未開始建包；歷史頁面仍保持原文，沒有以候選存在冒稱已恢復下載。恢復工作須由總監再次要求接續後才繼續，且任何binary公開前仍需正式監工及總監對具體檔案的最終確認。

## 6. 依總監指示恢復背景施工及限定交付（2026-12-13）

總監本日要求接續，已從第5節不可變 checkpoint 恢復。重新讀回 main、PR #5／#6／#7、完整最新留言、四個 Release 與兩歷史 tag，初始 refs 與12月11日暫停時相同。28a／94b仍各0附件，75eb／b6各14；asset ID／name／bytes／server digest、正文及 tag 皆吻合 before。這是 GitHub GET metadata 比對，沒有把它冒稱重新下載原包。

28a r3 新來源 `0b8608574b062692712026ac70f4ac015bc6863a`／FP `17e2a663c8a44d2bef7e8250d4ac18bc2f7523784d3dab8bc2f5ec02228e0d34`，因精確來源定位隱私阻擋而必須重建。94b 從固定歷史基底 `c953ea17ecc09d0a79842f4d0f421fe5e7f83be5` 經本輪精確去識別化建立來源 `883c140d353195831a94237875f338ff76aaeb1c`／FP `38e085f4429ee98a87569ca98126513eebfe85999e24beb1ba1609384a39620c`；18個 allowed paths，功能來源及 lock 保持歷史，四份 legal backport 與0de固定 Git blob相同。兩者各132 production inputs，僅原始碼 review 分支已push並由GitHub實讀回；沒有新tag或binary發布。

新來源可直接複審：[28a](https://github.com/HaruLerrz/belka-avatar-cam/tree/0b8608574b062692712026ac70f4ac015bc6863a)、[94b](https://github.com/HaruLerrz/belka-avatar-cam/tree/883c140d353195831a94237875f338ff76aaeb1c)。精確最小差異與雜湊綁定規則列在各份HISTORICAL-REBUILD.md及tools/historical_rebuild.py；metadata PR 不把兩份歷史來源合併進目前程式。

兩版新來源的型別／build／source-dist binding以固定Node24.23.0實跑通過，三份主要compiled code SHA與28a相同；日期、source、FP與provenance各自固定。封裝前曾因installer.py的LF/CRLF byte pin及index stat狀態被擋下，精確還原歷史CRLF後才繼續；HEAD／Git blob／FP不變。相關gate紀錄與既有raw log均保留，沒有降低SHA要求。


接續一般 pattern/static 審核後，新增精確來源定位檢查在兩版共用的歷史驗證文件各找到一處殘留。舊28a r2及94b r1的六個實包全部BLOCKED／NOT_FOR_PUBLICATION；既有producer及部分一般pattern PASS不抵消此結果，94b r1 Windows一般審核已在發現阻擋後停止，沒有捏造PASS。舊包／source／receipt及完整probe保留，詳見機器證據的rejectedEarlierCandidateRecord。兩版新來源只把固定292-byte歷史行內的40-byte定位替換成明確隱私標記，其餘文件byte相同；helper及獨立gate綁baseline blob、行／token／結果SHA，舊source負向測試確實被拒絕。新包另外逐一完成whole file、outer entries、nested SOURCE、retained TAR及sidecar精確needle檢查，全部0。

### 6.1 六個安全重建候選

全部為 `SANITIZED_REBUILD／LOCAL_ONLY／NOT_PUBLISHED`，沒有找回原六包，也沒有冒用原hash。新主包逐份低於200,000,000 bytes。以下列出本輪重新讀取完整檔案SHA的結果；完整檔名、sidecar、source及producer/audit收據見[機器可讀證據](evidence/release-restoration-review-20261213.json)。

| 歷史家族 | 平台 | 新 bytes | 新 SHA-256 |
| --- | --- | ---: | --- |
| 28a | win32-x64 | 198,710,758 | `fb189bb6dcf92d878a08c8ad1ddb34370eae1fb8513cdd1c4fc031b5e8fa1987` |
| 28a | darwin-arm64 | 158,243,330 | `04322c008e4b57a124930994085cab3f84c049b39910569de046b9e210a5a2eb` |
| 28a | darwin-x64 | 162,698,973 | `18270a8afddb930229d95fd6702111a33cc90062970542afb8e123cb3dd0056d` |
| 94b | win32-x64 | 198,684,916 | `53afdce173546e0f495db44142aa44e482d4c104b83fa0ae776bd3009ab4749b` |
| 94b | darwin-arm64 | 158,217,435 | `a3711f8057be0961232bdddda6c8755e13788be9e6c7852c9267331abd7e38db` |
| 94b | darwin-x64 | 162,673,078 | `2516d323f5fbebaea217a7fae457d3f88f0267e2230d83c9c27caf7cca56420f` |

六份候選主包合計 1,039,228,490 bytes；此範圍排除primary交付目錄、所有舊阻擋候選、Windows中間ZIP及依賴快取，不能稱整台磁碟使用低於1.2GB或已釋放空間。另逐一列出已知history flat release／SFX cache及保留區輸出，合計 3,032,680,333 logical bytes（不含source/dist/依賴模型cache或raw log），分類明細見機器證據；不稱此總量通過primary delivery的1.2GB預算。本輪沒有刪除原件／中間件。僅將已淘汰28a r1 arm64 ZIP＋原receipt共158,355,803bytes可逆移至ignored保留區，SHA／FileID／mtime／links不變，避免flat release封裝guard被舊中間件占用；同磁碟搬移釋放量為0，完整保留收據另存。

### 6.2 實包限定靜態判定及附註

六包實際審核皆為 `PASS_SCOPED_STATIC_CANDIDATE`、issues=[]，下表的命中均已逐項分類；0 unresolved不等於全面無私密。每份實包的outer entry CRC／SHA、PE或Mach-O、來源ZIP／新身分、五份sourcemap及168份來源內容、固定Electron與MediaPipe、notice、腳本、模型與素材來源均有綁定。94b重新讀取實包，不繼承28a包級PASS；只有entry完整SHA／size、offset、match及context全同的附註可逐項衍生並重新綁定新候選。

| 家族 | 平台 | entries | pattern命中 | 精確context附註 | 未分類 |
| --- | --- | ---: | ---: | ---: | ---: |
| 28a | win32-x64 | 338 | 1645 | 52 | 0 |
| 28a | darwin-arm64 | 395 | 218 | 49 | 0 |
| 28a | darwin-x64 | 395 | 221 | 52 | 0 |
| 94b | win32-x64 | 338 | 1645 | 52 | 0 |
| 94b | darwin-arm64 | 395 | 218 | 49 | 0 |
| 94b | darwin-x64 | 395 | 221 | 52 | 0 |

Mac的兩份GPL對應來源TAR只排除固定4GIF＋5JPG非建置媒體，retained file bytes及有效metadata逐項吻合。25項PAX path表示差異（含2個目錄尾斜線）與187項冗餘mode type bits變化有逐檔附註；不宣稱raw TAR metadata全面相同。SOURCE-CODE.zip等於各來源canonical Git archive，部分raw Git blob只在CRLF/LF有差異，不能冒稱全部raw一致。

三平台實包實際均含兩個固定MediaPipe模型，即使沿用的embeddedNeuralModels=false；沒有找到該欄位的正式完整定義，不能據此排除模型稽核。固定灰階邊緣mask已實看且hash吻合；官方OpenCV建置路徑及upstream聯絡／CA資料仍保留，全部以精確entry／offset／context判讀。Opaque官方binary未全面語意解碼，不給全面無秘密或整體法律合規結論。授權結果限於固定來源、notice／對應來源及可追溯散布邊界，GPL組合關係仍交監工複審。

### 6.3 測試結果更正與保留門檻

接續時發現28a來源802的tiny Mac fixture漏了r2新增的marker。實跑原21項為17通過／4錯誤，publication11項為10通過／1cache skip；不沿用較早fixture PASS到802。獨立overlay只補fixture marker、mock provenance及保留marker斷言，對未改的同一production packager實跑7／7通過。其後精確來源定位檢查找到真正隱私阻擋，兩版才必須重建；原source suite錯誤與失敗log仍保留。新28a r3／94b r2均已修正test-only fixture與舊隱私工具匯入依賴，另有6項嚴格單token redaction guard；每版27＋11項皆實跑通過、0fail／0skip，包含兩份固定真TAR golden。

Windows新包實際安裝／真人資料升級、快捷鍵／最小化、鏡頭／Webex、完整自然度，以及Mac arm64／Intel啟動、簽章／公證／Gatekeeper／Webex皆NOT_RUN。Mac仍是歷史OBS候選，沒有完成免OBS功能；未開前景、App、實體相機或麥克風。main未變，PR #5／#6保留原head且維持Draft；沒有付費CI、Release正文變更或binary上傳。另實跑既有primary release checker：14檔901,425,297bytes、四主檔PASS、stalePackageBytes=0／issues=[]；此工具只檢查原交付目錄，沒有拿它替代六個歷史候選的實包審核。

[兩歷史頁面草稿與獨立重建Release方案](release-history-pages-restoration-draft.md)已整理並保留舊退役正文原文。接下來先由監工核對具體候選／SHA與限定隱私／授權報告，再由總監對具體檔案作最終發布確認；本機候選與本報告均不代表已恢復下載。

### 6.4 既有C8／b6的追加限定發現

另唯讀查核既有primary交付的C8 Windows與b6兩Mac實包：內嵌SOURCE-CODE.zip的同一歷史驗證文件各含一次已知來源參照。三份文件rawSHA為2dda6428e8c098a14dc16d39cce02bd852cfe04e1e44cef5aadb749983f62123，LF正規化為b8e9b88a78831ab9e7129e04ffa34767155c47d6a13482ab038228fdc528f091；沒有輸出原定位。兩Mac完整bytes/SHA吻合已保存b6公開附件digest／asset863502059及863503652；C8 Windows為本機未發布候選。b6 Windows未讀、沒有擴大搜尋或新下載，不能推論所有b6二進位皆不安全。

C8新發布應HOLD，需另依正式範圍修補來源並建立新身分候選；既有b6附件／tag／頁面保持原樣，不因這個發現擅自刪除、替換或重上傳。完整限定收據與真實affected file SHA列於機器證據的existingDeliveryAdditionalLocatorFollowup；新28r3／94r2六包的精確清理及PASS不受影響。primary release checker仍只證明原清單／完整性，不能抵消本項內容發現。

本metadata PR另提案將其繼承的同一擴充驗證文件做精確單token去識別化，其餘canonical Git內容不變；工作副本由CRLF寫為LF的表示差異另列於JSON；沒有更動main、PR #5／#6或既有包。這份文件提案不會回頭修好已建出的C8／b6 SOURCE-CODE.zip。相關追加處置交監工列範圍及總監決定，不能把歷史恢復工單延伸為雲端刪除授權。
