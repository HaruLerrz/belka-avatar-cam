# 1. 本輪結果與範圍

2026-12-14，依 PR #3 正式工單進行唯讀雲端核查與可逆本機修補。**六份隱私修補候選已製作並完成限定實包驗證。舊 Git 物件及既有公開封裝尚未修復，整體隱私善後尚未結案。**

正式工單：https://github.com/HaruLerrz/belka-avatar-cam/pull/3#issuecomment-7684241649 。開始時 PR #3 head `82b5cda95dc685851c148bfa5c086212790170d4`、base `PR3_INITIAL_BASE`，Draft/open/unmerged；main `2f41154ab6d99ead61cae034cde3b73b7abb8cbb`。舊報告章節 9–10 及 2026-12-14 已發布六份歷史 SANITIZED_REBUILD 的證據保留，不回寫歷史狀態。

## 2. 舊 Git：既有證據與新增核查

沿用原稽核七個受影響 blob、十處私人家目錄特徵與作者聯絡資訊。本輪七個不同 blob 均匿名 HTTP 200，Git blob 身分及內容 SHA256 與已連結 GitHub connector 讀取交叉一致；可讀範圍含直接物件請求。受控原值與精確定位對照均留在 ignored 本機資料，本文及公開附件只保留遮罩與別名。

現存 12 heads、6 tags、11 PR refs，共 29 aliases；固定路徑的 13 次提交變更將七個 blob 連到一個保留 PR ref，同一 PR 另有一個 merge metadata 入口可追溯舊 seed。其他 28 aliases 的 compare 回應為 `NO_COMMON_ANCESTOR`，保留 UNKNOWN，不能當成已證明全部不可達。本輪親讀 13 次提交的 26 個 author/committer 聯絡欄位是下限；原稽核的 157 次提交／314 欄位是原先範圍，兩者不可混用。目前受查的本機 Git 物件資料庫無法讀取這七個舊物件，GitHub 仍可讀；這不代表其他本機備份或雲端已清除。

本輪限定內容未發現實際憑證或私人照片；這不代表全倉庫所有 Git 物件均已完整驗證。路徑及聯絡資料的識別風險與真正秘密分開；沒有證據支持急迫的帳密外洩判定。GitHub Support 是否受理這類路徑／既有公開聯絡資料仍未知。

[Git 影響矩陣](evidence/privacy-aftermath-20261214/public-git-history/history-impact-matrix-20261214.json)與[遮罩 Support 草稿](evidence/privacy-aftermath-20261214/public-git-history/github-support-request-masked-draft.md)含方法與限制。

## 3. 舊公開封裝：精確受影響範圍

六份舊主包（b6、75eb 各 Windows／Mac arm64／Mac Intel）的本機完整位元組均以新鮮 whole SHA256 綁定當前 GitHub 附件與既有實包 CRC／逐檔 SHA 證據。六包內 SOURCE 都含同一條已知敏感歷史參照，範圍由兩份 b6 Mac 擴充為這六份舊主包。這是可追溯歷史的間接導路，受查範圍內沒有直接私人家目錄／聯絡原值命中。

差異導向補查六包外層小文字資料與跨家族參照為零；20 份既有小附件身分與 GitHub 一致。 原兩版各 14 附件實際是三個主包、一個 Light、十份小 metadata，沒有獨立 SOURCE.zip。兩份 75eb Mac receipt 另有精確歷史包身分導路；其 raw／decoded JSON 的指定私人原值為零，與直接私值洩漏分開。[兩收據補證](evidence/privacy-aftermath-20261214/old-two-receipt-route-supplement-20261214-v1.json)固定這個範圍。共用 Light 依原完整性證據與 37 個必要來源／provenance 成員補查；其三個 revision 皆為已宣告的 LivePortrait 上游，保留原樣，不因此重建大型 runtime。一般合成測試路徑、模板、上游授權／維護者聯絡資料有分類；未把它們算成使用者個資。二進位語意仍有不透明範圍。

## 4. 已完成的本機修補

- b6 r2：零父提交來源 `f54437f566aef8eda675cba6cb49705367627573`，FP `152c72e1db01e1676ccfe2f580d306778331f7fde369cbdbd45b99002499322d`。
- 75eb r1：零父提交來源 `89375a25a2b9f35ddda6477058df3ac6cfcb354d`，FP `269fe7d25bd5bcdf86b4b3f2c34c6b0a0175125c57226eab6ea2ef62965b3720`。

兩個本機根提交只使用公開別名與 noreply metadata，尚未推送。保留原家族的 225／218 個功能來源檔案 raw bytes 與 mode、lockfile、原包三項 raw pins；三項 pin 的 LF／CRLF 表示差異有明記，沒有把它們算成功能變更。新來源清單 414／392 檔；22 組已知私人／歷史導路及當前路徑的 UTF8／UTF16／JSON slash 變體皆零命中。

b6 初版來源另發現兩處真實間接導路，已在 r2 最小修補；MIT notice 全文不變，r1 及收據保留為 blocked。沒有因文字偏好重做兩族或重封既有歷史六包。

六份新候選以新來源 ZIP、SOURCE-CLEANUP-PROVENANCE、新 build-info／bootstrap identity 及既存來源 notice 取代舊身分資料；原 App compiled/runtime 逐檔保留。Windows 安裝器以原 UI2 C# 程式碼重新編譯新身分，編譯前後 disk/source archive 一致性及編譯器 SHA 均有綁定，未執行安裝器。`compiledCodeRebuilt:false` 僅指 App compiled；Windows stub 有明確另列重編。

本輪採 metadata-only repack，原 App package 的五欄 raw bytes 保留；來源中的 full-builder 入口會增加 source marker，兩條入口 metadata 不完全相同，不宣稱整包 bit reproduction。新增 provenance 與 receipt 帶新身分，不偽裝原始舊包。

[最終來源收據](evidence/privacy-aftermath-20261214/cleanup-final-source-readiness-20261214.json)；[六候選固定清單](evidence/privacy-aftermath-20261214/cleanup-candidates-six-20261214-v1.json)；[16 附件交付清單](evidence/privacy-aftermath-20261214/cleanup-delivery-sixteen-20261214-v1.json)。六個主包總計 1,033,945,826 bytes，含十份小附件共 1,040,817,735 bytes；每檔均小於 200,000,000 bytes。資料留在本機，不修改既有 delivery.json。

| 家族 | 平台 | bytes | SHA256 |
| --- | --- | ---: | --- |
| b6 | win32-x64 | 197570755 | 30b85b3f4263d0f464e0018630b547bd77f5678405a5665d436856011c67dd2f |
| b6 | darwin-arm64 | 157607555 | ac93e5144359dc4790d1e97d355dcb583b5fa62d98b9d64665683cbeddcfdfaf |
| b6 | darwin-x64 | 161909109 | fb4cc7387cf7f509ea8eae9105c75871526dc488cf07d107359a565c41853f4e |
| 75eb | win32-x64 | 197494113 | 60336e6375fc02eae0ac5a01b0aad8b939f9f96abf7967fd25e176cbf65aa22e |
| 75eb | darwin-arm64 | 157531369 | 043e52aae1190183602e36ea9ef7c0f55f6aeeac213e561d01621674ae93c471 |
| 75eb | darwin-x64 | 161832925 | fdc395aee1660a1e50caaca43094214ef22fe18de3c3b7aa451b332a84b9d6dd |

## 5. 驗證與未完成界線

六包均由另一份唯讀 reader 在同一本機 Windows 環境實際讀取完整 bytes、逐成員 CRC／SHA、mode／links、SOURCE／Git／compiled maps 綁定及 metadata 差異。實際 verifier exit 3 代表技術範圍通過並保留限制；六包已知 22 組命中皆 0，不宣稱全面隱私或外部監工已重新下載完整安裝包。

首份 Windows 使用原 frozen reader，完成 524.672 秒的有效結果不重跑。後五份只增加保守無命中預篩；任何可能命中仍交原 regex，三份合成資料的 ordered hits、alias、offset、context SHA、seen 與 stream facts 全等，相同 13 個契約案例也通過；原 gates 不變。所有新候選的完整實包結果均另行完成。

每包 14 筆 generic 結果以實際來源／offset／context SHA 分類；5 筆為 Team ID 模板語法，9 筆為合成測試 profile／redaction 輸入。相同 context SHA 沿用既有判讀，沒有新的具體重大私人資訊阻擋。原 maps 每家族五份，b6 有 171 個 source binding、75eb 有 168 個；保持 raw compiled maps，sourcesContent 只允許 raw／既有 EOL 表示綁定，不混用數量。

[獨立實包摘要](evidence/privacy-aftermath-20261214/cleanup-six-independent-safe-aggregate-20261214-v1.json)、[最終 16 附件驗證清單](evidence/privacy-aftermath-20261214/cleanup-delivery-sixteen-20261214-v2.json)與[總結果 JSON](evidence/privacy-aftermath-20261214.json)綁定實際 report／execution SHA。未公開的大型原始 reports／raw logs 留在受控本機。

沒有前景操作、安裝／升級、Mac 真機、相機或 Webex 實測；本輪未擴充真人自然度或已安裝容量的驗收，也未重跑大型產品測試。來源 helper 的六個限定合成案例沿用既有結果；b6 r2 改動只追加 canonical source/provenance 親讀，reader 的 13 個合成契約案例實跑 exit 0。這些皆不代替實包檢查。

產生器五次在完整結果／收據已落盤後 idle hosting shell 未退出，後以 Ctrl-C 收尾為 wrapper exit 1；一件為 clean exit 0。明確保留[launcher 附註](evidence/privacy-aftermath-20261214/cleanup-production-launcher-supplement-20261214.json)，不將 wrapper 結果冒充成功；實包正確性另由獨立 reader 判定。

## 6. 尚未執行的雲端處置

現存 44 個公開附件全部保留，其中已完成歷史安全重建 16 個不重包、不撤銷。舊七個 Git 物件與舊六包仍可讀，沒有 force-push、改寫遠端歷史、刪除／替換附件、合併、發布新 binary、送 Support 或付費 CI。

完整可執行方案已固定兩個新 source root／branch／tag、16 檔大小與 SHA、兩頁 create／publish payload 及兩個舊頁精確 append。見[方案 v2](evidence/privacy-aftermath-20261214/public-next-steps-plan-20261214-v2.md)及[白名單與 payload 雜湊](evidence/privacy-aftermath-20261214/public-next-steps-plan-20261214-v2.index.json)。v2 凍結時的 reader PENDING 已由[技術條件關閉收據](evidence/privacy-aftermath-20261214/cloud-plan-technical-gate-closure-20261214.json)及本頁最後實包證據關閉；雲端授權仍未取得。兩個舊頁 body 新鮮讀回 SHA 與 before guard 一致；實際執行前仍須再次讀取，不宣稱 server CAS。

真正需要額外批准的最小批次是 A（發布兩個新零父來源與 16 附件）、B0（兩個舊頁只追加乾淨入口）、C（私下 Support 申請處理既知舊物件／PR 保留入口）。只增加下載入口無法消除舊 Git 曝光；GitHub 是否受理、實際 purge 範圍及 PR diff 影響仍需官方確認。C 送件同意不涵蓋未知不可逆清除、額外 history rewrite 或 force-push；沒有假稱目前存在可自動送件的 Support API。帳號登入／官方受理能力尚未實際執行驗證。

[可選資產退役備案](evidence/privacy-aftermath-20261214/optional-old-assets-retirement-plan-20261214-v1.md)精確列出六個舊主包及兩個舊 Mac receipt 的八個 asset ID、bytes、SHA、新替代角色及失效下載影響；兩個 Light 與其餘 18 小附件保留。它只作具體決策材料，不包含在 A／B0／C 的最小請求內，也不自行刪除原附件。既有歷史安全重建六包維持原發布與限定驗收。

PR Conversation 的本輪結果及新文件只提供遮罩證據；未公開原值、raw logs、私人精確 locator 對照或未授權候選 binary。只有完成明確核准的雲端處置與讀回驗證，才能宣稱相應公開面已修復；本機候選與報告完成不等於整體結案。

[唯讀 reader 的凍結來源、六份 actual execution 收據與公開白名單](evidence/privacy-aftermath-20261214/public-cleanup-reader-v1/index.json)可逐檔核對；[公開匯出總索引](evidence/privacy-aftermath-20261214/public-export-index.json)固定本輪文字附件的 bytes／SHA。
