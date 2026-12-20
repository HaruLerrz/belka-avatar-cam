# 身體合成與說話節奏返修

> 後續退回：184fa51de134 的實際連續錄影仍有髮絲雙輪廓與右肩椅背穿幫。本文數值／像素檢查未涵蓋此品質失敗，不再視為身體功能通過。新修正改採真透明人物與獨立房間；舊素材保留頭部、眼睛與說話，停用估計遮罩的身體動作。

日期為 2026-12-06（Asia/Taipei）。本輪對應 `0.1.0-dev.6 · 184fa51de134`，production source `a5b90055231931ca246f9ecfe208720818112839`，112 inputs；fingerprint `184fa51de1349126aac07cdbab98512de998abf3d5684edaa28e716b6850f0a3`。

## 1. 使用者實錄與前版失敗

使用者提供的 `337be04c60b3` 螢幕錄影中，身體微傾使椅背變成灰白色，下緣出現淺色直線。逐格檢視後以其當前黑 T 恤人物的既有 neutral／mask／background 重現，沒有拿前輪圍巾人物代替驗收。前版0姿勢直接旁路，遠處背景不變與CPU/GPU一致都沒有涵蓋接近0位移的邊緣色跳；本次明確補上此類檢查。

所有使用者圖片、影片及人物 bank 只讀，不提交 Git；未操作執行中的 App、實體攝影機、麥克風、會議軟體或 OS 全域按鍵。

## 2. 身體修正

兩個根因都在合成公式：

- 舊版以 `oldAlpha*4` 替換背景，再以 alpha 除法推回前景顏色；當 soft mask 把椅背算入部分前景，估計背景的誤差被放大，微小位移就產生大片洗白。修正為非負且總和1的 coverage transport，只用 `max(oldAlpha-newAlpha,0)` 的新露出差額補背景，移除不穩定的反推顏色。
- 舊版 RGB 越出照片採clamp，但 mask 越界直接變0，畫面下方被裁掉的身體因此變透明。現在 RGB／mask 使用一致的clamp；觸及裁切邊的位移用smoothstep平順收至0，最外列精確留原像素，避免補成一條背景帶或拉長最後一列。

沒有縮小前傾或側傾係數、關閉功能、針對某人的臉／椅子寫座標，也沒有新增模型、重製人物或改素材格式。這仍是有限平面微傾；露出的隱藏背景使用原有估計，不能還原照片未提供的房間內容。

使用者黑T與兩個既有公開人物的 hidden Intel 硬體 proof：黑T近乎0姿勢舊max RGB跳131、新0；另外兩身份舊146／123、新0。底列舊max差165–207、新0。兩GPU context逐byte一致，對CPU參考最大差1／255；含readback p95約12.1–16ms，這是隔離body kernel，不是整App或會議FPS保證。14 focused測試通過。

Root與獨立審查者實際檢視完整影像、±側傾／前傾、±.01近零姿勢的原生肩椅及下緣crop；兩個公開身份亦檢查。白椅斑及底線不再出現，沒有以零差異數字代替視覺檢視；未觀察到同類新亮邊或大塊貼圖形變。結論限這些本機樣片，不宣稱使用者自然度或會議軟體已驗收。

## 3. 說話節奏與停止

既有v3的兩個24格半段逐pixel相同；一組開合按12FPS需2秒，當前黑T在4FPS下可連續約1.5秒沒有精確回中性。單純線性加速2.5／3倍，又會讓低FPS漏過短閉嘴間隔。

新版只調整player：每0.8秒一輪，0–550ms取frame0–19，550–800ms固定exactclosed20。401種起始取樣相位比較中，4／6／8FPS都保留閉嘴樣本。眼／頭／原嘴型形狀不變，直接沿用已完成v3圖集；沒有新增ML推論或元件。

同時修正停止漏洞：舊版在已閉嘴frame23停止，仍逆播23→16→10而重新張嘴。現在認0、20–24、44–48為v3閉嘴錨點，已閉嘴直接進待機或下一動作；其他姿勢按有效速度到最近閉嘴，最長350ms。舊v2及legacy時序維持相容。說話仍為手動切換，沒有音訊同步，模型重建牙齒仍須本人預覽。

## 4. 私人小型證據與設計

- `artifacts/local/body-speech-return-20261206`：原錄影contact、0／8／14秒全解析度失敗畫面及目前素材的只讀來源稽核。
- `artifacts/local/body-lean-proof/coverage-fix-20261205T172338Z`：3身份GPU對照、近零／肩椅／下緣crop、4秒6FPS前後小片及獨立視覺審查收據。
- `artifacts/local/speech-tempo-proof/20261205T172331Z-f8c9`：當前黑T的1×／2×／2.5×／3×／paced候選10秒比較片、4FPS時序contact與只讀SHA。

三設計技能規範沿用 [DESIGN.md](../DESIGN.md)，本輪修改合成及播放時序，沒有新UI元件或依賴；shader採相同座標／精度及CPU對照規則。原生Python、模型及Light包不變，使用者資料未寫入。


## 5. 最終版本的核心與影像管線

最終 TypeScript 通過；完整 Node **442／442 PASS、0 fail／skip**，concurrency2，約75.8秒。Body14及player29屬其中的focused範圍，不再相加成另一份驗收數量。

Actual current ClipPlayer直接使用當前黑T的既有圖集：4／6／8FPS各401種起始相位，共1203case／58947sample；閉嘴250ms取樣窗至少1／1／2格，closed20真RGBA等於其neutral crop。30種閉嘴停止後350ms不再重開，57種開嘴停止最慢275ms到neutral；161個共同時間的雙歷史與lateconsumer逐frame／RGBA相同，201個舊v2時序樣本維持12FPS。舊337實際source另在記憶體重現closed23→16→10重開，before／after分開保存；不是只測複製的排程公式。證據 `speech-tempo-proof/actual-core-20261205T172958Z-f8c9/evidence.json`。

最終built renderer **871／871 PASS、171個actual取樣**，SHA `7f5a1ac5c8cad28faa484fb44fec4412ff919e5b75ccb25c43e7bc58c12e1ff7`。直接只讀當前黑T真12檔素材，decoded **93,509,344 bytes <96MiB**；4／6／8FPS驗head／cameraeyes／body、狀態版本與lateconsumer、CCD／signal處理順序、預覽／輸出像素一致。六秒正常說話各24／36／48取樣、11／17／20種嘴型；完整atlas仍20種。開嘴停止≤350ms到精確neutral、閉嘴格立即idle並持續保持，均通過。未複製私人PNG或再跑Face／seg／LP。

證據 `native-renderer-proof/2026-12-05T17-31-31-209Z/evidence.json`；contact右格刻意開啟舊有signal effect以驗證處理順序，並非本輪身體破圖。原生worker／math／v3模板與Light來源未變；沒有宣稱重新生成模型或新的神經品質驗收。

Main SHA `7b7e698a7ab3de8291e8aeb7cc3dad27908508c10a6c2fa3fbbbb04c13baa3da`、controller JS `0ec7a6573c8120bec2dff1fd76c78a045aac943212cd5f73867908f2a47d5002` 與337逐byte相同；原實際mini31與回歸8沿用相同碼，不重跑無關UI。新的renderer是真實重跑，沒有沿用337的796項冒充本輪。

這些hidden fixture使用mock bridge及明示DOM shim，不啟動product main、OS全域鍵或會議。全部暫存profile在限定路徑清除。自然程度仍需本人預覽；Mac真機啟動、生成、Gatekeeper及會議軟體尚待驗證。


## 6. 三平台完整包與清理

| 平台／元件 | bytes | SHA256 |
| --- | ---: | --- |
| win32-x64／desktop-setup | 198,075,096 | `50d14644cf0c6e6d4bb0b911094f62e325bbc785016163f975a4795433989459` |
| darwin-arm64／desktop-candidate | 160,198,155 | `340bba14348950431073b819ec3b354c5eaa2b196bea91c04b31971a0bb4147a` |
| darwin-x64／desktop-candidate | 164,653,819 | `9c0efb9594e7e2d582687b635fd71b474c2ed8f8c290fe2cd4ba761d05dc7721` |
| win32-x64／optional-light-components | 381,790,103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

Windows完整Setup唯讀verifier通過，334entries／展開440,329,777 bytes；payload／每entry SHA及PE核對，未實際安裝。Mac兩ZIP CRC／entry SHA、Mach-O架構及14相對symlink通過，未執行Mac。三包主renderer均為本輪7f5a1ac5…，原生／v3JSON／Light pins不變。各主包<200,000,000 bytes。

Windows首次主程式＋Light共 **579,865,199 bytes**，既有Light不用重抓。舊337三包與Windows中間ZIP按exact SHA真實移除 **720,849,190 bytes**，保留小收據；Light原檔未變。release最終 **904,960,814 bytes**、4個binary，峰上界 **1,107,044,105 bytes** <1.2GB，無新Setup cache副本。

本機離線封裝證據 `offline-package-preparation/20261205T173519Z-184-body-speech-repair/evidence.json`及final-metadata-inventory.json；未執行CI、未合併或上傳GitHub Releases。[公開小型摘要](evidence/dev6-body-speech-repair-summary.json)。
