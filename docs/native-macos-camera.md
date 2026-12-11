# 1. 目標與目前證據

> 歷史自有 Camera Extension／編譯方案，不是 dev.6 Mac 候選的執行路線。現行免費官方 OBS Camera Extension 路線見[Mac 使用指南](mac-candidate-guide.zh-TW.md)及[候選建置紀錄](macos-free-camera-build.md)。本輪沒有新增 hosted CI／付費簽章；下文舊方案及費用研究不構成目前的執行或收費。

## 2026-12-11：BAC-02 背景工程補完範圍

自有鏡頭仍是 **SOURCE_ONLY_UNCOMPILED_UNVERIFIED**，目前已發布的 b6 Mac 候選繼續使用 OBS。這次修補發現並接上原生封裝與主程序之間的缺口：主程序原先對所有 Mac 固定選擇 OBS，現在由固定 App 內的 `package.json` 明列 `belkaMacCameraBackend`（`native-cmio` 或 `obs-cmioextension`）。兩種 canonical 封裝入口各自寫入路線；未知、損壞或缺少的封裝設定回報錯誤，不推測路線。選原生後缺少元件不會回退 OBS。此欄位僅選擇執行路線，不能證明 App 簽章、extension 啟用或 Webex 已收到畫面。

開發版預設原生路線；需要保留 OBS 原型時，由開發者在版控內 `package.json` 明確設定同一欄位，不接受 renderer 路徑或任意環境變數切換。一般使用者只使用對應的完整安裝包，不必編輯設定或 JSON。

`stage-native-macos.py` 現已核對完整的新 GUI、控制窗、動態 worker、WASM 與 build-info，修掉只接受早期八個檔案的舊清單；沿用共用封裝規則，只排除五份本機除錯 sourcemap，保留本機建置 maps。原生 App 加入固定 Mac CPU 按需安裝器／manifest／小型資產、專案 MIT／Undici notice 及原生路線標記。CPU 製作沿用現有共同 manifest，其中仍含 pyvirtualcam 函式庫；自有原生鏡頭輸出不使用該 Python 後端，也不需要 OBS。這次沒有宣稱已移除所有 Python 依賴或驗證 Mac 推論。

原生候選 ZIP 在簽章、公證與 Gatekeeper 驗證後才可建立，並附不含人物資料的 `BelkaAvatarCam` 目的資料夾。一般安裝以 Finder 先將該資料夾放進「應用程式」，再把 App 本身拖進該資料夾；相鄰資料標記與 `data` 契約維持不變。這個位置符合目前 host bridge 的檢查；Finder、權限、系統 extension 接受此位置、升級保留資料及兩種架構仍需 Mac 真機驗證，沒有改用隱藏 App Support。unsigned API validation 的收據不能進入原生 App staging。

本輪背景驗證：backend 選擇／錯誤保留 6 項、原生 staging 小型 fixture 10 項、既有 Mac packager fixture 12 項通過；TypeScript noEmit 通過。staging fixture 模擬外部編譯、Mac framework symlink 及平台檢查，只驗實際複製的 GUI／bootstrap／notice 位元組、身分與拒絕行為。兩架構各 49 項小型 first-use 資產按既有 pin 檢查通過。Windows 上實際 `--preflight` 因缺少 macOS SDK／Xcode 停止；完整 `--check` 因缺少固定 Electron arm64 ZIP 快取停止，未為此重下載大型輸入。沒有原生編譯、簽章、公證、App／相機啟用或 Webex 結果；使用者目前也未提供可用 Mac／簽章資源。

可在目前環境重跑本輪的小型來源驗證：`python -B tools/test_stage_native_macos.py`；真正 Mac 的建置、簽章、公證入口沿用下方第 4、6 節，使用既有合法資源，不能把上述 Windows 測試代替它們。

使用者安裝 Belka Avatar Cam、依 macOS 的要求允許鏡頭 extension，之後在 Webex 選取 **Belka Avatar Cam**。此路徑不需要 OBS 主程式、OBS 驅動或 pyvirtualcam，也不讀取實體攝影機／麥克風。

目前提供 `native/macos/` 的來源與 `tools/build-native-macos.mjs`，狀態為 **SOURCE_ONLY_UNCOMPILED_UNVERIFIED**。2026-12-04 在 Windows 執行的 6 項靜態檢查通過；BVC1 fixtures 亦與既有 TypeScript／Python encoder 位元組相同。Swift 編譯、Mac 原生執行、系統啟用、鏡頭接收及 Webex 均未執行。`--preflight` 在 Windows 會以缺少 macOS SDK 明確失敗。

Apple 自 macOS 12.3 提供 Camera Extension；本專案最低 macOS 13.0，以使用 client signing ID 並涵蓋 arm64／x64。官方起點是 Xcode 的 Camera Extension template。本實作使用公開 API，未抽取、重命名或重新包裝 OBS extension。[Apple 建立教學](https://developer.apple.com/documentation/coremediaio/creating-a-camera-extension-with-core-media-i-o)、[client signingID](https://developer.apple.com/documentation/coremediaio/cmioextensionclient/signingid)

# 2. 元件與信任邊界

```text
Electron renderer 的最終 BGRA8 畫布
  → 受信任的 Electron main／既有 session supervisor
  → belka-camera-producer stdin：BVC1，48-byte header
  → CoreMediaIO sink queue：最多 1 個待取樣本
  → Belka Camera Extension：保留 1 個最新 CVPixelBuffer
  → CoreMediaIO source stream
  → macOS 攝影機服務／Webex
```

Producer 仍使用既有 session/request UUID、完整影格、receiver monotonic arrival time、0／100／200 ms 延遲與最多 8 個待選影格。輸入只接受偶數尺寸、最大 1280×720、緊密 BGRA8 與 4–24 FPS。原生 camera 格式固定為 1280×720 BGRA8；producer 以 CPU nearest-neighbor 等比例縮放及黑邊補齊，不裁切照片，透明像素明確合成到黑色。像素 pool 另設 4 個配置上限；queue 滿時丟棄這次輸出，不無限累積。

Extension 的 source／sink 採不同固定 UUID，producer 依裝置 UUID 與 stream direction 尋找 sink，不依賴裝置顯示名或 stream 排序。sink 僅授權 signing ID 為 `tw.belka.avatar-cam.producer` 且通過同一 Developer Team code requirement 的程序。此角色帳號中的 Security.framework 查驗仍須以 Mac 實測；若不支援則拒絕 producer，不退回接受任意寫入者。source 讀取端交由系統攝影機權限政策管理。

所有 extension 狀態在同一 serial queue 操作；consume callback 帶 generation，避免停止／重啟後的舊 callback 污染新來源。停止 producer 會清除最後影格；producer 消失後，extension 也不會持續發送超過 2 秒前收到的舊畫面。extension 不執行 Python、子程序或自訂網路服務。Apple 的 sink stream／sample queue 是 host→extension 的 IPC。[Apple 架構及限制](https://developer.apple.com/videos/play/wwdc2022/10022/)、[consumeSampleBuffer](https://developer.apple.com/documentation/coremediaio/cmioextensionstream/consumesamplebuffer(from:completionhandler:))

# 3. 外層 app 封裝與啟用

目前 host bundle ID 為 `tw.belka.avatar-cam`。完整安裝包必須包含：

```text
Belka Avatar Cam.app/Contents/
  Library/SystemExtensions/
    tw.belka.avatar-cam.camera-extension.systemextension/
      Contents/Info.plist
      Contents/MacOS/BelkaCameraExtension
  Resources/native-macos/
    belka-camera-producer
    belka-camera-host.node
```

Node-API `.node` 必須由 **外層 Electron main** 載入；在 Python／CLI process 請求啟用不會成為這個 app 的合法 host。主程序可用 `createRequire(import.meta.url)` 載入受信任、固定的 resources 路徑，型別見 `native/macos/host-bridge/index.d.ts`。不要向 renderer 提供原生路徑、任意操作或 bundle ID。

`status()` 只檢查 bundle，回報 `component-present | component-missing | unsupported-host`、`extensionEmbedded`、`hostInApplications`、`activationState:'unknown'`。它不啟用 extension，也不能證明 installed／approved。`request('activate'|'deactivate', callback)` 只應由明確的使用者操作觸發。callback 是單一 object，帶 `requestId`、`operation`、`state`、`terminal`；可能依序收到 `waiting-user-approval`，再收到 `completed | reboot-required | error`。同步 Error.code 為 `invalid-operation | unsupported-host | component-missing | request-pending | bridge-failed`；系統失敗 event 的 error.code 為 `activation-failed`，保留 domain 與 nativeCode。

外層 app 的 entitlement 包含 `com.apple.developer.system-extension.install` 與共同 `com.apple.security.application-groups`。extension 必須 sandboxed，group 為 `TEAMID.tw.belka.avatar-cam`；`CMIOExtensionMachServiceName` 為該 group 前綴下的 `TEAMID.tw.belka.avatar-cam.camera-extension`。純軟體影格不加入實體攝影機 entitlement，也不加入 disable-library-validation、get-task-allow 或關閉安全政策的設定。Host 的 App Sandbox 不在此工具中啟用，以免改變現有 Electron 行為。[App Groups](https://developer.apple.com/documentation/xcode/configuring-app-groups)、[System Extension entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.system-extension.install)

正式 app 與 extension 必須使用相同 Team ID。app 要放在系統允許的 Applications 位置；使用者仍須完成 macOS 顯示的 extension 允許操作。Webex 初次使用攝影機亦可能需要自己的系統權限；系統有可能回報需重開機。app 不自動操作系統授權或繞過權限。[Apple 安裝檢查](https://developer.apple.com/documentation/systemextensions/installing-system-extensions-and-drivers)、[簽名 Team ID 規則](https://developer.apple.com/documentation/systemextensions)

# 4. 開發者建置與簽名

這是命令列可建置的來源佈局，使用已安裝 Xcode 的 `xcrun swiftc`／`clang++`，不需要額外專案產生器。**目前未在 Mac 編譯，以下命令尚待實際驗證。**

可在 Windows 執行的來源檢查：

```text
node tools/build-native-macos.mjs --check
```

需要開發用 Python 3 標準庫作 plist／既有 Python protocol 交叉檢查；最終 Mac app 的 native 路徑不需要 Python。`--preflight` 只查 SDK／工具，不編譯、簽名或啟用。

在已有 Xcode 的 Mac，以真實 Team ID、遞增 build version 及已驗證的官方 Electron 45.6.1 `include/node` headers 目錄執行：

```sh
node tools/build-native-macos.mjs --compile --arch all \
  --team-id YOURTEAMID --build-version 1 \
  --headers /verified/electron-45.6.1/include/node \
  --out "$PWD/build/native-macos-v1"
```

`YOURTEAMID` 必須換成既有的 10 碼 Apple Team ID。工具不下載 headers、不建立憑證、不建立 provisioning profile、不啟動雲端工作。headers 的來源／校驗須由建置者驗證；收據記錄其 `node_api.h` SHA，只有穩定 Node-API v8 會被使用。輸出各在 `arm64/`、`x64/` 下，檔名如第 3 節；`generated/` 存展開的身份、plist 與 object。只在目前 Mac 架構執行 Foundation-only Swift fixtures，另一架構會標示未執行。

編譯輸出拒絕覆蓋舊目錄。後續簽名必須通過同目錄的 compile receipt、來源 SHA、Team／build version 與所有 binary SHA 核對。把新 envelope package 放在 repo 的 `build/` 下，整合者先複製上述 native 檔案；若尚未複製，可另外加 `--embed`。同一次只處理一個對應架構的 staged app：

```sh
node tools/build-native-macos.mjs --arch arm64 \
  --team-id YOURTEAMID --build-version 1 \
  --out "$PWD/build/native-macos-v1" \
  --app "$PWD/build/staged-arm64/Belka Avatar Cam.app" \
  --sign --identity 'Developer ID Application: YOUR AUTHORIZED IDENTITY' \
  --host-profile /existing/host.provisionprofile \
  --extension-profile /existing/extension.provisionprofile
```

此工具只接受 repo `build/` 下、bundle ID 正確的自家 staged app；拒絕其他 app。它使用既有 Developer ID Application identity／現有的對應 profiles，先核對 Team、App ID、期限與 host 安裝 capability，再簽 leaf code、framework／helper app、extension、外層 host；不使用 `--deep` 簽名。未公證版本明確標為 signed-not-notarized。原生 helpers／Electron nested binaries 都需合法簽名，不能只簽外層 app。

**只有建置者另外明確選擇** `--notarize --keychain-profile EXISTING_AUTHORIZED_PROFILE`，工具才會上傳這份自家 staged app 至 Apple、讀取 notary log、staple。它不建立帳號、儲存新認證或產生付費 CI。可用 `--verify` 重驗 codesign、staple 及 Gatekeeper；缺少公證會失敗。正式可下載 ZIP 必須在所有簽名、公證、staple 完成後重新建立，不能用簽名前 envelope 的 SHA 代表交付版本。[Apple notarization 要求](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)、[命令列公證流程](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)

每次工具輸出 `BUILD-RECEIPT-<timestamp>.json`，綁定來源／二進位／最終 staged native 檔案 SHA。編譯、簽名或公證結果都不會填成 nativeRuntime／activation／Webex 已通過。

# 5. Producer 與驗收回報

直接執行 native executable，不加 Python 的 `-u` 或 script path：

```text
belka-camera-producer --session UUID --request-id UUID --width 640 --height 360 --fps 15 --buffer-ms 0 --first-frame-timeout-ms 10000 --report-interval-ms 1000
```

stdin 接受既有 BVC1；stdout 只寫 JSONL `helper_started | device_opened | first_frame | frames | error | stopped`，保留 protocolVersion、sessionId、requestId、PID、monotonicMs、sentFrames/newFrames/repeatedFrames。backend 固定 `native-cmio`；沒有把 null sink 當 native 成功的模式。`--probe` 會以新 UUID 開啟 Belka sink 後停止、零影格，不啟用 extension、不讀實體攝影機、不主張 Webex 接收。

`first_frame` 表示 producer 的 queue enqueue 成功。`publication.stage` 另外區分 `not-enqueued | queued-to-extension | published-by-extension`；`firstFramePublished` 只有在讀到 extension 本次 producer 的 `source.send` 計數後才為 true。`sourceStreamActive` 表示 framework source stream 已啟動，不能用來識別 Webex 或證明遠端顯示。`consumerVerified` 永遠為 false；Webex 測試需另有實際收幀／畫面證據。

仍需在 Mac 完成：兩架構編譯、Developer ID／provisioning／Gatekeeper 檢查、系統允許／拒絕／需重開機、升級／移除、producer 簽名授權、錯誤 session／截斷 payload／快速 stop-restart、慢速 consumer／queue 滿／producer crash，以及 Webex 選取與持續收幀。Webex 版本、macOS／CPU、app SHA、幀率、停止清理與實際畫面須綁定同一候選套件記錄。Windows 靜態結果不能替代這些驗收。

# 6. 完整 app 組裝與交付入口

`tools/stage-native-macos.py` 補齊原生編譯後的 Electron envelope 組裝。可在 Windows 唯讀執行：

```text
python -B tools/stage-native-macos.py --check
```

本次該檢查通過兩份固定 Electron 45.6.1 ZIP 的 SHA、CRC、CPU 及各 14 個 framework symlink；同時驗證拒絕 symlink 路徑逃逸。它不建立 Mac app 或 ZIP，不編譯或執行外平台程式。

在 Mac 上先提交來源，完成前述 native compile，再執行：

```sh
python3 -B tools/stage-native-macos.py --arch arm64 \
  --native-build "$PWD/build/native-macos-v1"
```

工具要求 clean commit、同 commit 的成功 native compile receipt、未變動的來源及 native binary SHA。它以該來源重新建置 desktop，再將固定 Electron、完整 runtime、兩個模型、授權、來源快照與自家 native 元件放到全新 `build/native-macos-staging/<version>-<UTC>-<arch>/Belka Avatar Cam.app`，保留並檢查 symlink。輸入只取已驗證的本機 cache；缺少檔案會停止，不自行下載。

要接續簽名，可在同一指令另外明確加 `--sign --identity 'Developer ID Application: ...' --host-profile /existing/host.provisionprofile --extension-profile /existing/extension.provisionprofile`；需要公證與 ZIP 時，再明確加 `--notarize --keychain-profile EXISTING_AUTHORIZED_PROFILE --release`。未指定這些選項時，只有 staged app，沒有可誤認為正式交付的 ZIP。

也可以分開操作：完成簽名公證後，使用 `--release-app '<repo>/build/.../Belka Avatar Cam.app' --native-build '<repo>/build/native-macos-v1' --arch arm64 --release`。ZIP 產生前會再次檢查 code signatures、原生 signing IDs／Team、sandbox／app-group／安裝 entitlement、stapled ticket、Gatekeeper、runtime／模型／來源快照；ZIP 後再查 CRC、原生位元組及 symlink。新檔位於 `release/`，帶版本、native、UTC、架構及獨立 SHA／receipt；不覆蓋原型套件。

這個入口也未在 Mac 執行。即使日後簽名公證全部通過，交付收據仍會把原生 consumer／系統啟用／Webex 記為未驗證，直到有對應實機證據。
