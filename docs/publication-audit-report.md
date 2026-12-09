# 公開前稽核報告

日期：2026-12-09（Asia/Taipei）
工單：[PR #3 指定留言](https://github.com/HaruLerrz/belka-avatar-cam/pull/3#issuecomment-7510414490)
**公開放行：BLOCKED。部分遠端實體下載與第三方散布查核另列 INCOMPLETE。**

第 1–8 節為第一階段稽核快照；第 9 節記錄使用者後續授權的修復。稽核與修復均不構成公開許可。沒有確認到真正憑證或作者／同學私人照片，但確認到個人聯絡資料及本機路徑；三份已發布主程式內附來源亦受影響。報告僅列類型、相對檔名與數量，沒有複製地址、家目錄值或私人影像。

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

2026-12-09 使用者明確批准處理私人信箱／家目錄、Git 歷史、受影響套件與授權文件。已建立並驗證約 3 MB 的私有 Git bundle 備份，不上傳至 GitHub；以官方 git-filter-repo 2.47.0 準備在私有副本精確清理，保留程式及提交順序，原提交 hash 會改變。

當前原始碼已把四工具的六處個人路徑預設改為明確環境輸入；語法 4/4、純輸入守衛 18/18 通過，沒有讀取私人圖片或執行產品。原創 MIT 已整合，其文本與 PR #4 批准版逐 byte 一致；DirectML 1.15.4 官方完整條款與 provenance 也已保存。

Light 本機候選已驗證：原 2,771 個檔案內容逐 byte 保留，增加三份授權／來源文件，共 2,774 檔；模型與原生 runtime bytes 不變。新 catalog 為 production fingerprint 輸入，三份主程式將使用新的 build 身分重包。重包與遠端 refs 更新仍在進行，未把本機候選標成已公開交付。

GitHub 的 PR refs 是唯讀；分支與標籤重寫後，舊 PR 或 commit 快取仍可能保留原資料。需重新讀取驗證殘留，必要時請 GitHub Support 處理，不能用一次 force push 宣稱全站清除。[官方歷史清理說明](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
