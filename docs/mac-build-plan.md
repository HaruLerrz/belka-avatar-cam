# 1. 現在要完成的下一步

> 歷史自有 Camera Extension／編譯方案，不是 dev.6 Mac 候選的執行路線。現行免費官方 OBS Camera Extension 路線見[Mac 使用指南](mac-candidate-guide.zh-TW.md)及[候選建置紀錄](macos-free-camera-build.md)。本輪沒有新增 hosted CI／付費簽章；下文舊方案及費用研究不構成目前的執行或收費。

> 2026-12-05 最新決策：使用者沒有額外預算，不允許增加付款。本次不合併 bootstrap PR #2、不 dispatch；PR 保留草稿，沒有啟動任何遠端 Mac job。下列費用僅為方案研究，不能當成已授權支出。

把 Mac 原生來源從「只有 Windows 靜態檢查」推進到 **真正的 macOS arm64／x64 編譯、API／連結驗證與 Foundation-only 協定測試**。本次只準備可供審查的工作檔與工具，尚未推送、合併、dispatch、建立帳號／secret／憑證，亦未消耗遠端額度。

這一步不需要 Apple Developer Team ID 或發行憑證。新的 `--validate-api` 模式只產生驗證用 binary 及收據，明確標為 `UNSIGNED_VALIDATION_ONLY_UNSHIPPABLE`。它禁止同時提供 Team ID、app、簽名、嵌入、公證或正式驗證選項；既有 stager 只接受 `nativeCompilation:'PASS'` 的正式 compile receipt，所以拒絕此驗證結果。

已準備的入口：

- `.github/workflows/macos-native-compile-check.yml`：只有 `workflow_dispatch`。
- `tools/build-native-macos.mjs --validate-api`：使用 Mac SDK 編譯兩個 executable 與 Node-API bridge；只執行本機架構的 BVC1／queue fixtures。
- `tools/build-native-macos.mjs --verify-headers`：可在 Windows 唯讀驗證固定 headers。
- `native/macos/tests/test_validation_mode.py`：檢查不能混入簽名操作、損壞 headers 拒絕、stager 拒收 validation receipt 與 workflow 邊界。

Camera Extension、producer、Electron `.node` 只編譯，不啟動或載入。工作不安裝 app、不啟用鏡頭、不操作系統允許、Desktop 或會議軟體，不改 SIP／Gatekeeper。`signing:'NOT_RUN'` 表示沒有使用發行身分或呼叫 `codesign` 簽名；Apple Silicon 工具鏈可能為執行純協定測試產生平台預設的本機 code seal，這無法代表 Developer ID、可安裝 extension 或產品發佈。

# 2. 固定的工作範圍與輸入

| 項目 | 這次設定 |
| --- | --- |
| Runner | 標準 `macos-15`（arm64）與 `macos-15-intel`（x64）各一個 job |
| 時限 | 每 job `timeout-minutes: 20`，兩個架構分開保留結果 |
| 權限 | `contents: read`；checkout 不保留認證；不需要使用者新增 secrets |
| 來源 | 必填、完整 40 字元 `source_sha`；checkout 後核對 `git rev-parse HEAD` |
| Node | 24.22.3 |
| Headers | 官方 Electron 45.6.1 tar，350612 bytes，SHA-256 `d8770b151d5c252ba2808c19cca3caefc38e862df02bfba6b0b187e932127989` |
| Header 檔案 | 另核對 6 個實際 Node-API／config 檔 SHA；不執行下載的程式 |
| Artifact | 只保留 runner／SDK 資料、編譯 log 與不可交付收據，1 天；不上傳 app／安裝包／native binary |
| 觸發 | 僅手動，沒有 push／PR／排程觸發；沒有自動重試 |

所有 Action 以官方 release 已核對的完整 commit SHA 固定：

- [checkout v7.0.1](https://github.com/actions/checkout/tree/3d3c42e5aac5ba805825da76410c181273ba90b1)：`3d3c42e5aac5ba805825da76410c181273ba90b1`
- [setup-node v7.2.0](https://github.com/actions/setup-node/tree/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce)：`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`
- [upload-artifact v7.0.2](https://github.com/actions/upload-artifact/tree/cf430e030ddbb5b0abf93d22962f4752f3646cd9)：`cf430e030ddbb5b0abf93d22962f4752f3646cd9`

Headers 下載自 [Electron 官方 artifacts](https://artifacts.electronjs.org/headers/dist/v45.6.1/node-v45.6.1-headers.tar.gz)，雜湊對照 [官方 SHASUMS256](https://artifacts.electronjs.org/headers/dist/v45.6.1/SHASUMS256.txt)。Electron 官方也指定以該版本 headers 編譯 native modules。[Electron native modules 文件](https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules)

# 3. 私人 repo 的額度與費用

2026-12-05 查核的官方規則：標準 M1／Intel macOS runner 均為 **US$0.062／分鐘**。私有 repo 先扣 repository owner 的每月 included compute；目前 Free／Free organization 為 US$12、Pro／Team 為 US$18。這是美元額度，不能套用舊的固定分鐘數與倍率口徑。[GitHub runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)、[各方案額度](https://docs.github.com/en/billing/reference/product-usage-included)

本次估算：兩個 job 若各 15 分鐘，合計約 US$1.86 compute；若各 20 分鐘，約 US$2.48 compute。GitHub 逐 job 按分鐘進位；取消、收尾與實際帳務以平台紀錄為準。20 分鐘 timeout 是工作執行界線，並非帳戶層美元硬上限。可以用 US$3 作為這次 compute 的審查預留估算，不能宣稱已設定 US$3 billing cap。

**Owner 的實際方案、剩餘 included credits、其他工作共用額度、artifact storage 剩餘量與既有支出限制，目前均未知。** 沒有先讀到這些資料，不能承諾零現金支出。Artifact 有獨立 storage allowance／超額計價；此工作只留短期小型證據，仍不能假設帳戶沒有其他用量。這次沒有更改付款、預算或帳號設定。[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

# 4. Default branch 的最小 bootstrap

目前來源在 Draft PR 分支，default `main` 尚無這份 workflow。GitHub 要求 `workflow_dispatch` 的 workflow 先存在 default branch；僅推到 feature branch 不能當成已可 dispatch。REST dispatch 亦使用同一事件，沒有已查證可繞過 discovery 的 API。[GitHub 手動 workflow 規則](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)、[REST dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)

審查後的最小外部步驟為：

1. 把待編譯來源以獨立 feature commit 推到原 repo，記錄核准的完整 source SHA；不合併產品 PR。
2. 另外審查一個 **只新增 `.github/workflows/macos-native-compile-check.yml`** 的 default-branch bootstrap commit／PR。這不是產品 merge，`main` 不需要納入 app 或 native source。workflow 只手動觸發，bootstrap 本身不會啟動 Mac job。
3. Owner 確認／核可這次額度使用後，在 default `main` 上 dispatch，`source_sha` 填第 1 步核准的 feature SHA。workflow 自動 checkout 該來源；審查應同時記錄 bootstrap workflow commit 與 source commit。

對應 REST body 形狀如下，僅作說明，這次未呼叫：

```json
{"ref":"main","inputs":{"source_sha":"<approved-40-character-feature-commit-sha>"}}
```

若不希望變更 default branch，可使用 owner 已有且已授權的 Mac／Mac self-hosted runner，直接執行同一 CLI。GitHub 對 self-hosted runner 的 Actions 使用不收標準 hosted compute 費；硬體或第三方機器成本仍由既有資源條件決定。不能為省 hosted 費用而擅自開公開 repo 或建立租機帳號。

# 5. 四種證據與真正缺少的資源

| 階段 | 現在可做的工程工作 | 執行時所需的 owner 資源 | 結果可以證明 |
| --- | --- | --- | --- |
| Unsigned compile／API | 模式、雙架構 workflow、固定 headers、收據／失敗 log、修復編譯錯誤 | 可用且已核可的標準 runner 額度，或既有 Mac；workflow-only bootstrap 的寫入權限 | 兩種 CPU 的原生編譯／連結與純協定測試 |
| 正式 Camera Extension app | 既有 build／stage／sign 工具、payload／來源／symlink 綁定 | 既有 Apple Developer Team、合法 Developer ID Application 身分及私鑰使用權限、對應 capabilities／profiles | 正確簽名的完整 app |
| Notarization／下載包 | 檢查、staple、ZIP／SHA／receipt 入口 | 該 Team 已授權的 Apple notarization 認證／現有 keychain profile | Apple 接受、公證 ticket 與 Gatekeeper 檢查 |
| Mac 實機與會議軟體 | 測試計畫、自動收幀與清理的證據工具 | 可互動、可由 owner 完成系統允許的 arm64 與 Intel Mac，及會議軟體測試環境 | 真正安裝／啟用、影格發布、下游收幀、停止／重啟與視訊畫面 |

GitHub macOS hosted runner 是短生命週期 VM；兩個 job 可分別執行對應 CPU 的程式測試，無法代替使用者對系統 Camera Extension 的允許及會議軟體視覺驗收。以 SDK deployment target 13.0 建置也不能當成 macOS 13 真機測試；仍需最低版本與較新版本的實機證據。[GitHub runner 架構及限制](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

這些 owner 身分／權限是**尚未提供或驗證**，不能推斷使用者沒有帳號。Apple 正式外部分發要求 host／extension 同 Team（除特殊 redistributable entitlement）及 App Store 或 notarization。現有正式工具核對 host／extension 的對應 provisioning 授權；部分 macOS entitlement 可免 profile，應依該 Team 的實際 capabilities 與 Apple 規則確認，不把 profiles 當 unsigned compile 的前提。[Apple System Extensions](https://developer.apple.com/documentation/systemextensions)、[Provisioning Profiles](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles)

Apple Developer Program 若尚未加入，官方目前一般年費為 US$99／當地幣別；已有會員不需再購買。Developer ID 簽名與 notarization 屬後續發佈階段，這次不建立會員、憑證、profile 或 secrets，也不要求把私鑰／密碼貼進聊天。[Apple 會員](https://developer.apple.com/programs/)、[Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates)、[Notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

如 owner 已有啟用的 Xcode Cloud，它隨 Developer Program 提供每月 25 compute hours，亦可作為後續建置資源；目前 CLI 來源尚未建立其 Xcode project／App Store Connect workflow，準備成本高於現成 GitHub runner 路徑。這次不開通服務或調整訂閱。[Apple Xcode Cloud](https://developer.apple.com/xcode-cloud/get-started/)


# 6. 零額外付款限制下已備妥的本機素材工具

`tools/prepare-motion-runtime-macos.py` 與固定 manifest 已提供兩架構的後續建置入口。Apple Silicon 使用 Python 3.11.18／Torch 2.7.1，Intel 使用 Python 3.11.18／Torch 2.2.2；官方最新版沒有對應 Intel wheel，較新 ARM wheel 的最低 macOS 14 也不適用本案 13+ 目標。18 個 wheel／架構的官方 SHA、大小及最低 OS 已固定，這次沒有下載或執行 Mac 大型 wheel。

Windows 上只執行 `--check` 與 8 項 archive／host／Mach-O metadata fixture。這不能證明 Mac CPU 推論、Camera Extension、簽章或會議軟體已通過。工具只在相符原生 Mac、拒絕錯架構／Rosetta 後允許 stage／prove；CPU 真正產生影格才寫 RUNTIME.json。預設只讀既有 cache，缺資產需由建置者明確指定 `--download` 才取固定公開來源。

下一個真正需要外部資源的步驟：借到可用 Mac／Xcode，先完成 unsigned API 編譯及 CPU 實際影格；正式對外分發還需要既有且合法授權的 Developer ID 團隊在自己的環境簽章、公證，以及系統啟用／會議接收實測。不要傳私鑰或密碼。若能免費借用既有資源，可不新增會員付款；目前沒有確認這些資源存在，也不自動申請付費會員。

Apple 對外分發路線的要求參考：[System Extensions](https://developer.apple.com/documentation/systemextensions)、[Camera Extension](https://developer.apple.com/documentation/coremediaio/creating-a-camera-extension-with-core-media-i-o)、[Notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)。教育機構的 fee waiver 需由合資格法律實體申請核准，學生個人不自動適用：[官方減免資格](https://developer.apple.com/help/account/membership/fee-waivers)。
