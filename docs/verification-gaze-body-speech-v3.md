# 獨立視線、身體姿勢與說話 v3 返修

> 2026-12-06 使用者實錄發現本版身體椅背洗色與底線，並回報說話過慢。這份歷史測試不能視為視覺品質已通過；後續修正與同圖對照見 [身體／說話返修](verification-body-speech-repair.md)。

本輪對應 `0.1.0-dev.6 · 337be04c60b3`，production source `63653cca5967a50638cc71791aea2813b701b7d6`，112 個輸入；完整 fingerprint `337be04c60b3aa54c5519a972bbbf9c974f62e1123a2bba35eba64d640517391`。前輪 `6b06c08cc45e` 的記錄保留在 [前輪文件](verification-puppet-webcam.md)，不能拿它的 renderer 驗證數量代替這一輪。

## 1. 這次改動

- 小控制窗提供「眼睛跟著轉頭」，預設不勾；未勾時使用與頭部姿勢綁定的眼部素材維持鏡頭視線，勾選才跟隨轉向。與「放開後保持姿勢」分開控制。舊人物可按「準備視線切換」，新人物一併準備。
- 控制部位可切換「頭部與視線／身體姿勢」。身體向上為前傾、左右為側傾；頭部與身體各自保存姿勢。「全部回正」／Esc／關閉小窗會解除兩者。保持姿勢由有焦點時的明確操作鎖定，切到會議後不要求背景視窗持續送鍵盤事件。
- 說話更新為 `lp-speaking-motion-v3`。取代 v2 收唇／嘟嘴控制，採通用短句相對嘴部動作。主視窗「更新說話嘴型」只換說話素材，其他動作保留。舊 v2 完整素材仍能讀取播放，但不再標示為最新版。
- 修正 GPU 準備階段中文亂碼：隔離 Python 的 `-I` 會忽略環境的編碼選項，現在直接以 `-I -B -X utf8 -u` 啟動；JSON wire 使用 ASCII escape，Node 以 UTF8 串流解碼。不是改字型或把亂碼藏起來。

不增加模型、Torch／CUDA 或出貨影片。照片與人物仍留本機；不開實體鏡頭／麥克風，不進行訓練、收音或語音同步。

## 2. 視線與說話的實際推論

視線素材 `look-camera` 與原 `look-control` 的 SHA、來源和完整中性畫面綁定。16 格內 14 次實際姿勢推論；眼部區域 152×36，新增解碼量 350,208 bytes。眼部以外逐像素等於相同姿勢的原圖，首尾中性完全一致。另以兩個不同身份比對眼球相對位置，選擇保留來源視線，不採盲目的反向眼球補償。這是有限角度的模型結果，不保證所有眼鏡、眼形與拍攝角度都正確。

說話來源是 OJjnr 的 CC0 [Wikimedia.webm](https://commons.wikimedia.org/wiki/File:Wikimedia.webm)，不是使用者影片。只取 0–1.5015 秒、37 個姿勢，依固定 [LivePortrait 官方 lip-only 索引](https://github.com/KwaiVGI/LivePortrait/blob/9b294b3d0536135442ea73cb01e6cb3ca7029dd3/src/live_portrait_pipeline.py#L309-L316)擷取 18 維相對動作，gain 0.65；模板 6,543 bytes、SHA `c85fae03ae1fb6c0e3adaf48061c422317c942b89218c24305b3b98fd34bd51d`。前段與句間保留閉嘴間隔，沒有再疊加 pout、purse 或單一開口控制。

真實 v3 49 格／12FPS 生成使用 38 次嘴部推論、11 格重用可信中性，20 個不同嘴型；首尾及閉嘴間隔精確回到中性，嘴部遮罩以外原像素不變。沿用原照片頭部、眼睛及姿態；模型仍可能重建不屬於本人的牙齒或口腔，不以靜態 contact 或測試數量宣稱自然度已通過本人驗收。

## 3. 有限的身體微傾

身體控制是人物遮罩上的小幅平面變形，最大約 0.7° 側傾及 2.6% 淺透視前傾，不是 3D 身體生成。不自動反覆搖晃，遠處背景不跟著人物移動。遮罩與填補背景各為 320×180，新增解碼量 460,800 bytes；只在準備時用現有 IMAGE segmentation 模型一次，沒有新權重。露出的窄背景邊緣由鄰近背景估計，複雜線條、椅子或遮擋不保證還原，因此限制傾斜幅度。

播放採 raw WebGL2 shader；CPU 參考路徑不放入產品作慢速 fallback。Intel UHD／D3D11 實際 proof 的快取合成 p50 約 14–15ms、p95 約 16–17ms，含完整 upload／readback／row flip 的 p95 不超過 21.3ms；這不是整個 App 的 FPS 保證，也不代表 AMD、Mac 已實測。已知軟體 rasterizer 明確停用身體功能並顯示原因，頭部控制仍可用。

合成順序為「頭部 → 視線 → 身體 → 整景鏡頭質感／訊號效果」。中性姿勢逐 byte 直接回傳來源；GPU 兩 context 一致、對 CPU 參考最大差 1／255；遠處背景不變。額外 caller output buffer 為 3,686,400 bytes，並非零記憶體成本。

## 4. 素材契約與本機證據

真實頭部＋眼睛＋身體＋v3 嘴型的 12 檔完整素材，strict import／serialize／記憶體 ZIP roundtrip **9／9 PASS**。解碼總量 **93,260,736 bytes**，小於原有 96MiB 上限；ZIP **23,705,951 bytes**，小於原有 32MiB 上限。沒有提高資源上限，也沒有複製整份私人 PNG bank。原來源、完整中性、頭部及非說話素材 SHA 均保留；只有預期的說話更新。

私人證據留在 `artifacts/local`，不進 Git 或交給同學：

- `native-motion-proof/look-camera-production-20261205T160636Z`：實際視線 addon。
- `native-motion-proof/speaking-v3-production-d5-20261205T162513Z`：實際 v3 49 格、contact 與短播放。
- `body-lean-proof/d5-neutral-matching-20261205T161846Z`：同來源中性畫面的 segmentation／身體素材。
- `look-camera-actual-proof/20261205T162750Z-body-speech-v3-571230aa`：12 檔 roundtrip、全部輸入 SHA。
- `gaze-body-speech-v3-final-proof`：最終 TypeScript 與 Node 完整測試 log。

TypeScript 在最終來源通過。共用核心的 `8051` 版本 Node **434／434 PASS，0 fail／skip**，native **27／27**、Light **13／13**、封裝 Python **20／20**；最終 `337` 只改控制窗一行互動判斷，主 renderer／main／原生來源逐 byte 不變，控制窗另做最終回歸檢查。這些是不同範圍，不相加成單一產品驗收數字。舊 v2、舊無視線／身體素材保持可讀；新增 addon 均強制校驗來源、完整中性與相依素材。

## 5. 設計與使用界線

沿用 [DESIGN.md](../DESIGN.md) 記錄的三份技能：awesome-design-md 的 Raycast 層級與緊湊工具窗；awesome-design-systems 的 Apple HIG／Fluent 狀態、焦點和鍵盤慣例；open-design 的 state coverage、繁中排版與可理解的下一步。兩個 checkbox 清楚分離視線與保持姿勢，沒有改框架或加入外部字型。另讀 shader 技能，用於 highp、座標一致與 GPU 編譯／回讀檢查，沒有加入 Three.js。Blender 動畫指南只用於適用性評估，本專案沒有採 Blender 管線。

此輪限定 hidden、隔離的 fixture；未操作前景程式、會議軟體、實體攝影機、麥克風或 OS 全域按鍵。Windows 鏡頭移除／重新啟動仍待真實系統驗收；Mac 套件仍未簽章／公證，Finder／Gatekeeper、CPU 生成、鏡頭及會議軟體均待 Mac 真機。不以列出缺口冒充完成驗收，也不聲稱動畫無法辨認為生成結果。


## 6. 最終控制窗與 renderer 整合

最終 `337be04c60b3` 的實際 controller HTML／CSS／JS hidden mockbridge **31／31 PASS**；380px 與最低 320px 主要按鈕、繁中、升級入口、忙碌狀態與捲動均通過，7 張截圖共 251,150 bytes；新版 ready／body busy／最低視窗 footer 已檢視，其餘沿用相同 HTML／CSS 的前版全圖檢視。另有獨立回歸 **8／8 PASS**：勾保持、拖頭到 `(1,±1)`、切身體但不拖、按說話／點頭，四組都不會偷偷送出身體姿勢或產生越界錯誤。原 `8051` 確實失敗的紀錄保留；最終修正只允許正在進行的身體手勢提交保持，不把選取部位當作有互動。

實際 production renderer **796／796 PASS、156 個取樣**：4／6／8FPS 的頭部與眼部索引、身體左右／前傾／中性直通、雙 consumer、晚加入、視線切換、舊狀態忽略、整景質感與訊號效果順序及像素一致均通過。完整 49 格有 20 個不同嘴型；六秒低 FPS 取樣各為 24／36／48 幀、7／10／14 個可見嘴型，不要求低 FPS 顯示每一個中間格。停止說話當下精確回到閉嘴中性像素，0.5 秒後回 idle。兩個 Intel 硬體 WebGL context 輸出逐 byte 一致，與 CPU 參考最大差 1／255。

Renderer proof 起於 `8051`；最終 `337` 的 renderer SHA 仍精確相同：`2b8a13dc018b075d3d9279e633ef47049176b9adeb49d676d106135cd1c357f9`，`renderer-reuse-337.json` 記錄映射，未把舊 controller 冒充新控制窗驗證。主視窗及 main 未變，controller JS 最終 SHA `0ec7a6573c8120bec2dff1fd76c78a045aac943212cd5f73867908f2a47d5002`。

證據分別在 `controller-ui-proof/2026-12-05T16-38-10-688Z`、`controller-ui-proof/2026-12-05T16-38-09-356Z`、`native-renderer-proof/2026-12-05T16-36-11-598Z`。796 項是同一整合 fixture 的斷言，不是 796 次真實會議驗收。fixture 使用 mock bridge、顯式 DOM focus／pointer shim，不啟動 product main、不註冊 OS 全域快捷鍵；renderer 使用真實圖集和硬體 WebGL。

初輪 fixture 的分數像素捲動、離屏舊 paint、工具初始化 seed 與閉嘴格索引假設皆保留原結果並修正工具；沒有為配合工具更改產品播放。最終小控制窗 7 張及 renderer contact 均已實際檢視，暫存 profile 已依限定路徑清除。


## 7. 三平台封裝與精確清理

| 平台／元件 | bytes | SHA256 |
| --- | ---: | --- |
| win32-x64／desktop-setup | 198,061,368 | `06701334b4d7ad4f1773f536e1ea38f16113501a90ec47b1c0336c936f132fa5` |
| darwin-arm64／desktop-candidate | 160,184,455 | `b8583b6beab42c72492df2c19df0a0fdbbd5533be67bdbde1ac73aa8c0b8b4f4` |
| darwin-x64／desktop-candidate | 164,640,124 | `f3f6dc1bb6d135b29b4ccc1fc35c2bffde9b2d1c9c089173ab45bbe77b8609cf` |
| win32-x64／optional-light-components | 381,790,103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

Windows完整Setup唯讀verifier通過，334 entries／展開440,313,207 bytes；每檔SHA、payload SHA、PE及installer footer均核對。沒有實際安裝或啟動App。Mac兩ZIP全部CRC／entry SHA、Mach-O架構與14個相對symlink通過；沒有Mac執行證據。每份主程式<200,000,000 bytes；新native JSON及worker／math／Light來源逐entry核對。

Windows全新主程式＋Light共 **579,851,471 bytes**，既有Light不必重抓。本輪三舊6b06包與Windows中間ZIP按原SHA真實移除 **720,509,264 bytes**，只保留小收據；Light位元組未變。release最終含小文件 **904,919,525 bytes**、4個binary，峰上界 **1,106,909,673 bytes** <1.2GB；沒有複製runtime／模型或留下新Setup cache副本。

本機封裝證據：`offline-package-preparation/20261205T163936Z-337-gaze-body-speech-v3/evidence.json`與`final-metadata-inventory.json`。全部離線，未執行CI、未上傳GitHub Releases、未合併。公開小型摘要見 [dev6-gaze-body-speech-v3-summary.json](evidence/dev6-gaze-body-speech-v3-summary.json)。
