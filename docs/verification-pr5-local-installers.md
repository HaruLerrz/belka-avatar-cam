# PR #5：三平台開發預覽交付與發布

日期：2026-12-11。這份補充記錄初次 source-only 交接之後，依使用者要求實際製作的候選包。原固定交接 `c6c2144bbaec9360d086f773fae5bbf94a46ffd0`、672 項回歸及 24 次 hidden 啟動仍保留當時的身分；新包不會被寫成當時已有。

## 1. 當前交付狀態

Windows Setup、Mac Apple Silicon 與 Intel 候選 ZIP 已在本機產生，三份整檔大小與 SHA-256 均已實物讀回。**本批已完成限定靜態審核，保留三項授權文字換行附註，並於 2026-12-11 03:23:09 UTC 發布為 [b6 開發預覽版](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-b6e7b2a5ead7)。14 個附件的大小／伺服器 digest 均與固定上傳清單一致，獨立匿名核對通過；發布不代表真機驗收。** 既有 75eb 雲端發布與附件未被覆寫或退役。

| 平台 | 候選檔名 | bytes | SHA-256 |
| --- | --- | ---: | --- |
| Windows 11 x64 | `belka-avatar-cam-0.1.0-dev.6-b6e7b2a5ead7-win32-x64-Setup.exe` | 198,855,274 | `346298a6fc32313edf89a219c85019440d8ff37b7b25cafe6b2064094d9e1ea1` |
| Mac Apple Silicon | `belka-avatar-cam-0.1.0-dev.6-b6e7b2a5ead7-macOS-Apple-arm64-candidate.zip` | 158,388,930 | `88b5935c387189fcdc3b81f8524d72f1f6504dea187950587c26ada7578e5c71` |
| Mac Intel | `belka-avatar-cam-0.1.0-dev.6-b6e7b2a5ead7-macOS-Intel-x64-candidate.zip` | 162,844,580 | `aadeb6e35441d1c3f1267e05efe84b372458239e2f26dd31b04647a14c270b15` |

本機交付清單為 **14 檔**，包括上述三份主包、沿用原版 Light，以及必要指南／收據／完整性 metadata。最終唯讀 checker 為 `PASS`、`issues=[]`；其指定範圍 `stalePackageBytes=0`。本報告列出固定三主包的大小與 hash，指南微調不改動主包或包內來源；此 checker 本身不是雲端或全磁碟掃描；其後的實際發布核對另記第 5 節。

Windows 檔案是包含安裝流程的完整 Setup，不是中間 payload ZIP；本輪未執行新 Setup 安裝。Mac ZIP 各含相應架構的 App 候選，沒有專案簽章／公證或真機可用性背書。一般使用者不需自行編譯來源或組裝 runtime。

## 2. 套件來源與歷史

- 包內 app source：`e53515ed04f76e8a90d40cb88095c458fdb55a45`。
- production fingerprint：`b6e7b2a5ead75350454945407fd8297c2eac63340e91a49e36545c71c193777a`，135 個 production files；視窗短碼 `b6e7b2a5ead7`。
- 後續文件提交與包內程式來源分開追溯；只改文件不會把新文件 head 偽裝成已封裝的 source。
- 初次 source-only 交接時沒有新安裝包，這項歷史維持原樣。其後第一批候選因 canonical packager 尚缺專案 MIT／Undici notice，且 Mac 上游來源 TAR 仍含九項 demo／測試媒體而退回；那批不作為交付成果。
- 本批修正 canonical 流程並重製：完整保留舊安全包的 MIT／Undici notice；僅從兩個固定上游來源 TAR 移除指定四個 GIF、五個 JPG，保留其餘來源、授權與對應排除清單。沒有裁剪 Electron、改動原生鏡頭／模型位元組或將原始上游壓縮檔冒充修改後檔。
- 各來源 ZIP 以其所在包的收據獨立記錄 hash。`source_snapshot(timestamp)` 使用該包時間戳；同一 commit 的來源檔相同，不保證跨平台 ZIP 容器的 SHA 一定相同。

## 3. 已做與未做的驗證

- 三主包的實際整檔 bytes／SHA 與各自收據一致。封裝工具記錄 Windows SFX/payload 337 entries、展開 441,902,925 bytes；Mac 記錄 CRC、entry SHA、對應架構及 14 個相對 symlink 通過。這些屬靜態檢查。
- 固定輸入核對與 CPU installer 18/18、CUDA 模擬 installer 8/8 通過。CPU 入口／CPU manifest 使用明確 CRLF 例外，與已發布固定 pin、CUDA 基底及共用 manifest provenance 一致。
- publication helper 的 11 項 focused tests 通過、零跳過；獨立讀回證明兩份 filtered TAR、排除清單、專案 MIT 與 Undici notice 與舊安全 75eb 原位元組一致。此項是 source/helper 範圍，不代替重製包最後稽核。
- 最後實包審核：`PASS_SCOPED_STATIC_WITH_THREE_EOL_NOTES`；收據 SHA-256 `5aa654af1908a84783f59a8009250d226ff988d5876de52676c4e739257cbcdf`。遞迴讀取 3,185 個檔案項目、1,148,777,470 bytes；CRC／member SHA 與封裝中的 dist 綁定通過。三份來源 ZIP 各 515 個來源檔，raw 檔案清單與 clean checkout 相符，依 Git 規則正規化後對應 `e53515ed…` 的 immutable commit。
- 指定憑證、目前擁有者本機私徑及私人檔名阻塞模式為 0；非預期影像／影片為 0，三份影像均符合已知官方 mask。一般 home-path 65、email 1,996、data-image 18 仍是候選標記，不能把「指定阻塞模式為 0」寫成所有內容不存在個資、秘密或任何風險。
- 原始掃描維持 `REVIEW_REQUIRED`：它發現下列三個 Windows notice raw bytes 不同。另有逐檔獨立複核，確認只將 LF 改成 CRLF，全文與條款／版本均未變，新 raw bytes 對應 `e53515ed…` clean checkout 的來源檔。**不是全部 notice raw bytes 相同。**

| Windows notice（相對 `resources/licenses/`） | 原 bytes → 新 bytes | 對應來源 |
| --- | ---: | --- |
| `Microsoft-Windows-Camera-MIT.txt` | 1,162 → 1,183 | `native/windows/LICENSE.microsoft.txt` |
| `native/CppWinRT-MIT.txt` | 1,141 → 1,162 | `native/windows/licenses/CppWinRT-MIT.txt` |
| `native/WIL-MIT.txt` | 1,162 → 1,183 | `native/windows/licenses/WIL-MIT.txt` |

上述僅接受三組已列明的新舊 SHA；未將其他 notice 差異概括放行。這是指定檔案、格式與模式的靜態範圍，不是全面安全或法律保證，亦不等同實機驗收。

- Windows 新 Setup 安裝、保留既有 data、可見 UI、虛擬鏡頭／Webex：**NOT_RUN**。
- Mac arm64／Intel 的 Finder 放置、Gatekeeper、App 啟動、CPU 製作、鏡頭／Webex：**NOT_RUN**。專案簽章／公證未完成。
- 舊 hidden benchmark 只適用原條件與公開來源的 synthetic fixture，不替新安裝、私人 profile、三平台真機或真人自然度補驗收；OS cache-cold 仍未測。

## 4. 保留與下一步

既有已發布 Release、tag、附件、安裝程式、人物資料與模型，以及最終 14 檔交付均保留。僅清理本輪自行產生、已退回的四個大失敗輸出，合計 723,967,728 logical bytes；保留其小收據、失敗原因與已提交來源。這次沒有退役舊發布、安裝、相機、會議或付費 CI 操作。限定本機靜態稽核後，本批已另建 GitHub prerelease；沒有覆寫舊發布、合併 PR 或更動 main。實機驗收仍依有效範圍另行處理。

工程量測見[啟動與容量驗證](verification-startup-footprint.md)，留存規則見[版本保留規範](release-retention.md)。平台操作仍依[Windows 指南](windows-dev6-guide.zh-TW.md)與[Mac 候選指南](mac-candidate-guide.zh-TW.md)。本報告只連 repo 內文件；本機原始 log／退回批次不建立公開下載假連結。

交付清單 checker 最終收據 SHA-256：`680a909698f26395a081c9385a1291cc3bc9b843a02d2d3e5e9c00492cf6ce4d`；14 檔逐項 hash 清單最終收據 SHA-256：`ba209ee40a1d3142f225688cc60f6846f403fe5f0570f445497e8be6392caab8`。原始私有收據以 hash 追溯，不建立不存在的公開下載連結。

## 5. 實際 GitHub 發布核對

Release ID `477626135`，tag `v0.1.0-dev.6-b6e7b2a5ead7`，精確指向包內來源 `e53515ed04f76e8a90d40cb88095c458fdb55a45`，不是文件提交 `33f4addc…`。發布時間為 `2026-12-11T03:23:09Z`；`draft=false`、`prerelease=true`。14 附件合計 902,133,743 bytes，原始碼／本機候選／已發布狀態分開留存。

獨立匿名核對於 `2026-12-11T03:23:59.545179Z` 完成：14 件 server size/state/digest 一致、10 件小檔完整下載 SHA 一致、4 件大檔 HEAD 200／長度及 Range 206 各 4,096 bytes 可讀。沒有重新完整下載四個大檔，更沒有執行安裝程式或產品。

舊 75eb 的 14 件附件 ID／大小／digest 保留，28a／94b 原本的零附件頁與三個舊 tag 也未改動，沒有宣稱恢復已缺的歷史 binary。核對時 main 未動、PR #5 仍 open／Draft／unmerged；後續只有文件提交。

隨包 `delivery.json` 保持上傳前的 `GITHUB_RELEASE_PUBLICATION_PREPARED` 快照，不覆寫已發布附件；真正發布證據另見[去識別化發布回執](evidence/pr5-github-release-20261211.json)。Windows 新包實裝、Mac 真機、簽章／公證、Gatekeeper、相機及 Webex 等 NOT_RUN 邊界維持原樣。
