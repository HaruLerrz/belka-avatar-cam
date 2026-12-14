# 啟動 benchmark 工具

這組工具比較同一個 Windows Electron 45.6.1 runtime 的 baseline／after 啟動，預設隱藏。它只觀測空白資料與完整、明確標記為 synthetic 的公開來源 fixture，觀測器不點擊控制、不呼叫輸出／相機／模型備料，也不下載或安裝元件。可用的輸出按鈕只代表資料及介面 gate 可用，沒有實測虛擬鏡頭。

## 1. 邊界與檔案

- `prepare-stage.py`：預設 `--plan` 唯讀；`--write` 建立全新的 round、marker 和唯一一份 runtime。明確指定已解壓的官方 Electron 或已授權程式本體。只複製固定 runtime 檔名、locale、指定 MediaPipe／原生元件／bootstrap 檔案與授權文件；bootstrap 另按固定 CPU／CUDA manifest 的 `bundledFiles` 宣告核對 bytes／SHA 並複製 assets，共用路徑去重、大小／SHA／大小寫身分衝突則拒絕；排除既有 `app`、`data`、debug、安裝清單和 Python 模型 runtime。不掃描使用者資料夾、不執行安裝器。
- `prepare-fixture.mjs`：由明確指定的已核公開輸入建立 synthetic 七 clip bank、scene、family index 和完成狀態 workflow；呼叫 production parser 與持久化檢查。預設計畫；`--write` 只建立 fresh round 子目錄。
- `guards.py`：驗證 round／stage marker、固定 executable、公開來源綁定、synthetic 標記及 fixture 完整檔案 inventory／bytes／SHA。任意 profile、額外檔案、連結／reparse 路徑都拒絕。
- `startup_benchmark.py`：預設 hidden；明確指定 built dist，僅覆寫 owned stage 的 dist。每次 label 新建 logs/profile 目錄，保留每份 fresh／warm profile。絕不讀取已安裝使用者 profile；失敗時不清掉資料。
- `observer-entry.cjs`、`observer-renderer.js`、`observer-baseline-tail.cjs`、`instrument-baseline.cjs`：2026-12-11 已實跑觀測工具的原樣副本。baseline instrumentation 只允許 `__dirname` 之下的獨立 `main.cjs`，需明確預期 SHA；先把 instrument 與 tail 複製到 round 再用。
- `observer-record.schema.json` 描述受限事件；`observer-mock-check.cjs` 是純 VM 測試，產物寫在它自身目錄，請複製到 round 的新 `observer-check` 子目錄才執行。

marker 是避免誤操作的本機守衛，沒有宣稱能防止有權修改工具及 marker 的攻擊者。stage 每次 copy 都記 bytes／SHA；此工具固定核對主 executable 與兩個模型，不把其他 copied file receipt 當成整包官方 archive 認證。

固定 Windows x64 Electron：45.6.1，主 executable 250806784 bytes，SHA `31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32`。先前官方 archive 比對為 158652403 bytes／SHA `e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d`；工具本身不重抓它。上游：[Electron 45.6.1](https://github.com/electron/electron/releases/tag/v45.6.1)。

## 2. 準備新的 round

需求：Windows、Python 3.10+、Node 24（或經明確授權的 Electron 45.6.1 executable 以 `ELECTRON_RUN_AS_NODE=1` 執行）、對應 source 的 lockfile dependencies。所有範例路徑都是操作者明確指定的 placeholder；不可換成私人 profile。

```powershell
$work = '<absolute repository checkout>'
$tools = Join-Path $work 'tools/startup-benchmark'
$round = '<absolute NEW round path; parent already exists>'
$runtime = '<authorized unpacked Electron/program body>'
$resources = '<authorized program body>/resources'
python -B "$tools/prepare-stage.py" --round "$round" --runtime-root "$runtime" --resource-root "$resources" --exe-name 'Belka Avatar Cam.exe' --package "$work/package.json" --plan
# Review the plan, then create this fresh round/stage once.
python -B "$tools/prepare-stage.py" --round "$round" --runtime-root "$runtime" --resource-root "$resources" --exe-name 'Belka Avatar Cam.exe' --package "$work/package.json" --write
```

若 runtime 是原版解壓檔，`--exe-name electron.exe`，resource-root 仍需明確指定含兩個模型、原生元件、bootstrap 與 licenses 的已授權本體。bootstrap 必須保留兩份 manifest 及其已宣告 assets，才能維持初始化 availability 的比較條件；不任意遞迴複製 resources。`assets/python` 僅允許宣告的九個 Microsoft CRT DLL，沒有 Python executable、site-packages、wheels 或大模型。source／tools／licenses 及兩份 receipt 僅按 manifest 白名單複製，未宣告檔案不讀取、不複製。唯讀 plan 會驗證這些小型宣告資產，`hashesVerified:false` 表示尚未驗證整份 runtime。工具不產生／安裝驅動。兩版共用 `$round/stage`；不可準備兩個 runtime 後宣稱純程式碼比較。既有 round 拒絕重用作 prepare-stage 目的地。

## 3. 公開輸入與 fixture

唯一目前核准的精確輸入是 Pexels Ivan S 照片 8499301：
[來源頁](https://www.pexels.com/photo/a-bearded-man-in-white-sweater-looking-with-a-serious-face-with-his-arms-crossed-8499301/)、[Pexels License](https://www.pexels.com/license/)。僅本機 QA，不隨 App 散布，不暗示人物背書或作冒犯用途。

精確 canonical PNG：640×960、735115 bytes、SHA `289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f`。輸入來源回執 `SOURCE.json` 至少需 `photoId:8499301`、`license`、`page`；分析 JSON 需同一 `source_sha256`、640／960 尺寸、478 個 normalized landmarks 及當次真實 `blendshapes`。既有分析的 SHA 會寫進 FIXTURE 回執。工具不偽造分析或跑模型。

照片、canonical PNG 和分析 JSON 不入 Git；來源頁今日下載內容不保證等同既有 canonical PNG。**只有這組私下保留、已核准的公開 QA 輸入可 exact 重建；只有 repo 無法 exact 重現。** 如果沒有保留它，可另取合法公開照片，先審查授權、建立 canonical／真實 source-bound 分析並更新固定 pin 及工具 review；不能把私人 profile 或另一張照片強塞進目前驗證器。

```powershell
node "$tools/prepare-fixture.mjs" --work "$work" --round "$round" --source '<approved canonical PNG>' --provenance '<approved SOURCE.json>' --analysis '<approved source-bound analysis.json>' --output "$round/fixture-v1"
node "$tools/prepare-fixture.mjs" --work "$work" --round "$round" --source '<approved canonical PNG>' --provenance '<approved SOURCE.json>' --analysis '<approved source-bound analysis.json>' --output "$round/fixture-v1" --write
```

fixture 有七個 current clips、1280×720 neutral、約 52.36 MiB decoded atlas／neutral、完整 scene／family index／`WORKFLOW.json` 的 null draft。atlas 與分層圖全部是合成測試像素，沒有神經生成、動畫自然度、人物分割品質或視覺驗收證據。照片僅保留為來源綁定和 baseline 真實 FaceLandmarker 路徑的公開參考。`FIXTURE.json` 必須與 profile 一起保留，launcher 每次重核它，不接受 arbitrary saved profile。

## 4. 同一 runtime 的 baseline／after

1. 記錄完整 baseline commit、after commit／dirty 狀態、lockfile 與硬體／OS。2026-12-11 PR5 的純啟動比較 baseline 是 `<baseline-source-commit>`（production fingerprint `<baseline-production-fingerprint>`）；已安裝 94b 僅用 footprint 盤點，不充當純 PR5 before。
2. 用 `git archive --format=zip --output=<round>/baseline-source.zip <full commit>` 與 `Expand-Archive` 建立全新 `<round>/baseline-source`。只執行 build，不啟 App。dependency 可用 lockfile + 已授權 cache 的 `npm ci --ignore-scripts --offline`；cache 不全時先停在建置缺口，不讓這組工具暗中下載。after 同樣用明確 source 建置至它的 `dist`，保留輸入快照及 build log。
3. 在各 source cwd 以 Node 24 執行 `node tools/build.mjs`。archive 沒 `.git` 時，歷史 build-info 的 sourceRevision 可能繼承父目錄 Git；需以實際 archive commit 與 production fingerprint 收據另行核實，不能單信 metadata。記錄 build 的 `dist/main.cjs`／renderer SHA。
4. baseline 若缺 phase events，將 `instrument-baseline.cjs` 與 `observer-baseline-tail.cjs` 原樣複製到 round 根，執行 `node <round>/instrument-baseline.cjs <absolute baseline dist/main.cjs> <expected unmodified main SHA>`。它只改 round 內獨立 build，保留 `.benchmark-original`；重複 instrumentation 拒絕。after 已有 production phase events，不插同一段。
5. 在**同一 stage** 先後執行下列兩次；每次 label 必須新建。兩版使用相同 fixture、observer、visibility、runtime、timeout、trial 數。

```powershell
python -B "$tools/startup_benchmark.py" --round "$round" --stage "$round/stage" --dist "$round/baseline-source/dist" --fixture "$round/fixture-v1/profile-complete" --fixture-receipt "$round/fixture-v1/FIXTURE.json" --label baseline-hidden-3x --trials 3 --timeout 70 --hidden
python -B "$tools/startup_benchmark.py" --round "$round" --stage "$round/stage" --dist '<after source>/dist' --fixture "$round/fixture-v1/profile-complete" --fixture-receipt "$round/fixture-v1/FIXTURE.json" --label after-hidden-3x --trials 3 --timeout 70 --hidden
```

省略 `--hidden` 仍是隱藏。可見測試必須先取得使用者明確同意，再同時傳 `--visible --allow-visible-foreground`；工具不會自動切成可見、不搶前景、不模擬點擊。hidden 沒有 `first-window-visible`，因此不能宣稱可見視窗或實體輸入測試通過。標準 benchmark 不呼叫 output start，也不需要 camera／Webex。

每個 scenario／trial 跑 fresh profile 後再跑同一份 warm profile；這不是受控 cold OS cache，沒有清 cache、重開機或 antivirus 控制。launcher-to-first-js 含 native／V8／bootstrap／observer 費用；observer 開銷兩版相同。完成標準含 UI listener／readonly clock IPC、preview canvas 成功寫入與 output eligibility，不代表已送鏡頭。失敗／timeout 的 logs 和 profile 保留；timeout 只終止本次 subprocess PID 樹。raw log 為本機診斷，對外分享前檢查去識別化。

## 5. 不開 App 的檢查

```powershell
python -B -m unittest discover -s "$tools" -p 'test_*.py'
node --check "$tools/prepare-fixture.mjs"
# Copy observer-*.{cjs,js,json} and instrument-baseline.cjs to a NEW round/observer-check directory.
node '<round>/observer-check/observer-mock-check.cjs'
```

VM receipt 只能標記 `PASS_MOCK_ONLY`；本輪工具整理不重跑實際 App。不要在 tracked 工具目錄執行會寫 receipt 的 VM script。使用已授權 GUI executable 作 Node 時，由 Python `subprocess.run([...], env={**os.environ,'ELECTRON_RUN_AS_NODE':'1'}, capture_output=True, text=True, check=True, creationflags=CREATE_NO_WINDOW)` 持有 handles 等待；PowerShell 直接呼叫 GUI EXE 的空白回傳不算 Node 成功證據。
