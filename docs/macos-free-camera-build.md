# Mac OBS Camera Extension 候選版建置

## 1. 隔離範圍

`codex/macos-free-camera` 是隔離候選分支，不改動已交付的 Windows 原生鏡頭預設。選擇官方已簽署的 OBS host 與 pyvirtualcam 0.15.0 CMIOExtension backend，不編譯或重簽自有 producer／camera extension，不購買開發者帳號，也不執行付費 CI。Belka 本身仍未簽章、公證或經 Mac 啟動驗證。

官方 pyvirtualcam 自 0.14.0 支援 macOS 14／OBS 30+；Darwin 22+ 明確載入 `_native_macos_obs_cmioextension`。現有 helper 以 BGR 送入，後端轉 UYVY 寫入 OBS CMIO sink。首次必須依官方流程開啟 OBS、Start／Stop、系統允許，然後關閉 OBS；不處理 OBS scene。

## 2. 本機可完成的驗證

- Mac CPU 元件與鏡頭 helper 共用一份 CPython 3.11／NumPy 1.26.4；macOS wheel 與架構固定，19 個 wheel、5 個模型於本人明確操作後下載。
- app-bound helper 以 `-I -B -u -X utf8` 啟動，驗證 sibling `frame_protocol.py` 的 SHA，再加入可信模組路徑。模擬測試不開啟相機或 NumPy。
- ZIP 外層 App 為待安裝項目，旁邊 `BelkaAvatarCam/` 已含標記。本人透過 Finder 將 App 本身拖入目的資料夾，再使用同層 `data`。缺 marker／唯讀或未知磁碟時停止，不靜默回退 App Support；不使用未受支援的 Translocation 偵測／原始路徑反推。
- 封裝逐 SHA 核對共用快取與小型資產，兩次相同 streaming ZIP 先測量再輸出，保留每條 mode／symlink／bytes／SHA 收據；每架構壓縮包硬上限 200,000,000 bytes。

## 3. 開發者命令

在隔離 worktree 使用既有上層 `node_modules`，不複製依賴或模型。先完成 source freeze，再明確執行 build；下面封裝器不會隱含下載或重建。

```text
node tools/build.mjs
node tools/package-macos-bootstrap.mjs --target darwin-arm64 --shared-root C:\GitHub\belka-avatar-cam --check-inputs
node tools/package-macos-bootstrap.mjs --target darwin-x64 --shared-root C:\GitHub\belka-avatar-cam --check-inputs
```

移除最後一個 `--check-inputs` 才會在**隔離 worktree 的 release** 產生候選 ZIP 與收據。主 checkout 的 Windows release 不會被改動。Python 入口也支援相同旗標；`BELKA_NODE_EXE` 供固定 Node 執行檔定位，不能由 renderer 提供。

## 4. Electron 原始簽章

已檢查固定快取 Electron 45.6.1 的實際 Mach-O，而非假設原始 App 已由 Developer ID 簽署：

- arm64 主程式 33,968 bytes、SHA `a4df6bb00127fd7ad51614b9baf6a0f1951c21c3bc3efe49f1504da940abdf20`。CodeDirectory flags `0x20002`、linker ad-hoc、team null、specialSlots 0，9 個 code-page SHA 全部吻合。
- x64 主程式 13,080 bytes、SHA `95f07280c932fd3fdb10b44ddf1caa77dc5b401587f7b78dfaec9a48ca99c04f`，無 `LC_CODE_SIGNATURE`。
- 兩原始 ZIP 均無 App 外層 `_CodeSignature/CodeResources`。各 13 個 nested Mach-O 保存原 SHA，封裝逐 byte 串流，不改執行檔、framework 或 nested helper 的內容。修改外層 Info.plist 沒有更動這些 Mach-O 或其已不存在的特殊槽／資源封印。

`tools/audit-macos-electron-signatures.py` 可對固定快取重跑此檢查。這只證明具體簽章結構與內容保存，不是 `codesign --verify`、Gatekeeper、Finder 或實際啟動通過。參考 [Apple TN2206](https://developer.apple.com/library/archive/technotes/tn2206/_index.html) 與 [Electron Code Signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)。

## 5. 交付界線

候選檔名、START-HERE 與 receipt 必須保留 `candidate`、`signedByProject:false`、`notarized:false`、`macOSExecution:NOT_RUN`、會議接收端未驗證的狀態。不得以 Windows mock 或預編譯 wheel 存在宣稱 Mac 可交付完成。缺少 Mac 硬體時，實際解壓權限、系統磁碟檢查、CPU 推論、OBS 授權與會議軟體驗收持續列為待驗。
