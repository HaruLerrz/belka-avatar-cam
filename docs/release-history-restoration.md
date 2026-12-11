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
