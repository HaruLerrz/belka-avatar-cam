# 1. 本輪結論與固定基準

依 [PR #7 正式 B1／B2 接續工單 7672324464](https://github.com/HaruLerrz/belka-avatar-cam/pull/7#issuecomment-7672324464)（2026-12-13T12:37:59Z）追加取證。原 [限定複審 7672117066](https://github.com/HaruLerrz/belka-avatar-cam/pull/7#issuecomment-7672117066) 的 `SCOPED_SOURCE_AND_EVIDENCE_REVIEW_ACCEPTED / BINARY_PUBLICATION_HOLD` 保留；此報告不代替總監／監工新的驗收。

**本機六包已由另一套獨立實作的唯讀程式實際讀取，大小／完整 SHA、容器、固定來源及已知歷史定位 gate 六包全數完成；全部 exit 3，保留分級 review 與 opaque 邊界。外部監工仍為 `INDEPENDENT_BYTES_ACCESS_BLOCKED`，六包維持 `NOT_PUBLISHED / BINARY_PUBLICATION_HOLD`。**

**B2 已擴充確認：b6、75eb 各三平台現存主包的內嵌來源均含一處已知歷史參照。該歷史 Git 內容仍可匿名讀取；新包 literal 0 與公開 Git 歷史可達性是兩件事。** 下一個具體建議是對兩個現存 Release 頁面追加同一段遮罩警示；兩頁精確內容、前後 SHA、28 個附件保護清單及非原子失敗／回復方案均已備妥，尚未執行，待總監批准。

| 角色 | 固定 ref／狀態 |
| --- | --- |
| 原六包公開宣告／先前限定複審基準 | `c5355e188ecf6aea8c1542296d25626bc48b726e`；`docs/evidence/release-restoration-review-20261213.json` 的 LF bytes SHA-256 `9fc45c2a658b46da7ccbf1d60aa3d615d30a467765b4e9cdeb34d862a5c7c591` |
| 28a r3 包內 source／production fingerprint | `0b8608574b062692712026ac70f4ac015bc6863a`／`17e2a663c8a44d2bef7e8250d4ac18bc2f7523784d3dab8bc2f5ec02228e0d34` |
| 94b r2 包內 source／production fingerprint | `883c140d353195831a94237875f338ff76aaeb1c`／`38e085f4429ee98a87569ca98126513eebfe85999e24beb1ba1609384a39620c` |
| 本輪取證前 PR #7 head／base | `c5355e188ecf6aea8c1542296d25626bc48b726e`／`dc591759bca913939f1366057ed60a0536327047`；open／Draft／未合併 |
| B2 最新 main 快照 | `2f41154ab6d99ead61cae034cde3b73b7abb8cbb`；GitHub 實讀 workflow 僅手動入口且 job `if: false`；公開操作前仍需重查 |
| 新文件與工具所在 ref | 包含本報告的 PR #7 提交；與上述包內來源、先前宣告分開，不回寫既有包／收據 |

# 2. B1：六包實際位元組取證

[新 reader 原始碼](../tools/verify_release_candidate_readonly.py)為 Python 標準函式庫獨立實作，未 import／呼叫舊 producer、audit 或目標產品程式。凍結版本 `1.0.3`，SHA-256 **`6201405163e783b036fe59bc7c75de1f57a9f266e497b1ee4f9ec30a31e8c522`**；新 reader 的 20 項小型安全 fixtures 實際通過。同行另做唯讀程式複核，並未冒稱外部監工已讀包。

讀取完整候選及 sidecar、Windows SFX stub／payload／manifest／footer、ZIP local header／central directory／CRC／成員 SHA、SOURCE ZIP 對固定 Git blobs、五份 sourcemaps 的 168 份 sourcesContent、notice／設定，以及 Mac 兩份對應來源 TAR。ZIP 先做中央目錄及宣告大小上限；gzip 在上限內完整掃描解壓後 TAR，含 headers／PAX／padding，再比對成員與 metadata。Git 僅讀固定兩個 source revisions，禁止 lazy fetch、互動登入及 network protocol。沒有執行 installer／App、解包到磁碟或變更候選。

下列「待複核命中」包含不同掃描層次對相同內容的重複記錄，不能當成獨立個資人數或確定洩漏數。NOTICE／上游作者聯絡資料、測試 fixture、二進位語法與其他字串依規則保守分級；沒有整個 vendor 放行規則。敏感命中原值及 context 只留遮罩、SHA、類別與範圍。

| family | target | 實際 bytes | exit | 已知定位 | 待複核命中 | 路徑／歸屬聯絡／email 或語法 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 28a | win32-x64 | 198710758 | 3 | 0 | 1659 | 21／203／1435 |
| 28a | darwin-arm64 | 158243330 | 3 | 0 | 245 | 23／134／88 |
| 28a | darwin-x64 | 162698973 | 3 | 0 | 250 | 23／134／93 |
| 94b | win32-x64 | 198684916 | 3 | 0 | 1659 | 21／203／1435 |
| 94b | darwin-arm64 | 158217435 | 3 | 0 | 245 | 23／134／88 |
| 94b | darwin-x64 | 162673078 | 3 | 0 | 250 | 23／134／93 |

六包合計 **1,039,228,490 bytes**，與原宣告一致；沒有重包、改名或改 sidecar。實際完整 SHA／檔名見 [B1 manifest](evidence/b1-b2-20261213/b1/manifest.json)；每列 summary 包含實際 exit、時間、Python 版本、命令範本與原 stdout／stderr SHA。每包對已配置的 40 字元歷史定位在 ASCII／UTF-16LE／UTF-16BE 的結果均為 0；公開資料只記其摘要，不重列定位。

`exit 3` 表示取證完成並保留 review 項目。每包的技術 gate 為 `PASS_ACTUAL_CONTAINER_SOURCE_IDENTITY_AND_KNOWN_LOCATOR_GATES`；token／private-key 規則沒有命中，仍不能證明不存在秘密。Email-like、home-path-like、著作權聯絡資料及 opaque PE／Mach-O／WASM／模型／影像保留各自待核狀態；指定 SOURCE ZIP／Mac TAR 以外的其他嵌套封裝（如 DOCX）沒有全面展開或作語意驗收。

完整 redacted 記錄採小於 200 KB 的 JSON 分片，含每片 SHA、JSON pointer／順序及原始完整報告 SHA；已實際重組為原 LF／CRLF bytes 並核對。這些是記錄，沒有上傳安裝包、圖像、私有 needle 或原始 context。原始 stdout／stderr／fixture log 只留本機，公開附件保留實際執行 JSON、exit 與 log 大小／SHA；原始 log 不提交。[reader 用途／再現命令與格式邊界](../tools/verify_release_candidate_readonly.md)及 [分片／重組說明](evidence/b1-b2-20261213/b1/README.md)供監工逐項查核。

迭代失敗與原型版本分開保留收據：早期私有輸入 schema 不符、Mac symlink／路徑表示拒絕，修正後才做最後同一凍結 SHA 的六次執行。先前版本的技術 PASS 不充作本次最終結果。新 20 fixtures 只驗 reader 的邊界與拒絕條件；未重跑舊 27＋11、683 序列、tsc/build 或既有 audit。

授權取證限於實際內嵌 notices、設定、對應來源內容／metadata 及固定 dependency 檔案綁定。九項已批准非 build 媒體排除、等效 TAR serialization 與來源 EOL 的限定比較逐筆記錄；先前 Windows 三項 notice EOL 附註仍保留在 c535 證據，不延伸為所有 raw bytes 相同、完整 npm tarball 證明或法律意見。

# 3. B2：公開包與歷史 Git 影響

[B2 六主包矩陣](evidence/b1-b2-20261213/b2/b2-six-published-main-source-impact-summary-20261213.json)重新讀取已授權本機現存原檔，完整大小／SHA 與當次 GitHub Release asset digest 相符。沒有下載新主包或掃私人目錄。

| 已公開版本 | 本次實讀主包 | 內嵌 SOURCE 中歷史參照 | 四 QA 工具家目錄特徵 | 兩種已知原始前綴在 SOURCE 全成員中的命中 |
| --- | --- | --- | --- | --- |
| b6，Release `477626135` | Windows／Mac arm64／Mac Intel，各一份 | 每包 1 | 每包 0 | 每包 0 |
| 75eb，Release `474699740` | Windows／Mac arm64／Mac Intel，各一份 | 每包 1 | 每包 0 | 每包 0 |

兩種前綴是原始路徑的位元組／轉義表示，不代表兩名使用者。此表只證明上述六個主包的 SOURCE 範圍；沒有將兩個 Release 全部 28 附件或 opaque runtime 宣告為全面乾淨。原本「b6 Windows 未讀」屬舊 c535 時點，本輪已補實讀；C8 尚未發布的 Windows 保留原 HOLD，未因此重包或新增發布。

[B2 Git 證據與評估](evidence/b1-b2-20261213/b2/README.md)分開記錄 GitHub connector 與無 Authorization／cookie 的匿名 HTTP 讀取。匿名歷史 commit、tree 及四個 QA 檔案皆 HTTP 200；四檔家目錄路徑特徵依序 **1／2／2／1＝6**，修正比較來源為 **0／0／0／0**。兩個通道的內容 SHA／計數相符。公開附件不包含舊 commit／tree／blob 定位、原路徑、URL、node ID 或 base64 內容。

觀測 10 個分支、4 個 tags 的直接 tip 沒有等於被遮罩歷史 commit；8 次 compare 請求均 404，因此所選 main／PR／tag／包 source 的 ancestry 為 **UNKNOWN**。本機缺該物件、直接 tip 0 或 compare 404 都不足以稱它 dangling／cache-only；尚未證明完整 graph、fork、PR refs 的可達性。

新六包 literal 0 只能限定當次掃描；仍存在的 safeSourceRef／baseline／歷史關係也可能讓人繼續發現舊 Git 物件。本輪不修改已接受的歷史快照、不宣稱新來源已使舊 Git 消失，不為此再重包六份候選。

# 4. 唯一推薦的下一個公開動作

**申請總監一次批准：只在 b6（`477626135`）與 75eb（`474699740`）兩個現存 Release body 頂端追加同一段遮罩警示，保留原文為精確 suffix、全部 28 附件、tag、名稱、draft／prerelease 與 targetCommitish。** 不新增 binary、不撤回附件、不挪 tag，也不改空白歷史頁面或 Git 歷史。

[精確警示文字](evidence/b1-b2-20261213/b2/proposed-release-warning-prefix.md)與 [v2 操作提案](evidence/b1-b2-20261213/b2/b2-release-warning-proposal-20261213-v2.json)已列兩頁 before／planned-after body SHA、tag target、每個 asset ID／檔名／大小／digest、預檢／讀回與條件回復。原 body 及完整 after payload 私下保存，不提交原始 API 載荷。同行已複核提案 v2，`PASS_WITH_SCOPE_NO_BLOCKING`。

這個 batch 有兩次獨立更新，**沒有原子性**。任何 timeout 先 GET 判定實況；只允許在讀回 body 仍是本批精確 planned SHA 時，於技術失敗後嘗試恢復該頁私下原文。第三種 body／未知狀態停止覆寫，逐頁記錄 PARTIAL／UNKNOWN；回復失敗同樣讀回與報告，不宣稱全有或全無。文字回復也不能收回已讀內容或 caches。

前後 SHA 讀回屬 client-side guard，**沒有驗證服務端 compare-and-set 保證**；GET 到 PATCH 的間隙仍可能覆蓋其他人的並行編輯，回復亦有同樣風險。[併行風險補充](evidence/b1-b2-20261213/b2/b2-release-warning-concurrency-addendum-20261213.json)與 v2 共同定義本案批准範圍：先確認沒有已知並行編輯者，出現 drift／並行跡象即停止 `CONCURRENCY_BLOCKED`。這些措施降低風險，仍不能消除未知競態。

警示能讓使用者立即知道已確認的來源參照風險，對既有下載的干預較小；它不清除歷史內容，亦可能增加風險注意度。因此不公開 locator，並將附件撤回／新 identity 替代包／owner 私下 Support 評估／Git 歷史改寫各自保留為後續獨立選項，風險與可逆性見 B2 評估。GitHub 官方說明：[敏感資料清理可能涉及舊 SHA、PR、fork／clone 與協作影響](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)；[Release 標題與文字可另行編輯](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)。這些文件不保證 GitHub Support 會接受本案或能收回所有副本。

執行能力也有界線：目前已連接 GitHub 工具未提供 Release PATCH，已檢查本機無 `gh`；其他既有授權 API route 為 `NOT_PROBED`。沒有讀取憑證、安裝工具、改權限或開啟前景登入。若總監批准，先確認既有授權 write channel 與當時 workflow／before 狀態；沒有可用 route 就回報具體阻塞，不以現有讀取 connector 冒稱可寫。

# 5. 完成與仍受阻範圍

| 項目 | 本輪結果 |
| --- | --- |
| 六個既有歷史重建候選 | 保留原 bytes／名稱／SHA；無重建或上傳 |
| 獨立實作本機讀取、再現程式、六份遮罩完整記錄 | 完成；凍結同一 source SHA，實際六次 exit 3 |
| 外部監工實際完整 bytes 的安全存取與獨立掃描 | `INDEPENDENT_BYTES_ACCESS_BLOCKED`；不以本機代理複核冒充正式驗收 |
| 六包隱私／授權最終驗收與 binary 發布 | `BINARY_PUBLICATION_HOLD`；分級命中與 opaque 邊界尚需核對，未獲總監具體 binary 批准 |
| b6／75eb 精確影響、歷史 Git 匿名可達性與選項 | 完成限定取證；完整 ancestry／所有衍生副本 UNKNOWN |
| 兩 Release 警示文字公開 | 已備妥可複核 v2 提案，`PREPARED_NOT_EXECUTED_REQUIRES_DIRECTOR_APPROVAL` |
| Windows 安裝／升級、最小化、快捷鍵、Webex／自然度 | 本輪未做前景或真機驗收，既有缺口保留 |
| Mac 免 OBS／簽章／公證／arm64 與 Intel 真機 | 本輪未施工或驗收；缺 Mac／簽章資源的條件保留 |
| main 合併、Release／tag／附件變更、Support、歷史改寫、付費 CI | 全部未執行 |

下一個需要總監決策的項目只限第 4 節明確兩頁警示 batch。B1 的正式 bytes 存取障礙獨立列出，不要求使用者重做盤點、重貼需求、先公開 binary 或為本輪啟動前景。
