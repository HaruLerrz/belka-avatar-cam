# 1. 補查結論與範圍更正

原兩版各14附件實際為 **3主包＋1 Light＋10小型 metadata**，沒有 standalone SOURCE.zip。私有路徑表也沒有ZIP路徑；不尋找或重造不存在的來源包，不碰歷史 clean28／94及本輪新SOURCE。舊公開專案SOURCE在六主包內，沿用已完成的逐member SHA／Git與內容讀取證據。壓縮容器的physical bytes零命中不代表展開內容零命中。

本輪只實際重讀兩個75eb Mac receipt，共521878 bytes。原家目錄、舊seed完整值及7blob完整值在raw／JSONdecoded皆0；兩份的repack／來源包metadata仍含精確歷史fingerprint參照，屬於**間接歷史導路**，不能直接稱為含私人值、照片或可用秘密。精確欄位與value SHA見[補證](old-two-receipt-route-supplement-20261214-v1.json)，原值僅在ignored私有對照。

# 2. B1獨立選項，尚未授權

此案不包含在原最小A／B0／C批准內。若總監另選退役，最多只刪下表8個確切asset；不刪Release、tag、Git歷史或其他檔案。A的新16檔須先通過實包reader、公開並驗證替代下載，頁面先顯示精確退役及替代入口。現在沒有執行。

| asset ID | family／角色 | bytes | SHA256 | 新cleanup替代角色 |
| --- | --- | ---: | --- | --- |
| 853780841 | 75eb / darwin-arm64 / MAC_RECEIPT | 261348 | `c38427688b12f4e9922d0a493c71f6779837cb34bfdee821f7913658dbc33659` | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Apple-arm64-candidate.receipt.json` |
| 853780912 | 75eb / darwin-x64 / MAC_RECEIPT | 260530 | `8d5d15766cb677167834f3aa9488f73a64505696e9c61ed7cdf78b0e617cadc6` | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Intel-x64-candidate.receipt.json` |
| 853783234 | 75eb / darwin-arm64 / MAIN_PACKAGE | 158235346 | `55cbfe5c03caa02aff4acc56faa484204f82d21ca5d1b93a01ea5eba6770f170` | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Apple-arm64-candidate.zip` |
| 853785546 | 75eb / darwin-x64 / MAIN_PACKAGE | 162690993 | `ea66014ec6958b2e6751e9b821b157f745063bc81b9000723228841b9c9898b6` | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Intel-x64-candidate.zip` |
| 853781124 | 75eb / win32-x64 / MAIN_PACKAGE | 198701029 | `696450649dbcb18412931e0608506494096ed683f6980de0284cadc3b0f31083` | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-win32-x64-Setup.exe` |
| 863502059 | b6 / darwin-arm64 / MAIN_PACKAGE | 158388930 | `88b5935c387189fcdc3b81f8524d72f1f6504dea187950587c26ada7578e5c71` | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Apple-arm64-candidate.zip` |
| 863503652 | b6 / darwin-x64 / MAIN_PACKAGE | 162844580 | `aadeb6e35441d1c3f1267e05efe84b372458239e2f26dd31b04647a14c270b15` | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Intel-x64-candidate.zip` |
| 863500520 | b6 / win32-x64 / MAIN_PACKAGE | 198855274 | `346298a6fc32313edf89a219c85019440d8ff37b7b25cafe6b2064094d9e1ea1` | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-win32-x64-Setup.exe` |

原檔名以alias／name SHA保護，確切原名、membership與metadata留在受控對照；[JSON方案](optional-old-assets-retirement-plan-20261214-v1.json)列出新替代檔的bytes／SHA、全20個保留asset ID及fresh guards。

# 3. 保留、後果與停止條件

**2 Light＋18小metadata預設保留**，歷史clean16與所有原Release／tag保留；此保留是scope決定，不代表所有內容已取得通用隱私PASS。若A新增16後再精確刪8，總數由60變52，原兩頁附件由14／14變11／9。舊六主包及兩receipt下載URL會失效，原checksum仍可作歷史紀錄；頁面須明示不要把它當成仍有原包可下載。

fresh GET須核8個原asset ID／原名／release membership／bytes／digest／state及保留集合；不同即停，不以同名其他ID替代。非原子操作逐件留journal；timeout先GET，不盲重試。刪除不能還原原asset ID，不自動重上傳；受保護本機原檔不改。Git物件、作者聯絡資訊、cache、fork與外部下載副本不會因刪附件消失，仍與C分開。

沒有新網路、雲端刪除、主1GB掃描、Light重掃或重包。原六個新cleanup包的有效性不因這個舊metadata補證被推翻。
