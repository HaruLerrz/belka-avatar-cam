> 此文件保留先前候選的歷史證據；最新8ebee20返修及封裝見[原生720p驗證](verification-dev6-native720.md)。

# Mac dev.6 83ee00fd833b 首測候選

兩個架構已有完整 ZIP，位於本機 `release/macOS`，沒有包入大型 Python／Torch／模型。**這是已完成結構檢查的首測候選；沒有 Mac 實機，因此 Finder／Gatekeeper、CPU 人物生成、CMIO 送幀及會議軟體均未驗收。** 一般人操作以 [Mac 指南](mac-candidate-guide.zh-TW.md)為準。

## 精確套件

| 架構 | ZIP bytes | SHA256 |
| --- | ---: | --- |
| Apple Silicon／arm64 | 159,344,230 | `07fe96e8731e96a8cdab5d63bf7c6b8c4650a21e6b33e1ea58822f9ae7145e98` |
| Intel／x64 | 163,799,939 | `3dc7dadcffbbefa2ab5ac73150a1160bc7d23747cedcbee16650dd22632f3df7` |

兩包各379個項目、14條內部相對symlink。Apple展開326,996,382 bytes，Intel展開331,459,997 bytes；這是主程式套件，不含首次 runtime。每人只需自己的架構，不需下載全部平台。來源程式已整合到PR1分支，沒有合併GitHub PR或啟動CI。

共同buildHash `83ee00fd833b`；93個production檔案 fingerprint `83ee00fd833b1f17f1418404b94b8406bcce21bf3c4e847c5353c1a4f2ea023b`；封裝sourceRevision `e3195e0751bd96f2b2b949cc4f1a4719390128bc`，與本機整合commit `6da31e7`內容指紋相同。Renderer SHA256 `96cf4cd9f5bbf1f773a7e4c2d989a6881347bd9f636eda198af251f979a04029`。Windows另用已驗的46f88690713e／b105d62快照，不能把Mac的93檔身份套到Windows包。

## 已檢查的範圍

- CRC、每項SHA、UNIX模式、相對連結、路徑及原生架構通過；兩份正式ZIP只串流一次，未完整展開App，沒有另複製模型或runtime。
- 每架構主程式＋13個nested Mach-O逐SHA與官方Electron快取完全相同。arm主程式原本為linker ad-hoc、無Info／resource special slots，9頁code hashes全符合；Intel主程式原本無LC_CODE_SIGNATURE。沒有偽造Developer ID或公證，原nested bundle保持不變；這不等於Gatekeeper接受。
- 實際整合後TypeScript及完整Node **280/280 PASS**。隔離分支較早277項結果及其CP950報告列印失敗均保留；不拿舊baseline冒充最後host guard。
- 安裝器15項Node／8項Python tiny fixtures；兩真CPython cache逐SHA及production tar解析，未展開或執行Mac二進位。正常權限與內部symlink可解析，Rosetta在大下載前拒絕，crash-left lock能安全回收，取消／搬移／重試有界。
- OBS host guard14項；最後實際renderer＋mock bridge17項。舊版、未知版本或缺modern extension即使殘留registration也不ready，能下載新版；本人開啟OBS旁提示既有來源可能啟動相機／麥克風。技術四列收進診斷，主區只留目前狀態和下一步。
- Python package11／helper14通過；GPU／CPU照片v3的五個既有worker與說話addon pins保持不變，沒有在Mac執行196格或v3推論。

以上是程式／工件檢查，不代表OS權限、真正裝置、第一幀或會議接收成功。UI將這些分開記錄，正式開始仍需使用者在自己的Mac允許與個人預覽確認。

## 安裝與首次依賴

ZIP外層是待安裝App，旁邊BelkaAvatarCam資料夾已有資料標記；本人用Finder把App本身拖進該資料夾，再開啟。之後data與程式同層、可見且可整包搬移。缺標記／唯讀位置明確停止，不默默回App Support。Apple對App Translocation的條件沒有穩定公開契約，所以不使用原路徑猜測或宣稱搬父資料夾必然有效。[Apple App Translocation Notes](https://developer.apple.com/forums/thread/724969)

CPU與鏡頭共享同一CPython3.11／NumPy1.26.4 runtime，pyvirtualcam0.15.0；Apple Torch2.7.1，Intel Torch2.2.2。官方OBS33.0.3由明確按鈕另下載，程式驗SHA／官方簽章後開啟安裝映像；本人一次Start／Stop及允許Camera Extension後，由Belka直接送幀，日常OBS可關閉。[pyvirtualcam官方Mac指南](https://github.com/letmaik/pyvirtualcam/blob/v0.15.0/README.md#macos-obs)

| 架構 | AI／鏡頭Python全新下載 | OBS另下載 | runtime安裝資料上限 | runtime過程預留上限 |
| --- | ---: | ---: | ---: | ---: |
| Apple Silicon | 733,491,526 | 209,590,030 | 3,221,225,472 | 4,030,214,470 |
| Intel | 833,201,926 | 221,815,078 | 3,221,225,472 | 4,129,924,870 |

表格單位bytes。展開與尖峰是保守上界，非Mac真機量測；主程式、人物、OBS安裝後大小與OS開銷另計。下載前GUI會顯示；已驗證內容沿用。沒有新增大下載、完整runtime副本、CI、帳號或付款。

OBS官方固定版本CMake的extension OUTPUT_NAME／PRODUCT_NAME與實作讀取的bundle／binary位置一致；DMG包裝腳本明確簽容器及公證。這是官方來源證據，不假裝已在Mac跑codesign／spctl或看過秘密憑證。[固定CMake](https://github.com/obsproject/obs-studio/blob/33.0.3/plugins/mac-virtualcam/src/camera-extension/CMakeLists.txt)、[DMG流程](https://github.com/obsproject/obs-studio/blob/33.0.3/.github/scripts/.package.zsh#L164-L180)

## 本機證據

均在ignored位置，不含於公開程式碼或使用者主程式：

- `.cache/macos-free-camera/artifacts/local/mac-final-proof/final-handoff/evidence.json`：兩份最終工件、來源、Mach-O原SHA及全部證據路徑。
- `.cache/macos-free-camera/artifacts/local/mac-bootstrap-proof/final-20261205T073823Z`：15項Node／8項Python及兩真tar。
- `.cache/macos-free-camera/artifacts/local/mac-obs-ui-proof/2026-12-05T07-44-42-435Z`：14host guard／17UI、單張已查看的小截圖，Temp已清。
- `.cache/macos-free-camera/.cache/mac-signature-proof/actual-electron-45.6.1.json`：原始簽章結構。
- `artifacts/local/ai-bright-photo-proof/full-node-tests-cross-platform-final.log`：實際整合HEAD的280項。

原隔離release中的大ZIP已移到正式本機release，不保留第二份。只留每架構一個候選與小型收據；完整數字亦見 [小型摘要](evidence/macos-candidate-summary.json)。
