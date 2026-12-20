# 即時取景與機位驗證

[工單 #10](https://github.com/HaruLerrz/belka-avatar-cam/issues/10) · [Draft PR #11](https://github.com/HaruLerrz/belka-avatar-cam/pull/11) · [操作圖解](windows-dev6-guide.zh-TW.md#live-framing) · [量測資料](evidence/live-framing-20261220/windows.json)

## 1. 滑鼠操作與接收畫面

Windows 11 x64，Node 24.24.0，Electron 45.6.1，接收器 159.0.4402.55。使用已設定的 Belka 虛擬鏡頭，沒有重裝或變更系統元件。測試程式只在獨立桌面開啟開發版及本機接收頁。示範人物、書房和動作測試圖集均為合成素材。

![同一次按住白框，往左、中、右移動的三組畫面。小窗與自拍同向，實際接收左右相反。回到原構圖時門與書架完整入鏡。](evidence/live-framing-20261220/held-drag.webp)

這張圖取自補邊修正後的一般視窗 6 FPS 測試。每列擷取同一時段的小窗場景、鏡像預覽及虛擬鏡頭接收幀，等比例縮小後並排呈現。時間從第一列起算。前三列全程按住同一次滑鼠左鍵，移到每個位置稍停，以便三處取樣。原方向的水平中心依序為 67.5%、50%、33%，垂直中心都為 50%。第四列是回到原構圖的結果。放手後另做兩段連續移動，數據見第 3 節。

1. 關閉全域快捷鍵，確認沒有註冊小窗鍵。用滑鼠開始輸出，取得一條指定裝置的 1280×720 視訊軌，音訊軌為 0。
2. 滾輪放大、按鈕縮小，再調到 1.60 倍。從偏離中心的位置按下，確認框沒有跳動。按住時移動，放開後再等 700 毫秒，對照最後位置沒有改變。
3. 用滑鼠點建議名稱，儲存全景、近景、右側。切換途中拖曳接手，放開後仍停在接手的位置，再依序切換機位及回到原構圖。
4. 量測資料收錄的九次實接各自從頭到尾維持同一軌、同一個輸出工作階段。每次滑鼠流程的鍵盤事件為 0，人物設定檔的 SHA-256 保持相同。測完停止接收與輸出。實接未使用會議程式、實體攝影機或麥克風。

## 2. 版本與修正

| 版本 | Git 提交 | 建置指紋前 12 碼 | 查核範圍 |
| --- | --- | --- | --- |
| 取景整合 | [`60b674f`](https://github.com/HaruLerrz/belka-avatar-cam/commit/60b674f78ac48993af4de76fb35a0cfbe775e8eb) | `7b9322624d20` | 純滑鼠、4／6／8 FPS、主窗還原 |
| 中斷修正 | [`463a901`](https://github.com/HaruLerrz/belka-avatar-cam/commit/463a901d7d5e32b061da8316185d46d0c7ade0a1) | `fe23485c5d0c` | 系統失焦與最小化，另做一般視窗 8 FPS 實接 |
| 補邊修正 | [`6cac479`](https://github.com/HaruLerrz/belka-avatar-cam/commit/6cac479af5191264b93871c9dd01d9ab7e89fcd5) | `20061604af1c` | 實接對照圖、4／6／8 FPS、逐像素邊界檢查 |

三次均在提交前建置，建置資訊的來源提交欄位各指向上一個提交。表中列出實際收錄程式的提交。完整建置指紋另存於量測資料。基準為 `58ad8ddf9f104904b5242559efbec0936a9fe679`。

- 拖曳時保留捲軸和提示列空間，避免水平拖曳產生垂直位移。前一筆 IPC 回覆不會清掉下一筆等待送出的指標位置。
- 人物貼片、表情或身體姿勢有變時重新合成，其他時候沿用未套用鏡頭效果的合成畫面。主窗最小化且正在輸出時仍更新動作與取景時間，略過看不到的本機預覽像素處理。接收端照原設定送出。還原時立即取樣。
- Windows 最小化小窗時，文件可能仍回報有焦點。中斷修正讓主程序通知小窗結束抓取，保留最後已接受的位置。已分別測到文件仍有焦點時最小化、真的失去焦點、按住時關閉再開啟。三者在持續輸出時都保留當前取景。
- 另用兩組合成人物與場景確認重開從原構圖開始、機位名稱及位置保留、相同機位目錄下不同人物不串用。檢查改名、拒絕空白、更新、取消清除、確認清除、快速切換、跨界放手、焦點及 Shift 微調。實接中確認保持頭部、前傾、點頭與說話狀態。表情另有偏好與切換模擬測試。
- 邊界修正將有效場景放進獨立畫布，再放大取景。這樣畫面到達邊界時，雙線性內插不會取到外側補邊的顏色。
- 主視窗四處、小窗兩處的離線圖解均解碼成功，圖片有替代文字。

## 3. 連續性與延遲

使用「清晰」1280×720、舊筆電鏡頭質感、自然眨眼開啟、訊號不穩關閉、緩衝 0 ms。每次將最低與最高 FPS 固定為同一個測試值。兩段反向拖曳的量測區間從第一次按住到第二次放開，含中間短停。取最靠近兩端的輸出狀態作差，與接收器取樣時刻的偏移記在 `counterBoundaryOffsetMs`。

以下記錄補邊修正後的結果。前兩次建置的五組量測也保留在量測資料中，按 `build` 欄區分。

| 主窗 | FPS | 秒 | 送出 | 新幀 | 重複 | 佇列丟棄 | 傳送丟棄 | 配對數 | 指標到主預覽通知 p50 / p95（ms） | 指標到接收 p50 / p95（ms） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 一般 | 6 | 9.06 | 54 | 52 | 2 | 3 | 0 | 48 | 1 / 99 | 309 / 484 |
| 最小化 | 4 | 9.07 | 36 | 36 | 0 | 0 | 0 | 33 | 1 / 1 | 730 / 762 |
| 最小化 | 6 | 18.14 | 109 | 100 | 9 | 5 | 0 | 65 | 1 / 3 | 443 / 623 |
| 最小化 | 8 | 11.07 | 89 | 85 | 4 | 0 | 0 | 67 | 1 / 4 | 359 / 463 |

指標到接收的估計值從小窗收到 `pointermove` 事件開始。以抓取起點和位移找出對應取景，從接收端逐幀縮圖中的 405 個 RGB 取樣點配對最接近的構圖。只納入可唯一配對、沿拖曳方向首次出現的中間位置，排除貼邊後重複的指標位置。主預覽通知只量到主視窗收到新取景參數為止。接收時間包含輸入、渲染、鏡頭與接收頁回呼。測試沒有量實體螢幕顯示時間。

| FPS 與主窗 | 接收回呼 | 縮圖變化 | 相鄰相同 | 最長變化間隔 ms | 兩段放開前辨識的移動位置數 | 四次切換中間位置數 | 點選到接近目標 ms |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| 6 一般 | 212 | 56 | 155 | 332.5 | 24 / 23 | 2 / 2 / 3 / 3 | 836 / 829 / 854 / 914 |
| 4 最小化 | 198 | 36 | 161 | 288.4 | 15 / 14 | 1 / 2 / 1 / 3 | 1200 / 1326 / 1190 / 1358 |
| 6 最小化 | 407 | 101 | 305 | 500.6 | 31 / 33 | 2 / 1 / 1 / 2 | 863 / 840 / 832 / 906 |
| 8 最小化 | 219 | 73 | 145 | 413.3 | 32 / 32 | 3 / 1 / 3 / 3 | 907 / 818 / 831 / 779 |

接收器回報的軌道設定為 30 FPS，實際回呼次數以表格為準。接收器可多次呈現同一個來源幀，縮圖差異也包含鏡頭質感變化。來源重複及丟幀以第一表為準。四組拖曳中，接收回呼間隔超過 250 ms 的次數均為 0。每段都辨識到終點，沒有偵測到倒走。四次切換指接手後的機位 2、機位 1、機位 3、回原構圖，依序用 51 個候選位置估計進度。過渡時間為 500 ms，表內的接收結果另含輸出與接收延遲。

### 如何核對時間

- 分段用小窗實際收到的按下和放開事件。初次分析的固定前後時間窗混入了前一段尾幀，測試驅動程式也有在按下後 1,033 ms 才寫入時間標記的情況。改用指標事件重新分析九份既有記錄。先找到起始構圖，僅在下一次移動前追蹤該段終點。表中只計入放開前已觀察到的移動位置。資料中的 `seen` 另含起點與接收延遲後的尾幀。
- 6 FPS 最小化的第二段在按住 1,777 ms 後才收到第一次移動。從起始畫面到第一個新位置相隔 2,384 ms，其中包含輸入等待。開始移動後，該段相鄰新位置的最大間隔為 549 ms。
- 4 FPS 最小化的四次切換在原本 1,100 ms 的觀察窗內都只錄到中間位置，故保留 `nearEndMs: null`。表中統一用 `opticalTarget.firstConfirmedMs`，要求至少兩個回呼符合目標進度 ≥ 98% 且平均絕對色差小於 10。記第一個符合回呼的時間。最多追蹤 1,850 ms，且在下一個指令時刻加該組最小實測延遲前截止，末段以操作結束為上限。這是從接收畫面估計的時間，無法推算其他裝置的延遲。

### 其他時間區間

下表順序為送出、新幀、重複、佇列丟棄、傳送丟棄。中欄含儲存、縮放、拖曳、切換及復位。最後一欄是停止前最後一次可讀的累計，另含啟動、接收器連線和還原視窗等時間。

| FPS 與主窗 | 主要操作 | 含啟動的最後累計 |
| --- | --- | --- |
| 6 一般 | 212 / 201 / 11 / 5 / 0 | 272 / 256 / 16 / 9 / 7 |
| 4 最小化 | 104 / 102 / 2 / 2 / 0 | 149 / 146 / 3 / 4 / 0 |
| 6 最小化 | 224 / 208 / 16 / 8 / 0 | 302 / 282 / 20 / 12 / 0 |
| 8 最小化 | 225 / 208 / 17 / 0 / 0 | 322 / 292 / 30 / 4 / 0 |

## 4. 檢查範圍與重現方式

- 型別檢查與建置通過。最初 36 個測試檔共 295 項，290 項直接通過，其餘 5 項在建立連結時遇到 Windows `EPERM`，移到允許建立測試連結的隔離環境後，原測項 5/5 通過。中斷修正後另跑 11 檔 97/97，與前述範圍有重疊。檔名與結果見量測資料的 `tests`。
- 隱藏視窗使用模擬橋接。補邊修正後，取景 65/65、原小窗 31/31、頭身控制 8/8。偏好設定沿用同一套改鍵邏輯的 56/56、表情與停用錯誤 12/12、儲存競態 1/1。全域鍵的衝突、清除、重設與停用在模擬環境查核。Windows 接收試驗全程停用全域鍵。
- 像素檢查關閉鏡頭質感，讓純色內容與補邊可逐點比較。4:3 及寬景在 1、1.1、3 倍及相對兩角共取樣 20,000 個邊緣像素。修正前有 4,326 和 7,686 次超出單色通道容差 1。修正後兩組最大誤差均為 0，透明像素 0。另以 5 種尺寸、3 次內容變更、3 種倍率、4 個角落檢查 180 幀的所有像素，涵蓋 16:9、奇數寬高、同幀重用及無快取。這 15 項已包含在取景 65 項中。
- 載入先裁切的舊人物會出現升級提示，原檔保留。這次測的是開發版、合成畫面與 Windows 虛擬鏡頭。真人自然度、會議軟體接收、Mac 及安裝包另有驗收範圍。

### 可從工作分支執行的指令

以下用與本機測試相同的 Node 版本和套件。模擬介面測試需可用的 Electron。

```powershell
node node_modules/typescript/bin/tsc --noEmit
node tools/build.mjs
node tools/controller-ui-proof.cjs --live-framing
node tools/controller-ui-proof.cjs
node tools/controller-ui-proof.cjs --head-body-regression
node tools/preferences-ui-proof/run.mjs --execute
node tools/preferences-ui-proof/run.mjs --expression-edge
node tools/preferences-ui-proof/run.mjs --race
```

### 本機隔離測試命令

`$a` 代表本機測試工具與合成素材區，`$r` 代表已有交付目錄的工作區。這些路徑不隨原始碼散布。`setup10.py` 選定本機 Node，`checks10.mjs` 依 `tools/test.mjs` 的方式編譯指定檔案，使用 `--test-concurrency=1` 逐一執行。`isolated.py` 在隔離桌面使用獨立設定，啟動本機接收頁並限制裝置與解析度。以下保留實際執行的主要命令。

```powershell
python -B $a/setup10.py node_modules/typescript/bin/tsc --noEmit
python -B $a/setup10.py tools/build.mjs
python -B $a/setup10.py $a/checks10.mjs
python -B $a/setup10.py --test --test-concurrency=1 '--test-name-pattern=changed bank bytes create|fresh bank creation refuses|wrong parent or level|external changes and reparse|managed IDs never' build/test/avatar-persistence.test.mjs build/test/expression-family.test.mjs build/test/preferences.test.mjs build/test/source-scene-storage.test.mjs
python -B $a/setup10.py $a/checks10.mjs '^(asset-plan|layered-motion|expression-family-main|expression-main|preferences-main|source-scene-main|startup-main|startup-renderer|live-framing|framing-state|scene-view)\.test\.ts$' touched
python -B $a/extend.py xevents extended 6 1 pass1-6w wide
python -B $a/stream10.py stream8a
python -B $a/isolated.py finala-6w mouse 6 1 - wide
python -B $a/isolated.py finala-4m cadence 4 1 - mini
python -B $a/isolated.py finala-6m cadence 6 1 - mini
python -B $a/isolated.py finala-8m cadence 8 1 - mini
python -B $a/aspect.py edgecase5 legacy 6 5
python -B $a/aspect.py edgefix3 classic 6 3
python -B $a/aspect.py edgefix4 wide 6 4
python -B $a/isolated.py finalc-6w mouse 6 1 - wide
python -B $a/isolated.py finalc-4m cadence 4 1 - mini
python -B $a/isolated.py finalc-6m cadence 6 1 - mini
python -B $a/isolated.py finalc-8m cadence 8 1 - mini
python -B $a/fit10.py finalc-4m finalc-6m finalc-8m finalc-6w finala-6w finala-4m finala-6m finala-8m stream8a
python -B $a/edge10.py pairs10 finalc-6w
python -B $a/receipt10.py stream8a
python -B tools/check-release.py --root $r --json
```

對照圖封裝只保留 VP8 畫面區塊，移除色彩描述檔後核對壓縮資料完全相同。本機交付目錄檢查結果為 `issues=[]`、`stalePackageBytes=0`。這次沿用原有下載資產，沒有重新打包。

| 證據 | SHA-256 |
| --- | --- |
| [按住拖曳與回原構圖](evidence/live-framing-20261220/held-drag.webp) | `c71e384d561831db2644602cbec4ec0560761f2f003a1c7d45b06618d0978650` |
| [九組量測與測試範圍](evidence/live-framing-20261220/windows.json) | `fc3dc2807273d131783e9256a69c894b6960d70b6dbee4e31f5d23a12561e104` |

<a id="shot-repair"></a>
## 5. 機位儲存與切換返修

[監工複審](https://github.com/HaruLerrz/belka-avatar-cam/pull/11#issuecomment-7878772218) · [程式修正](https://github.com/HaruLerrz/belka-avatar-cam/commit/eb0b2b4e6ea98b58d4929b473f689ee695219d31) · [修前與修後數據](evidence/live-framing-20261220/shot-repair.json)

本節比較 `e2a9679` 和 `eb0b2b4`，建置指紋分別為 `20061604af1c` 和 `ffc63034edbe`。修正版在提交前建置。第 1–4 節是先前的接收試驗。本次保留原圖和數據，沒有重跑鏡頭傳輸。

| 重現方式 | 修前 | 修後 |
| --- | --- | --- |
| 儲存第三格 2 倍，延遲寫入，隱藏再顯示。分別讓寫入或重新顯示先完成 | 顯示「+ 儲存 3」，點擊開啟編輯 | 兩種順序都顯示原名，點擊直接召回 2 倍 |
| 回原構圖後刻意用過期的空位要求新增 | 檔案被換成 1 倍 | 拒絕覆寫，原檔逐位元組相同。另開程序仍讀到原名、x=0.40、2 倍 |
| 首次讀取延遲 150 ms，先按機位 1，約 50 ms 後按機位 2 或復位 | 兩組都停在機位 1 | 每組只執行一個目標，分別到機位 2 和原構圖 |
| 拖到 x=0.40、2 倍後按住，接收召回或復位，600 ms 後原地放開 | 跳回舊抓取點 | 分別保持 x=0.65、2.5 倍及 x=0.50、1 倍。尚在等待繪製的舊位移也會取消 |
| 1 倍切到 2 倍，約 250 ms 時開啟編輯，穩定後才按更新 | 存成約 1.33 倍 | 存成 2 倍。若在過渡中確認，就存當下可見的框。單純改名保留位置 |

- **狀態與檔案。** `framing-state.test.ts` 修前 9/13、修後 13/13。同一批新測試套用到兩版，原有更新測項各自使用該版的 IPC 操作。另三檔 25/25。使用實際儲存模組、隔離檔案與獨立 Node 程序確認寫入和重啟。初次讀取與按鍵間隔另用計時器複驗。全域鍵直接呼叫處理函式，未註冊作業系統按鍵。
- **隱藏小窗。** 原版的六份小窗資產已對照前次建置雜湊。搭配相同的模擬橋接與指標事件，11 個對照案例有 9 個在原版重現異常，修後 11 個都通過，已計入修後的 80/80。倍率標籤會四捨五入，測試等到過渡完成再檢查精確值，另對照過渡中按下更新時的實際框寬。
- **Windows 11 x64 程式實測。** 在獨立桌面以合成資料啟動及重啟程式，使用實際小窗、主程序與機位檔。兩次皆停用全域鍵，鏡頭輸出關閉，主窗與小窗的鍵盤輸入均為 0。用滑鼠拖曳、切換途中接手、復位、更新及改名，重啟從原構圖開始，三格可按名稱召回，原人物設定檔雜湊不變。

### 複驗指令

型別檢查、建置和隱藏小窗使用第 4 節的 `tsc --noEmit`、`node tools/build.mjs`、`node tools/controller-ui-proof.cjs --live-framing`。下列命令可在安裝鎖定相依套件的工作區重現四檔測試。依 `tools/test.mjs` 的設定先編譯，再逐一執行。

```powershell
$cases = 'framing-state','live-framing','scene-view','preferences'
foreach ($case in $cases) {
  node --input-type=module -e "import {build} from 'esbuild'; await build({entryPoints:['packages/avatar-core/test/$case.test.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:'build/test/$case.test.mjs'})"
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
}
node --test --test-concurrency=1 build/test/framing-state.test.mjs build/test/live-framing.test.mjs build/test/scene-view.test.mjs build/test/preferences.test.mjs
```

量測摘要 SHA-256 為 `5f7ce6d4f0400039fd1fb64787ed12335c4f5177f3687a98d46535f1943b26d3`。公開資料只包含合成場景及彙整結果。
