# 啟動效能、安裝體積與版本留存驗證

量測日期：2026-12-11（臺北時間）。依 [工單 0003](work-orders/0003-startup-footprint-release-history.md)及 [PR #5 追加證據](https://github.com/HaruLerrz/belka-avatar-cam/pull/5#issuecomment-7605548912)。這是開發預覽版修正驗證，不是 Windows／Mac／Webex 正式版完整驗收。

## 量測身分與環境

- 安裝中的 Windows 程式是 `94b07fb411ad`，與目前下載頁的 `75eb2d3e1ba6` 不同。安裝目錄只讀程式檔與 data 聚合 metadata，沒有讀私人照片或 data 檔名。
- 前後啟動比較的 baseline 固定在 PR #5 起點 `7fb258b092852dd7786eed2f7261e056c452db0b`；其 production fingerprint 是 `75eb2d3e1ba6da55b1de87e395490677e980369a1cf7f5633efb7e633d8d2cf5`，與現行下載包相同。不是拿舊 94b 的程式行為代替目前版本。
- Windows 11 Pro 10.0.26300、Intel i7-10875H（8 核／16 執行緒）、約 64 GiB RAM、NVMe SSD；Intel UHD + NVIDIA RTX 2080 Super Max-Q。Electron 45.6.1／Chromium 156.0.8078.129／Node 24.23.0。
- 兩版本共用一份隔離 runtime；同一 EXE、模型、原生元件、portable storage 檢查與公開測試資料。沒有啟動已安裝程式的私人 profile、下載製作模型、訓練或執行付費 CI。

## 安裝後的 239 MiB 單檔

官方 Electron ZIP 的 `electron.exe`、安裝中的 `Belka Avatar Cam.exe`，以及 75eb Setup 內同名 EXE，三方均為 **250,806,784 bytes（239.188 MiB）**，SHA-256：

`31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32`

這證明本專案只是重新命名該官方 EXE；人物、模型和本專案 JS 沒有被打進這個單檔。官方 ZIP 為 158,652,403 bytes，SHA-256 `e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d`，已與[官方 SHASUMS](https://github.com/electron/electron/releases/download/v45.6.1/SHASUMS256.txt)核對。

[固定版 BUILD.gn](https://github.com/electron/electron/blob/v45.6.1/BUILD.gn)把 Electron 原生程式、Chromium content 與 Node 連結進 EXE；DLL、PAK、ICU、語系及 snapshots 仍是獨立必要路徑。不能把「單一 EXE 239 MiB」解釋成旁邊 DLL 已重複包入，也不能由檔案大直接推定啟動慢。官方[效能指南](https://www.electronjs.org/docs/latest/tutorial/performance)要求以實際瓶頸安排載入時機。

### 容量總覽

| 對象 | logical bytes | 去重 file allocation bytes | 備註 |
| --- | ---: | ---: | --- |
| 已安裝程式，排除 data | 441,670,883 | 442,354,704 | 338 檔，94b |
| 已安裝 data | 652,358,338 | 657,576,424 | 2,923 檔，只 stat |
| 上述合計 | 1,094,029,221 | 1,099,931,128 | 不含 MFT／目錄／其他磁碟管理成本 |
| 現行 75eb Setup | 198,701,029 | 不作安裝占用 | 壓縮下載，SHA 見證據 JSON |
| 現行 75eb 包內展開 | 441,704,828 | 未安裝因此不冒稱 allocation | 337 entries |

不是 198 MB 的 Setup 就代表安裝只占 198 MB。兩種版本也不混為同一份安裝快照。

### 75eb 包內逐類容量

| 類別 | 檔數 | 展開 bytes | ZIP entry 壓縮 bytes |
| --- | ---: | ---: | ---: |
| app-dist-code-and-assets | 21 | 2,871,741 | 720,013 |
| app-dist-source-maps | 5 | 3,259,430 | 774,776 |
| app-dist-wasm | 2 | 19,022,670 | 5,820,834 |
| app-licenses | 36 | 7,784,573 | 7,557,339 |
| app-package-metadata | 1 | 175 | 147 |
| bundled-analysis-models | 2 | 20,130,433 | 18,475,871 |
| electron-dlls | 6 | 40,472,008 | 16,342,006 |
| electron-icu | 1 | 10,824,576 | 4,622,761 |
| electron-licenses | 2 | 5,707,031 | 696,269 |
| electron-locales | 55 | 51,194,848 | 12,752,310 |
| electron-main-executable | 1 | 250,806,784 | 109,125,242 |
| electron-pak | 3 | 14,868,529 | 14,721,946 |
| electron-v8-snapshots | 2 | 1,128,168 | 298,263 |
| first-use-bootstrap-not-runtime | 190 | 8,895,551 | 2,567,202 |
| native-camera-component | 4 | 1,247,765 | 590,261 |
| other-program-metadata | 5 | 14,523 | 5,004 |
| source-snapshot | 1 | 3,476,023 | 3,419,515 |

72 個 Electron 檔案合計 375,002,056 bytes，占展開體積 **84.90%**；已安裝版與 75eb 對應 72 檔逐 SHA 相同。官方 ZIP 另含本包已排除的 `default_app.asar`（110,835 bytes）。

### data 聚合

| 類別 | 檔數 | logical bytes |
| --- | ---: | ---: |
| chromium-session-cache-and-storage | 72 | 12,636,955 |
| component-model-files | 7 | 321,782,067 |
| installed-preparation-components | 2767 | 259,345,357 |
| other-data-metadata-only | 11 | 10,983,440 |
| root-preferences-and-metadata | 2 | 534 |
| saved-avatar-and-source-data | 64 | 47,609,985 |

模型、製作 runtime、已存人物與 Chromium session 分別列帳，沒有把人物快取當成 EXE。data 為當時檔案 metadata 快照，未凍結或修改使用者資料。

## 修改與狀態界線

1. 先建立主視窗、安裝 renderer 事件與可用介面，待 window paint-ready 和 renderer ui-ready 雙條件後，才啟動人物還原／表情家族檢查及運算元件檢查。
2. 只有通過 source、PNG／動態包、家族與三張場景完整性驗證的既有人物才可發佈；renderer 完成預覽及輸出資格回報前，main 仍拒絕開始輸出。
3. 已存人物的中性分析若仍綁定同一 source SHA，重用分析及原動態包，跳過重跑 MediaPipe 與重存同一圖包。不省略完整性驗證，也不重新生成動態。main 只用一次性、同物件／source／全包 digest 票據，重用剛從磁碟完整解析的 bundle，消除 metadata validation 內第二次 PNG 解碼；IPC clone、內容或來源不符仍回完整 parser。
4. 明確區分還原中、空人物、失敗可重試、略過改選照片及就緒。取消／關閉與較新的操作使晚到結果失效；失敗不刪舊檔。舊家族 metadata 遷移須由目前 owned run 原子提交。
5. Mac 的 environment 初始回覆不再等待完整製作元件；實際鏡頭啟動時的 runtime／檔案身分檢查保留。Mac 真機狀態仍另列。

介面沿用 `DESIGN.md`：awesome-design-md 的 Raycast 深色層級；awesome-design-systems 對應 [Fluent 局部載入與具體狀態](https://fluent2.microsoft.design/components/web/react/core/spinner/usage)；open-design 的 `state-coverage.md`／`animation-discipline.md` 保留空、載入、失敗、取消及重試。未知工作量沒有假百分比／ETA，沒有全頁遮罩或新框架。hegelian-design-reasoning 用於把必要檢查移到正確時間位置，而非刪除其責任。

## 計時方法與適用範圍

啟動器以外部 monotonic timer 記錄子程序建立至各事件收到的時間；主程序使用 `process.uptime()`，renderer 使用自身 `performance.now()`。跨程序時鐘沒有假裝同步；表內「啟動至事件」採共同外部接收時間，phase duration 採同程序時鐘。

- `first-js` 是進入診斷入口後、require 產品 main 前的第一個記號。啟動至此包含 Windows loader、V8／Node bootstrap、觀測器及傳遞成本；**純原生 loader／防毒／SmartScreen 個別耗時 UNKNOWN**，不是一個純 loader profiler。
- `ui-interactive` 的軟體定義是兩個實際主要 click listener 已綁定、可布局且 enabled，並完成真實只讀 `clock` IPC round trip。隱藏模式中只代表 handlers／bridge-ready，不代表使用者已實際點擊可見視窗。
- `avatar-preview` 要求 preview 控制已就緒之後，又有一幀真正寫入 preview canvas；`start-output-enabled` 要求真實 output 按鈕已 enabled。全程沒有呼叫 output:start、開啟相機或 Webex。
- 同一公開 Pexels 8499301 source PNG（735,115 bytes，SHA `289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f`）與來源綁定分析；七段 synthetic transport atlas 解碼 54,902,784 bytes。18 個 saved profile 檔、家族與完整三圖場景經 production parser／重啟讀回驗證；不是神經推論、自然度或私人使用者資料量測。
- fresh 是新的 Chromium／App profile；warm 是同一 profile 接續重開。沒有重開機或清 OS page cache，故 **OS cache-cold NOT_RUN**。兩組均在同一實機，不可稱跨裝置性能保證。
- 前景試跑在使用者要求後已中止並保留部分結果；後續全部隱藏。正式前後比較只使用相同 hidden 條件；after 的真實可見視窗／前景操作待使用者明確同意，不能拿隱藏 paint-ready 冒充可見驗收。

正式 **24／24** 次 hidden 啟動均完成必要事件（兩版各 12；每情境 fresh／warm 各三次），沒有任何 first-window-visible 事件。after production fingerprint：**b6e7b2a5ead7**。

| 情境 | n／版 | UI handlers＋IPC before→after 秒 | 人物預覽 before→after 秒 | 可輸出 before→after 秒 |
| --- | ---: | --- | --- | --- |
| 空人物／新 profile | 3 | 6.50 → 2.69 | — → — | — → — |
| 空人物／暖啟動 | 3 | 6.92 → 3.13 | — → — | — → — |
| 完整已存人物／新 profile | 3 | 12.42 → 2.54 | 19.88 → 11.20 | 19.88 → 11.20 |
| 完整已存人物／暖啟動 | 3 | 11.62 → 2.54 | 19.94 → 9.51 | 19.94 → 9.51 |

表為中位數，小樣本不作 SLA／顯著性保證。完整人物新 profile 的預覽範圍為 before 18.34–23.34 秒、after 9.70–13.03 秒；暖啟動為 before 18.32–23.28 秒、after 8.96–12.34 秒。所有逐次時間與 min／max 均在證據 JSON。

完整人物新 profile 的各時間點：

| 共同觀測事件 | before 中位秒 | after 中位秒 |
| --- | ---: | ---: |
| 啟動至第一 JS 記號（複合量） | 0.17 | 0.14 |
| Electron ready | 2.10 | 1.81 |
| 視窗物件建立 | 12.05 | 1.91 |
| 隱藏視窗 paint-ready | 12.35 | 2.49 |
| 主要按鈕 handlers／bridge-ready | 12.42 | 2.54 |
| 人物預覽 | 19.88 | 11.20 |
| 可開始輸出 | 19.88 | 11.20 |

純 OS loader 與防毒時間仍未知。上述複合第一 JS 約 0.1–0.2 秒，與後續數秒的驗證／探測分開記錄；沒有由 239 MiB EXE 大小推導出慢的因果。

完整人物六次（含新／暖）的同程序 phase duration 中位數：

| 階段 | before 秒 | after 秒 | 界線 |
| --- | ---: | ---: | --- |
| portable storage 安全檢查 | 1.01 | 0.90 | 仍在 userData／instance lock 前，未削弱 |
| restoreAvatar | 4.16 | 2.63 | 去除同一主程序內第二次 PNG parse，磁碟比對保留 |
| 表情家族 | 2.23 | 1.96 | base bank／家族綁定保留 |
| 加速元件檢查 | 3.08 | 4.90 | 移至 UI 後、與還原重疊；本身未證實變快 |

並行階段的 wall time 不可相加。after renderer restore 中位約 1.39 秒，實際 PNG bitmap decode 中位約 0.132 秒；baseline 沒有等價 renderer 細項掛點，因此其 PNG／模型單項列未分離，不把整段差額歸給 MediaPipe。本 fixture 沒有 bodyLean 功能，六次 WebGL body 初始化均明記 not-run；不冒充 WebGL／GPU 實機通過。


## 體積取捨

本輪不改寫／縮減官方 EXE，不裁 DLL、ICU、PAK、非 SIMD WASM 或授權檔案。55 個語系合計 51.19 MB；如果將支援語系縮到 zh-TW + en-US，理論可減 50.01 MB，但尚未驗證 fallback、原生對話框及各 OS，**不列為已安全排除**。source maps 約 3.26 MB（壓縮 0.77 MB）屬較低風險候選；不為很小的下載節省犧牲本輪可診斷性。源碼與 notices 有對應授權義務，不能一概刪除。

| 本輪同工具建置 dist（非 Setup） | before bytes | after bytes |
| --- | ---: | ---: |
| 程式／資源 | 2,878,229 | 2,900,107 |
| source maps | 3,262,742 | 3,304,665 |
| WASM | 19,022,670 | 19,022,670 |
| 合計 | 25,163,641 | 25,227,442 |

修正版 dist 增加 **63,801 bytes**；官方 EXE、DLL、語系、模型與原生元件沒有裁剪。**本輪沒有降低 EXE 或安裝後大小，也沒有產生／覆寫新 Setup**，不把啟動改善說成瘦身成功。重建 baseline 的 dist 與已發布 75eb 的 dist 相差 9,800 bytes；本輪只以相同工具重建的兩版作 dist 差額，沒有把 production fingerprint 相同當成編譯檔逐位元相同。Setup 總量／安裝後 after 容量須在後續獨立新版本封裝後另測。


| 選擇 | 可能收益 | 成本與未驗證風險 |
| --- | --- | --- |
| 保留 Electron，修正載入順序和快取重用 | 可直接沿用 Win／Mac UI、global shortcuts、WebGL 與 offscreen BGRA bridge；本輪以真實同條件量測驗證 | 官方 EXE 仍為 239.188 MiB；後續拆載入／語系裁剪須另外驗證 |
| Tauri／系統 WebView | 自身 shell 可較小；由 OS／共享 runtime 提供 WebView | Windows 仍依賴 WebView2，Mac 使用系統 WKWebView；Node／Electron IPC、檔案與 offscreen 輸出需適配，未有等價性與包大小實測 |
| Win／Mac 分別原生 UI | 可避免每 App 自帶 Chromium | 維護兩套 UI／渲染與資料移轉、重新驗 MediaPipe／WebGL／背景送幀及 Mac 簽章；不在本輪批准的小修範圍 |

[Tauri 官方 webview 說明](https://v2.tauri.app/reference/webview-versions/)與 [Microsoft WebView2 distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)說明外部 runtime 依賴；Microsoft 的 Fixed Version binaries 本身超過 250 MB。不能只比替代方案的小 shell EXE 與本案完整 runtime。現在的 [Electron offscreen API](https://www.electronjs.org/docs/latest/api/web-contents#event-paint)也需有替代能力，不能未驗證就全面更換框架。

## 發布留存與恢復

[版本留存規範](release-retention.md)已把本機 1.2 GB 容量守衛與雲端歷史分離。版控內封裝／檢查／停用的手動 CI 沒有自動刪雲端 Release 的入口；兩份 ignored 歷史一次性退役工具仍受舊固定 main／repo／附件守衛，原 SHA 保留，沒有納入新發布預設流程。舊一次授權不可沿用。

匿名 API 讀回：94b、28a 仍為零附件；75eb 為 14 附件、合計 901,958,215 bytes。本輪沒有修改任何 Release／tag／安裝包。另見[歷史恢復盤點](release-recovery-inventory.md)：限定範圍未找到六份歷史主包原始位元組，小收據不等於完整備份；沒有執行恢復／上傳。

## 驗證、證據與待驗

- 完整串行回歸：**672／672 PASS**，0 fail／skip／cancel，248.98 秒。首次 648 PASS／24 FAIL 的紀錄保留；三個 source-extraction harness 補齊新依賴後，原 28 個 cases 的 assertions 不變，focused 28／28 及完整重跑通過。
- 新啟動 focused：main／lifecycle 15、renderer 10、單次主程序驗證票據 4；均包含在完整 672 中，不重複相加。
- TypeScript noEmit、桌面 build、stage diff 格式：PASS。隔離工具守衛 14、純 VM observer 4：PASS；不冒充產品 GUI。
- 程式提交：[38743b8a318c4074afcfa318e0f4183217458bb6](https://github.com/HaruLerrz/belka-avatar-cam/commit/38743b8a318c4074afcfa318e0f4183217458bb6)。量測時為該內容的 dirty 工作樹，原 build-info 保留當時祖先 SHA；提交後重建核對 main／renderer／preload bytes 完全相同，production fingerprint 仍 b6e7b2a5ead7，另附 committed binding，不改寫歷史 raw log 身分。
- 前景限制後的正式 24 次全部 hidden；after 真正可見視窗、實體操作、使用者私人 profile：NOT_RUN。沒有 Webex、虛擬鏡頭送幀、Mac arm64／Intel、簽章／公證或全語系裁剪驗收。
- PNG parse 仍在主程序執行，可能短暫延遲後續 IPC；這輪改善首次可操作與完整就緒時間，沒有宣稱整段載入的連續延遲／CPU profiler 已完成，也沒有聲稱移到 worker。


開發者重現方式見 [隔離 benchmark 工具](../tools/startup-benchmark/README.md)；預設 hidden，前景須另獲明確同意。精確重建須有已保存的公開 canonical PNG 及來源綁定分析，repo 本身沒有散布該影像／分析，不能宣稱只 clone 就能 exact 重現。

可公開的容量與啟動數據在 [去識別化證據 JSON](evidence/startup-footprint-20261211.json)；私人 raw logs、診斷入口及 fixture 收據留在 ignored 的專案證據區，沒有建立指向不存在 artifact 的公開下載連結。

這次不改目前下載的 75eb 安裝包，不合併、不強推、不發布。PR #5 保持 Draft；真使用者資料／實際前景感受、Mac arm64／Intel 真機、簽章／公證及 Webex 端到端另行驗收。
