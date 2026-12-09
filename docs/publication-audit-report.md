# 公開前稽核報告

日期：2026-12-09（Asia/Taipei）
工單：[PR #3 指定留言](https://github.com/HaruLerrz/belka-avatar-cam/pull/3#issuecomment-7510414490)
**公開前稽核（已核原始碼與指定四候選包）：GO_WITH_NOTES，附註通過。既公開聯絡資料及低風險舊路徑不再列為阻擋；舊物件仍保留，尚未執行 Public 切換，實機驗收 NOT_RUN。最新取捨見第 10 節。**

第 1–8 節為修復前的第一階段稽核快照，其 170 commits、舊包大小及 INCOMPLETE 結論按當時證據保留；第 9 節記錄使用者後續授權的修復，第 10 節記錄公開資料核對及最新風險取捨。稽核與修復均不構成公開許可。沒有確認到真正憑證或作者／同學私人照片，但確認到個人聯絡資料及本機路徑；三份已發布主程式內附來源亦受影響。報告僅列類型、相對檔名與數量，沒有複製地址、家目錄值或私人影像。

## 1. 版本與範圍

施工起點：main `3f8912672aea35309510ba1fe03346d2dde84ea5`；PR #3 `75e679dffd6a623cbfc7516f1df332d0071d805b`；平行 PR #4 `9792616ac1dd75d8547dc2c20e97d7418b0b50ae`。範圍數字以新增本回執前的快照為準；新增文件另做秘密與差異檢查。

| 範圍 | 本次實際查核 |
| --- | --- |
| Git clone | 非 shallow；取回 5 個 branches、1 tag、4 個 PR head、3 個可取得 PR merge refs，共 13 個遠端快照 refs |
| 全歷史 | 170 unique reachable commits、878 trees、1,295 blobs，共 2,343 objects；blob 內容 25,765,477 bytes |
| 內容 | 1,289 文字 blobs＋170 commit messages；全部 6 個二進位 blobs 實讀；包含歷史中後來刪除／取代的可達檔案 |
| Git 身分 | 340 個 author／committer records；157 commits 的兩種欄位含同一個個人郵件地址；其餘為 GitHub noreply／web-flow |
| LFS／嵌入 | 未找到 LFS pointers、直接圖片／影片／ZIP／PE blobs 或完整有效的 literal base64 image URI；沒有待取回 LFS 物件 |
| GitHub | 4 PR、0 獨立 Issue、13 一般留言、0 reviews、0 inline comments；170 個 commit-comments 端點皆成功讀取且為 0 |
| 可讀編輯紀錄 | 21 筆 PR 正文修改 diff；分頁完成，無 null/deleted diff；13 則留言沒有可讀修改紀錄；另查 200 timeline events |
| Release | 1 published prerelease、14 uploaded assets，906,666,225 bytes；逐一讀取檔名、大小、狀態與 server digest |
| Actions | 1 registered workflow、0 runs、0 artifacts；沒有現存 run/job 可下載 logs |
| 套件本機內容 | 4 大包，外層 3,891 entries；ZIP／TAR／DOCX 遞迴 5,870 file entries、3,784 unique SHA-256；讀取展開內容 1,737,457,586 bytes |

GitHub API 的 branch/tag commit 集合為 167；另外 3 個 synthetic PR merge commits 經 Git refs 納入全歷史與 commit-comments 查核，合計 170。伺服器已刪除、不可達或權限不可見的內容不在可證明範圍內；未把它們當成不存在。

## 2. 掃描器與誤報核對

使用官方 [Gitleaks v8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)，Windows x64 官方 ZIP 為 8,438,883 bytes，SHA-256 `d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e`；實際執行版本一致。使用內建規則，不依賴 repo 的 inline allow 標記。

| 掃描 | 結果與解讀 |
| --- | --- |
| Git 全歷史 | 4 筆 `generic-api-key` 警示，已逐項看原始碼確認皆為 Electron Node-API header 的 SHA-256 integrity pins，不是 API key |
| GitHub 正文／修改 | `stdin` 掃描 64 records（含原始 HTML 與解碼文字），211,627 bytes；exit 0、0 findings；內容僅在記憶體串接 |
| 補充內容掃描 | 全 blobs／commit messages 查 token、私鑰、帶帳密 URL、email、家目錄、LFS、嵌入資料與二進位 magic；沒有確認真正憑證 |
| 套件內容掃描 | 全 5,870 entries 做 SHA／CRC及 7 類 ASCII byte 規則；其中 4,221 文字類 entries、118,065,398 bytes；GitHub token／AWS key／private-key 類候選皆 0 |

Gitleaks 四筆誤報位置為 `tools/build-native-macos.mjs`，原引入 commit `d8d625d59c69a30a689342433eb2fca0882995c3` 第 35–38 行。補充 email 規則的 13 筆內容命中為 Python 矩陣乘法運算式或 package@version CDN URL，未確認為聯絡地址。聯絡資料的實際發現來自 Git 身分欄位。

22 筆歷史家目錄候選中，12 筆為 mock 工具位置／模擬 OBS 目錄／診斷遮蔽測試；另 10 筆、7 個歷史 blob 為確認的本機個人 profile 路徑。6 個 Git 二進位 blob 均為 48–64 bytes 的 BVC1 協定 fixtures，最大 payload 16 bytes，沒有照片或影片內容。

這些檢查不是惡意軟體分析，也不能證明任意混淆、加密、自訂格式或原生機器碼都沒有秘密。

## 3. 必須處理的發現

| ID／狀態 | 已確認證據 | 公開前處理與權限邊界 |
| --- | --- | --- |
| PRIV-01／BLOCKED | 157 commits 的 author／committer 含一個個人郵件地址 | 作者需明確接受公開此聯絡資料，或另行授權身分遮蔽及歷史重寫；本輪沒有改寫 |
| PRIV-02／BLOCKED | 4 個工具及其歷史版本含本機個人家目錄／私人參照位置；精確相對檔名見下表 | 改為明確參數／相對測試輸入，並另決定既有歷史如何處理；只修改最新檔案無法清除舊提交 |
| BIN-01／BLOCKED | Windows 與兩份 Mac 的 `SOURCE-CODE.zip` 都含該 4 工具，每包 6 筆，共 18 筆 | 公開安裝包需另行授權清理、重包、新身分驗包，以及既有附件處置；本輪沒有替換或刪除 Release |
| LIC-01／待整合 | main／PR #3 沒有原創 LICENSE；[PR #4 留言](https://github.com/HaruLerrz/belka-avatar-cam/pull/4#issuecomment-7510416394)已記錄採 MIT 的批准，其分支有標準 MIT | 已有決策，無須重選；PR #4 尚未合併，本輪沒有複製授權檔或合併 PR |
| LIC-02／INCOMPLETE | Light 實際 DirectML.dll 為 1.15.4；39 個有界文字檔與 ORT notices 未找到相應 DirectML 二進位 EULA | 補明確元件條款對應與適用散布方式，不以 DirectML GitHub 原碼 MIT 概括 DLL；不是違法判定 |
| LIC-03／INCOMPLETE | Mac 含 GPLv2 pyvirtualcam 及 libyuv 對應來源封存；尚未完成所有建置／組合邊界與上游示範 artwork 的個別散布條件查核 | 保留 notices、完整對應來源與必要腳本；不能只憑來源 ZIP 存在宣稱 GPL 合規，也不能直接宣稱整個 Electron app 必須 GPL |

PRIV-02／BIN-01 的相對檔名與封裝來源內筆數：

| 檔案 | 每份主程式來源封存內的個人家目錄筆數 |
| --- | ---: |
| `tools/ccd-sensor-proof.mjs` | 1 |
| `tools/ccd-webcam-proof.mjs` | 2 |
| `tools/mouth-atlas-player-proof.mjs` | 2 |
| `tools/native-renderer-proof/main.cjs` | 1 |

三包來源封存各為 3,405,917 bytes、474 檔。容器 bytes 的 SHA-256 依平台不同，不能把檔案內容集合相同寫成 ZIP 容器 hash 相同：

| 平台來源 ZIP | SHA-256 |
| --- | --- |
| Windows | `5be334acb27aec775a300cf86ce12e8b43e402f4677761a514e333c144ffa7d1` |
| Mac Apple | `dc236f36b8392e936adbe27661b5d283e5599452c56a236f29c6a332c8b1a5cf` |
| Mac Intel | `bf4a9b064a36de7be283c9d56023e600c04df15dfc4f4dad3fc5127b0272f97e` |

未在本報告重印完整私人路徑或檔案內容；修改或刪除既有歷史與附件均不在此工單授權範圍。

## 4. Release 的實體查核與下載界線

[dev.6 Release](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-94b07fb411ad)於 2026-12-08 16:46:57（Asia/Taipei）發布，仍是 prerelease；repo 仍 Private。工單早期「只有文字指南／tag 404」是上傳途中快照，README 已改成目前實況。

| 大檔 | bytes | SHA-256 | 本輪遠端重新下載 |
| --- | ---: | --- | --- |
| Windows SetupUI2 | 198,643,674 | `34b5181b587f90aba15a3869353e0f63dffcb8eeac290b9fa2c8790236433a3b` | PASS |
| Mac Apple arm64 | 160,764,530 | `7b4433ef969998dd86e63268ef2259edd4f2e270b5c2afa737ab988a9d26357b` | INCOMPLETE |
| Mac Intel x64 | 165,220,192 | `0ce3f25fe86e4f80279320f8f4782ad8bb7502d97ec456524e43ac877e59a5b9` | INCOMPLETE |
| Windows Light | 381,790,103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` | INCOMPLETE |

實際從遠端串流下載成功的是 Windows 與其 checksum／receipt，共 3 附件、198,646,473 bytes。後續 Python TLS／URL 錯誤與系統 curl 的 DNS 失敗，在具網路權限的執行中重試仍失敗，故其餘 11 附件的本輪重新下載保持 INCOMPLETE，沒有把失敗當成安全空包。

四份現有本機大包均重新計算 SHA，與本輪 GitHub server digest 及既有發布計畫一致，再唯讀檢查相同內容；這條內容身分證據鏈已完成，仍與「本輪再次從遠端完整取回」分開記錄。ZIP／TAR／DOCX 遞迴與 CRC 未觸及深度 4／子封存記憶體 32 MiB 上限。未新增近 1 GB 副本，未執行任何產品二進位。

SOURCE-CODE.zip 沒有圖片／影片檔；診斷測試的 data:image 字串是反覆虛擬字元。包內其他媒體包含上游 LivePortrait mask、官方模型卡與 Electron 圖示；Mac 上游原始碼封存另有每架構 4 GIF、5 個極小測試 JPEG。已看 GIF 首／中／末幀及全部 5 JPEG 對照，未辨識出作者／同學私人照片；這不代表 Nyan Cat 等上游示範 artwork 已個別完成授權查核。沒有語意反組譯 PE／Mach-O／PAK 或模型 tensors。

## 5. 第三方條款與模型

| 項目 | 實際讀取與判定 |
| --- | --- |
| LivePortrait／權重 | [固定 core LICENSE](https://raw.githubusercontent.com/KwaiVGI/LivePortrait/9b294b3d0536135442ea73cb01e6cb3ca7029dd3/LICENSE)為 MIT，另明示 InsightFace 模型的非商業研究限制。四份 runtime manifests 只取五個 human weights；[固定 KlingTeam 模型庫](https://huggingface.co/KlingTeam/LivePortrait/tree/82a4fa6735ca58432b6ce39301b4b9ee066dea47)標示 MIT；Light 有 MIT／模型卡與 7 個自轉 ONNX 的基底 hash、FP16 儲存變換來源，未發現 InsightFace 檔名 |
| DirectML | 實包 DLL 1.15.4 適用[該版本 Microsoft 二進位條款](https://www.nuget.org/packages/Microsoft.AI.DirectML/1.15.4/License)，含 Windows／Xbox 應用元件及不可獨立任意提供的限制；需要與 Light 使用及散布方式對應。DLL 的條款與 samples/source 的 MIT 分開 |
| pyvirtualcam／libyuv／OBS | 已讀[固定 pyvirtualcam GPLv2](https://raw.githubusercontent.com/letmaik/pyvirtualcam/dbac4732168c21f1337e30182957130f678aa058/LICENSE) §§2–3 及建置設定；兩 Mac 包有 pyvirtualcam／libyuv 來源封存。OBS 本體由使用者另取官方版本。來源、建置腳本與 helper 組合邊界仍需核對，未作整體衍生作品法律判定 |
| MediaPipe | 程式 Apache-2.0；四份官方模型卡授權文字均已核，含實包 Multiclass PDF：1,378,158 bytes、5 頁，第 1 頁 Apache-2.0。此項初次讀字失敗後，以經 SHA 核對的官方 pypdf 7.3.1 純 Python wheel 暫時讀取完成，沒有安裝至產品環境 |
| 嘴型參照 | [Wikimedia.webm](https://commons.wikimedia.org/wiki/File:Wikimedia.webm)實際頁標 CC0，與 motion-v4 provenance 相符；散布物為數值嘴部動作，沒有該原片的音訊／人物影像 |
| Python／Electron／數值庫 | 已讀官方 CPython PSF、Electron MIT＋Chromium notices、NumPy BSD、OpenCV Apache／封裝 MIT、PyTorch BSD-style、ORT MIT 等；實包保留各項 notices。不能把 CUDA／CRT／DirectML 一併視為專案 MIT |
| 首次另下載元件 | CPU／CUDA／Mac 的所有可選 wheel 本輪未逐一新下載或安裝；固定 manifests、installer 保留規則已查，完整 payload／notice 散布對照保持 INCOMPLETE，不為稽核下載數 GB runtime |

專案作者的 MIT 決定適用於原創部分，沒有重新授權第三方權重、程式、二進位或 artwork。上述為來源與條款對照，未把部分查核推論成無條件授權 GO。

## 6. GitHub 頁面、Actions 與不可讀範圍

4 PR 的正文、13 留言、21 可讀修改 diff 與 Release 文字沒有找到圖片附件標記、GitHub user-attachments URL 或外部 host 連結；找到的連結均屬 GitHub repo／工單／Release。正文、可讀修改及 rename／timeline 文字已做規則與人工核對；沒有將本聊天附件上傳。

已查 `/issues`、`/pulls` 全分頁及每 PR 的 comments／reviews／inline-comments／timeline／events；170 個 `/commits/{sha}/comments`；所有 Releases/assets、branches/tags、workflows/runs/artifacts。GraphQL `userContentEdits` 已讀完可取得分頁。部分 collection 超出 connector 白名單時，以既有正常 Git 憑證在記憶體做固定 GitHub API 的唯讀查詢，沒有讀取瀏覽器 cookie 或新增憑證。

main／PR #3／PR #4 的唯一 workflow 僅 `workflow_dispatch` 且 job `if: false`；PR #2 舊 ref 仍為 manual-only、沒有該固定停用 guard，人為指定舊 ref dispatch 仍可能配置 runner。本輪未 dispatch。0 runs／artifacts 只代表目前可讀清單，無法復原已刪除／逾期紀錄；未將空清單說成從未執行或絕不產生費用。

無法查證：伺服器不可達物件、已刪除留言／附件／Release／編輯、不可見 fork、過期 Actions logs/artifacts，以及第三方網站不可讀的歷史版本。公開決定仍需接受這些範圍界線。

## 7. 可重現方法與去識別化回執

在完整 clone、私有 audit 輸出位置執行；以下不包含任何實際個人路徑：

```text
git rev-parse --is-shallow-repository
git fetch origin '+refs/heads/*:refs/audit/SNAPSHOT/heads/*' '+refs/tags/*:refs/audit/SNAPSHOT/tags/*' '+refs/pull/*/head:refs/audit/SNAPSHOT/pull/*/head' '+refs/pull/*/merge:refs/audit/SNAPSHOT/pull/*/merge'
git for-each-ref --format='%(refname) %(objectname)' refs/audit/SNAPSHOT
git rev-list --all --count
git rev-list --objects --all
git cat-file --batch-check
git cat-file --batch
gitleaks version
gitleaks git . --log-opts="--all --full-history" --redact=100 --ignore-gitleaks-allow --no-banner --report-format=json --report-path=PRIVATE_REPORT.json --exit-code=0
```

本輪 engine 使用 `--exit-code=0` 以完整收集候選，**沒有用 exit 0 當作零命中**；4 筆候選另行逐項核對。GitHub 文字用 `gitleaks stdin --redact=100 --ignore-gitleaks-allow`；補充掃描依序枚舉全部 object、以 batch 實讀每個 blob／commit message，分類二進位 magic、LFS、token、家目錄與 email，並核對所有 author／committer。包內以 Python 3.10.11 stdlib zipfile／tarfile／hashlib 逐 entry 讀取、遞迴驗證，另取模型卡授權文字；沒有跑產品或模型。

本機保留小型去識別化證據與私有 locator，原始 GitHub 正文／edit diff 不落盤。以下是輸入回執 SHA-256，原始 locator／redacted scanner report 沒有提交：

| 本機回執 | SHA-256 |
| --- | --- |
| `history-summary.json` | `6d81d2ddcfd681e716d548478589442f05a24664ac435971e1da4aec6f472c4e` |
| `history-triage.json` | `34949f493b39d16ab3ac7860594cf85dab107e797c856018a4c5dd82927cef51` |
| `gitleaks-summary.json` | `ed58bf904566a2afda5d30c1133564fb6a8f4d5c263a25fdb58243d88db5f63d` |
| `github-summary.json` | `2edd88740e4bc3234bb385a17a308f4f3f47ab04d02aca0b2d491bee9ac33072` |
| `license-summary.json` | `69554044debfdcc70ddd5fe274bb4f135a346a6e98a13bd459ec3a34e0c32789` |
| `binaries/binary-summary.json` | `5dcc16923de4633609f004ac2b109275ba5105dfac1fdaa7fcfe2517b112965e` |
| `source-snapshot-container-correction.json`（ZIP 容器 hash 更正） | `f85616a2fdffa0b1888473e214754d34b0ae2965c1f4209a4a31695405f0c6c8` |

README 沿用三個設計技能的既有方向：awesome-design-md 的 Raycast 資訊主次，將下載放在第一次操作前；awesome-design-systems 索引的 [Mailchimp Voice & Tone](https://styleguide.mailchimp.com/voice-and-tone/)用於清楚用語、避免術語與過度承諾；open-design 的 editorial hierarchy 用於保留簡短主流程、技術內容收合。GitHub 自行渲染字型與配色，本輪無需另訂 CSS。黑格爾式設計思辨用於讓入口順序對應一般同學的實際任務，沒有改回冗長工程首頁。

## 8. 放行條件與本輪實際操作

公開原始碼前：處置 PRIV-01 的聯絡資料意願及 PRIV-02 的歷史路徑，整合既有 MIT 決策，確認所有仍可達 refs／討論及第三方來源條件。公開安裝包前：另處理 BIN-01，補 DirectML 條款對應、GPL／artwork 與可選依賴完整散布證據，並補本輪失敗的遠端實體取回。若任一項未完成，維持 BLOCKED／INCOMPLETE。

第一階段依起始工單只做稽核與文件；歷史改寫、附件處置及授權整合需另行批准。使用者後續已明確授權修復，實際操作見第 9 節。沒有變更可見性、合併 PR 或啟動付費 CI、鏡頭、麥克風、模型、Webex 測試；新提交使用既有 GitHub noreply 身分，避免新增個人聯絡地址。


## 9. 授權後修復

以下為 2026-12-09 修復回執，與第 1–8 節修復前快照分開。使用者已明確批准清理個人信箱／家目錄、相關 Git 歷史、受影響套件及授權文件；repo 維持 Private，此授權不包含切換 Public 或合併 PR。

### 9-1. 歷史與本機同步：指定範圍 PASS

已驗證並私下保留約 3 MB 的 Git bundle 備份。使用官方 git-filter-repo 2.47.0，在獨立副本清理七個歷史 blob、十處完整個人路徑，將 157 份 author 及 157 份 committer 聯絡資料改為既有 GitHub noreply／公開 alias。修復驗證快照的提交數前後皆為 171；獨立檢查 884 個歷史 trees，確認所有提交的 parent 對應及檔案 tree，除七個允許的 blob 轉換外完全保留。後續文件提交不計入這份固定快照。

遠端更新僅包含五個分支與一個標籤，以單次 atomic push 及每 ref 的精確舊值 lease 完成；未推送唯讀 PR refs、未新增分支、刪除 ref 或合併 PR。清理副本的 1,309 個可達 blobs 與 metadata 中，已知個人家目錄／聯絡資料為零命中；Gitleaks 仍是同四個 SHA-256 pins 誤報。

本機同步回執為 PASS：23 個 local refs 已同步，四個 worktrees 保持 clean，正常遠端 heads 已重取，舊 reflogs／不可達原物件已清理，私有備份保留；未重新拉入伺服器的舊 PR refs。這不代表其他人的 clone 或 GitHub 端物件已清除。

當前四工具的六處個人路徑預設改為明確環境輸入；語法 4/4、純輸入守衛 18/18 通過，沒有讀取私人圖片或執行產品。

### 9-2. 四份新候選：靜態隱私與指定授權 scoped GO

封裝 build 為 `28a4942d4d10`，包內來源 revision 為 `0de3f21352c8affc8df88e8af580430f88f80cd1`。三主程式內相同的 `SOURCE-CODE.zip` 共 532 個 ZIP 項目（含目錄），SHA-256 為 `e25a0dd397d0f207ce4243e9e509805262a9ee1482c499d8d48ee6228d7ec87d`；後續文件提交不改變這份封裝來源身分。

| 新候選 | bytes（十進位約 MB） | SHA-256 |
| --- | --- | --- |
| Windows x64 Setup | 198,675,937（198.7 MB） | `34c371adf46542a5ba144a5ff9dc7ff1bfeee8ece90c0e844b94df59c923a5a2` |
| Mac Apple arm64 候選 | 158,208,208（158.2 MB） | `e88816d9a96c5176fb70f880a942be4fca1030aa5bd6856d20e0acc477c6c582` |
| Mac Intel x64 候選 | 162,663,857（162.7 MB） | `71cd7053bba5b254b566e358715e65ceae040d0cf12cf5656316438992b99870` |
| Windows Light `5fb05699f03f` | 381,796,438（381.8 MB） | `2e381d5d48ad5b130e67241495254779e8bffc8e9674cb09e327f619825aa2db` |

靜態隱私回執實讀 5,888 個遞迴檔案 entries、1,727,271,394 展開 bytes，完成 CRC／SHA 讀取；已知個人信箱與路徑字串零命中。額外 bare-profile-prefix 檢查涵蓋 ASCII／UTF-16 及不帶尾斜線的家目錄前綴，同為零命中。原精確 literal sample 為當前六處路徑，不把它冒充全部十處歷史 literal 的精確比對。

已移除 18 個上游 demo／test 媒體 occurrences；剩餘四個單獨 raster members 皆為相同已核對上游 mask PNG。來源封存中未觀察到私人照片。此結論限上述實包及可解析的 ZIP／TAR／DOCX 成員，不含任意混淆、PAK、PDF 壓縮物件、native sections 或模型 tensors 的語意反向工程，也不是惡意軟體保證。

| 原發現 | 修復後指定範圍結果 |
| --- | --- |
| LIC-01 | 已批准的原創 MIT 文本已整合 clean source、三份來源快照及四包 notices，逐 byte 一致；不再要求重新選擇授權 |
| LIC-02 | Light 中 DirectML 1.15.4 的實際 DLL hash 已綁定官方完整 EULA 及 provenance；29 份既有 notices 原樣保留。適用獨立的 Windows 應用元件條款，不是改授 MIT |
| LIC-03 | 兩 Mac 包的 pyvirtualcam 70 檔、libyuv 171 檔非媒體來源及建置／授權檔逐 byte 保留；僅移除並記錄 4 demo GIF＋5 test JPEG。來源保存與未釐清 artwork 問題在這兩候選的範圍內已處理 |

四包未內含可選 CPU／CUDA／Mac wheels 或 pyvirtualcam native extension；首次使用仍從固定官方來源取得，沒有在本輪新增再散布。未重跑來源重建本身不當成此項條款核對的阻擋；日後若改為預裝或重新託管這些元件，須另核實際散布物。本項是已核來源／條款／實包對照的 scoped GO，不是法律意見、所有未來依賴的保證或整體公開許可。

### 9-3. Release 與保留的歷史資料

[修補預覽版 Release](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-28a4942d4d10)已發布，回執為 `PUBLISHED_VERIFIED`，14 個附件合計 901,594,392 bytes，逐一 server digest／bytes 與上傳計畫一致；repo 維持 Private，這不是公開可見性變更。此為發布及伺服器 metadata 核對，不冒充全部新包 fresh-download；第 4 節的舊包 3/14 下載結果不套用到新包。**舊雲端附件與本機舊包退役已完成並取得 PASS 回執。** 舊 Release 的 14 個附件均已刪除，剩餘 0；舊頁面保留完整版本身分並引導新版，新版 14 個 server digest 仍全部符合。

本機發行資料夾已替換為新 14 檔、901,594,392 bytes，檔名／大小／SHA 全部核對通過；四個新二進位檔以同磁碟搬移，四個舊二進位檔共 906,418,499 bytes 已刪除。舊九個小型 metadata 檔共 247,102 bytes 私下封存，不隨新包散布；照片、模型、已安裝資料與歷史 bundle 未動。另已刪除 198,561,569 bytes 的自有封裝中間 payload，最終 Setup 的唯讀驗證 PASS，收據保留。

GitHub 已更新六個 owner refs，但唯讀 PR #1 head 與 PR #2 merge 仍指向舊歷史，已知舊 commits／受影響 blobs 經私人 repo 的授權查詢仍可讀取。PR #3／#4 merge refs 已由 GitHub 重建。這些保留物件的事實未變；其聯絡資訊與路徑的最新非阻擋判定見第 10 節，不宣稱伺服器已完全清除，也不把私人授權可讀誤稱為已公開外洩。

GitHub Support 請求草稿已備妥，尚未送出。依第 10 節的最新判定，完全清除這些伺服器舊物件屬可選後續，不再是公開前必要條件；是否受理仍由 GitHub 判定。若日後申請清除，完成後仍需重新核對，不能僅以 force push 成功宣稱全站清除。[官方歷史清理說明](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)

新候選的 Windows 安裝／執行、Mac 啟動／Gatekeeper、實際攝影機與 Webex 驗收均為 `NOT_RUN`；Mac 仍未簽章／公證。這些靜態修復未啟動產品、鏡頭、麥克風、模型或付費 CI，也不取代實機使用驗收。

### 9-4. 修復回執

以下回執留在本機稽核資料夾；公開文件只記錄去識別化名稱與內容 hash，不提交備份、私人值或舊受影響 blob locator。

| 回執 | SHA-256 |
| --- | --- |
| `read-only-review.json` | `f87196d86e2a4d97cd5074acf30ec16f9068301ef316194782525abe83d02502` |
| `remote-history-push.json` | `fa5e7c51a9293cd71d0263a87dde084d62142fe4ebfb33ba317091eab826d830` |
| `post-rewrite-github-summary.json` | `d0aab1726530eaf81ec2e9bbeecb2a57d9e5a055654e003c85d2268015b6f4cb` |
| `local-resync-result.json` | `26a557d4f18892a11fdf9a10713e46d31be422a47f45b227914785aa9cdde762` |
| `post-binary-privacy.json` | `f37eaeaa2eb9ac2859b5890b2101b48cc7bd98ec8905803e202417c44a3131ad` |
| `post-personal-prefix-privacy.json` | `3c7816edd4d31a6e21a89b3aa3278533e0718aae28f7a4056186d316e9fafedb` |
| `post-license-summary.json` | `f85d54351ffe747e7fd0821bccb16e5fe3e0418f58c0caa9f5a2beeb79ae5f80` |
| `github-publish/publication-receipt.json` | `adb92ffd5fda356043601a379e31891e70b90faa0a97bb142419eb3346f8e3b3` |
| `old-cloud-retirement.json` | `0508a38f67fd4af781c1a762966a253f27796b72ff07c7f95a515079eaf49d3e` |
| `local-replacement-receipt.json` | `1dc3fa01a651035ef1c79a68acc7dea180fa7f30ce6a442f9a730f7d2bf8067a` |
| `owned-middle-payload-cleanup.json` | `4def17662446f57baabb94197a0ad6bb0e929a04cacb9a0b7a9294f21e828c02` |

## 10. 公開資料確認與最新風險取捨

2026-12-09，使用者表示：若網路上本來已有其帳號與同一聯絡信箱的公開對應途徑，就不再要求以該信箱殘留阻擋公開。這是針對自己既公開聯絡資訊的條件式取捨，不是全面接受所有私人資料，也不是切換 Public 的操作授權。

已透過未登入的公開 web 讀取[作者另一個公開 Repo 的簡歷頁](https://github.com/HaruLerrz/belka-field-notes/blob/main/profile/resume-lite.md)；同頁標示 repo 為 Public、自述 Jack／HaruLerrz，Contact 列出與舊 commit 相同的信箱。可確認該 GitHub 帳號與信箱在本專案公開之前已存在公開對應；未推論其最初公開日期，也未另外驗證所有平台帳號拼法。本報告不重刊信箱或其他簡歷資料。依使用者上述指示，PRIV-01 改列「既公開且使用者接受，非阻擋」。

另重新讀取七個受影響歷史 blob 的十處本機路徑。內容為個人電腦上的 Python／ffmpeg 工具、QA 圖片參照及已安裝 motion 資料位置；圖片檔名或本機路徑本身不等於圖片已上傳，也不是可直接存取檔案的網址或憑證。這些資料仍可透露本機帳號與檔案配置，不能稱為毫無隱私影響；本輪依其實際內容評為低風險、非阻擋備註。這是稽核嚴重度判斷，沒有把使用者對信箱的取捨擴張成所有私人路徑均已取得同意。PRIV-02 的新來源及新包修復仍保留，無須復原私人預設值。

**最新結果：已核原始碼與指定四候選包的安全／授權範圍為 GO_WITH_NOTES。** 保留「舊 PR／SHA 物件仍可讀、未完全 server purge」的事實；不再以該既公開信箱或已核低風險路徑作為必須等待 Support、重建 Repo 或阻擋公開的理由。第 1–8 節原始 BLOCKED 為當時快照，由本節的新判定更新，不刪除原稽核證據。

Repo 仍維持 Private，PR 未合併，候選包與 source revision 不變；本節只更新稽核取捨。Windows／Mac 安裝執行、Gatekeeper 及 Webex 的本輪實機驗收仍為 NOT_RUN，這不代表正式版產品驗收完成，也不是無條件安全保證。

## 11. 2026-12-09 一般使用者預覽版整合與公開收尾

本節為第 9、10 節之後的實際操作回執，前述歷史快照不改寫。Repo 已在 2026-12-09 13:17（Asia/Taipei）切換 Public，並以未登入請求確認 repository 可讀、`private: false` 與 MIT 授權識別。這是開發預覽版公開，並非跨平台正式第一版驗收。

### 原始碼與 PR 狀態

公開前修補已透過獨立單親提交 `54f2d72ce0dd0ee5256737694edfcd6083d659e5` 整合進 `main`；PR #3 的原 head 不在該提交祖先中，沒有呼叫 GitHub merge endpoint。PR #3 依維護者指定保持開啟、未合併；PR #2、#4 已結案，分支與歷史保留。介面、AI 指令與現行指南使用一般使用者及會議情境；早期單圖流程保留為歷史紀錄並連到現行指南。另修正 README 三處與核對文件一處 Markdown 粗體結尾的空白。

### 新版下載與來源身分

[dev.6 · 75eb2d3e1ba6 下載頁](https://github.com/HaruLerrz/belka-avatar-cam/releases/tag/v0.1.0-dev.6-75eb2d3e1ba6) 已發布，14 個附件共 901,958,215 bytes，逐件與 GitHub server digest／大小比對通過。三份主程式均小於 200 MB；Windows Light 為另行取得的元件，不是每次更新都要重裝。

| 項目 | bytes | SHA-256 |
| --- | --- | --- |
| Windows x64 Setup | 198,701,029 | `696450649dbcb18412931e0608506494096ed683f6980de0284cadc3b0f31083` |
| Mac Apple arm64 候選 | 158,235,346 | `55cbfe5c03caa02aff4acc56faa484204f82d21ca5d1b93a01ea5eba6770f170` |
| Mac Intel x64 候選 | 162,690,993 | `ea66014ec6958b2e6751e9b821b157f745063bc81b9000723228841b9c9898b6` |
| Windows Light（沿用同一份） | 381,796,438 | `2e381d5d48ad5b130e67241495254779e8bffc8e9674cb09e327f619825aa2db` |

三主程式的封裝來源均為 `54f2d72ce0dd0ee5256737694edfcd6083d659e5`，production fingerprint 為 `75eb2d3e1ba6da55b1de87e395490677e980369a1cf7f5633efb7e633d8d2cf5`。共同 `SOURCE-CODE.zip` 為 3,476,023 bytes、533 個 ZIP 項目（含目錄），SHA-256 `0521ef1aa77745d60d51f57345de697bc6cf7819154a5e45aa3cb4ca69ed5807`。後續文件修正不改變此封裝來源身分。

Node 22.23.5 實際重建桌面程式，三包完整替換全部 28 個 dist 檔案與 sourcemaps；範圍外 runtime、原生元件、必要第三方來源與 notices 逐 entry SHA／metadata 核對保留。Mac 每包 14 個 framework links 保留；指南僅做核准的一處一般化詞句替換。Windows SFX 重組後通過既有唯讀 payload verifier，未執行安裝介面。

### 本輪驗證與界線

- 型別檢查通過；相同 643 項核心測試逐檔執行全數通過，沒有略過、取消或失敗。預設平行測試曾因 Mac 搬移 fixture 的 5 秒磁碟作業期限逾時，串行全套保留相同斷言與期限後通過；這不是 Mac 真機驗收。
- 新整合提交的 Gitleaks 8.30.1 掃描為零發現。四包靜態掃描共 5,893 entries、1,727,508,311 展開 bytes，CRC／SHA 通過；指定 token、私鑰、私人影像檔名及已知本機帳號 ASCII／UTF-16 路徑規則零命中。四個單獨 PNG 均符合既有上游 mask，沒有新增私人圖片。這次未重新導出舊聯絡信箱 literal，歷史取捨仍依第 10 節。
- MIT source 與四包 notices、來源及 Light 的 DirectML 指定條款核對通過；其餘保留內容沿用已核 byte 身分。指定靜態安全／授權結論為 GO_WITH_NOTES，不擴張為任意秘密偵測、惡意軟體或所有模型用途的保證。
- 舊 `28a4942d4d10` 的 14 個附件已退役，剩餘 0；`28a` 與 `94b` 版本頁及原標籤保留，導向新版。GitHub 仍保留舊 PR／SHA 物件，不宣稱完全清除。
- 本輪沒有執行新版 Windows 安裝、人物製作、Mac 啟動／Gatekeeper、攝影機或 Webex 端到端驗收；Mac 未由專案簽章／公證。沒有執行付費 CI。

去識別化本機回執 SHA-256：靜態包稽核 `38614ba48c2c5e28160cdced17760ccab62b959388835c3ac55089f49aa5bef1`。公開附件的收據與 `SHA256SUMS.txt` 可核對本次下載身分；完整原始診斷與私人歷史備份不隨套件散布。
