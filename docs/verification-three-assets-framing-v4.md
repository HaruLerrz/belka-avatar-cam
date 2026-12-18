# 兩階段三素材、共同取景與說話 v4

本文件為舊 2198 範圍。完整製作的 96 MiB 故障、製作後取景及生圖指令精簡，改見[最新修復紀錄](verification-full-scene-view.md)。原 528 項／addon／UI PASS 不代表完整生成已涵蓋此次案例。

本輪建置 **2198d7a41d4d**，production source `249db37a006316455ab4c27a8675fbff3246b958`，125 份來源。這是本機 Windows 安裝候選與 Mac 雙架構候選；不把技術檢查視為全班自然度、Mac 真機或會議軟體驗收。

## 1. 現行流程

所有新人物固定兩階段。第 1 階段只取得完整不透明鏡頭場景，由本人先確認廣角透視、構圖與四周空間；第 2 階段把這張已確認完整圖交給 AI，僅拆透明人物與無人房間，保留投影、光線、人物外觀及畫布構圖，椅桌留背景。每階段都提供複製指令、儲存完整 PNG 參考及匯入結果，不要求 JSON、命名、手動對齊或預錄影片。已有三圖可依序匯入，不要求重生。

完整場景／透明人物／無人房間都保存原始 PNG、尺寸與 SHA。三張齊全才可製作，main 的 prepare／set／start 也強制檢查。固定草稿可重啟續作；錯誤拆圖保留已確認全景，取消恢復舊來源再恢復原人物；人物備份包含三張完整原圖和取景。舊 zip 仍可讀，缺三圖就引導補齊，不刪原人物或已裝模型。

共用 16:9 取景框支援拖動、方向鍵、縮放與還原最寬範圍；人物與房間使用同一座標。完整圖不因套用取景被裁掉。相機位置、焦距、工作距離影響視野與透視，裁切只能選原圖窗口；需要新視點或圖外空間時回第 1 階段共同生成。[攝影參考：Edmund Optics](https://www.edmundoptics.com/knowledge-center/application-notes/imaging/understanding-focal-length-and-field-of-view/)。通用 prompt 不以示範人的臉、房間、額頭或曝光為標準，沒有把個人影片加入出貨動作。

## 2. 說話素材與自然度邊界

通用 `lp-speaking-phrases-v4` 以同一公開來源控制係數建立四段短句，共用閉嘴錨點 0／12／24／36／48；在有限 18 秒區段安排不同短句、時長和停頓，使用共享絕對時間，不隨低 FPS 改變速度，也不隨機跳格。49 格不代表 45 種音素；沒有音訊同步、本人牙齒或口腔正確性的保證。舊 v2/v3 可讀，當前三素材人物可只更新說話素材。

三位無關公開 QA 人物以相同配方生成並檢視四段原生接觸表；另以公開長髮 FGv2 11 檔實跑最終 renderer。Root 已看完整景與嘴部對照，確認不同唇形／開口；公開素材本身光線不一致，模型牙齒及其中一人的原始不對稱仍可見，因此不宣稱普通相機自然度已對所有人通過。沒有新模型、訓練、個人參數擬合或額外 ML 依賴。

## 3. 檢查與原始失敗

- 全套 Node **528/528 PASS**、零 skip/cancel；TypeScript 與 production build 通過。先前兩輪失敗保留：缺 v4 檔的舊 mock、Windows 自有 TEMP 清理瞬間鎖，以及 timeout 可在建立 jobs 前觸發的測試假設；修正 fixture，沒有放寬正式來源、ownership 或 timeout 保護。最終全套重新執行通過。
- main／storage **31/31 PASS**：三圖門檻、原圖尺寸與 byte 保存、整張 AI 參考縮放不 crop、三 PNG 備份、草稿清除／重啟、非同步取消。AI 參考必要時全張縮到最長邊 2048，完整原圖維持不變。
- 同 fingerprint 隱藏 source UI **27/27 PASS**：真 storage factory、frame editor、PNG parser 與 canvas；照片分析和生成明示 mock。測到 stage1 pair-only 拒收、批准不跑模型、stage2 錯誤保留、取消回原、重開續作、共同取景與 input.scene。第一輪真取消來源 bug 已修，原 FAIL 保留；重開等待的 fixture 同步錯誤另保留。
- **exact dist wizard 21/21 PASS**：直接使用建置 renderer/HTML/CSS 原 bytes，不插內部 hook、不替換分析器，走完兩階段與重啟並停在最終照片分析前；model/WASM 請求與 motion 呼叫均為 0。AdGuard 外部注入嘗試全部攔截，不放寬網路 guard。工具路徑與注入計數的初版失敗保留；三縮圖視覺檢查使用同 fingerprint 的 source 捕捉，未冒稱該張來自 exact dist。
- 最終 renderer **1250/1250 PASS**，417 個樣本；4／6／8 FPS 各完整 18 秒短句加 1 秒停止，雙 context 逐像素一致、晚加入／一小時 seek 一致、五個閉嘴錨點停止與開口後 350ms 內回閉嘴。影片與兩張接觸表共 371,056 B，私人圖片未讀取。

renderer SHA `a7d17f814705eefb50e77c18bba9b6f32d37d7e0b6180369ab31ec940270a309`；main SHA `770ba3d4f8881c6d114b17120aba506782ef79fda1f503dcbb51d3c1c1791630`。詳細證據與 SHA 見[機器摘要](evidence/dev6-three-assets-framing-v4-summary.json)；本機原始紀錄在 `artifacts/local/framing-speech-v4-final-checks/final-checks.json`。

## 4. 設計與交付

沿用實讀 awesome-design-md 的 Raycast 中性層級、awesome-design-systems 的 Apple／Fluent 操作命名與鍵盤／取消、open-design 的繁中排版及 state coverage。三張具名縮圖、明確必經階段、獨立取消／重試、原生 modal 及原圖／輸出範圍對照落在同一介面，詳見 [DESIGN.md](../DESIGN.md)。沒有換字型、框架或新增 UI 依賴。

三平台完整主包逐一驗包後才精確退休舊 0f8 主包及 Windows 中間檔，Light 原包與已安裝模型沿用；主包硬上限 200 MB，release 保守峰值上限 1.2 GB。完整大小、SHA 與清理收據由隨附 delivery.json 和下方機器摘要記錄。Mac 仍未簽章／公證、未經真機啟動／生成／Gatekeeper／會議軟體；本輪不操作使用者前景 App、實體媒體或會議軟體，不執行付費 CI 或代付 API，不合併、不發佈 GitHub Release。

## 5. 最終完整包與容量

| 平台／元件 | bytes | SHA256 |
| --- | ---: | --- |
| win32-x64 / desktop-setup | 198352028 | `cb62675f8a576d927f00e13d96f2c060a50f7af8656cb8b48ffd3c5f11ff4a69` |
| darwin-arm64 / desktop-candidate | 160479350 | `e7671a320d54cf7a6badf0632ab00c5cbe6929e62c4c8fb255b9d587e8b254f4` |
| darwin-x64 / desktop-candidate | 164935012 | `d63289d1cefc858def0b9ff74739f08c344d27ad2a724dc38d210913dff8fa28` |
| win32-x64 / optional-light-components | 381790103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

Windows 全新主程式＋Light 共 **580142131 B**，已安裝 Light 不重抓。精確退休舊 0f8 三主包與 Windows 中間 ZIP **721610701 B**，小 metadata 另 322074 B。release 最終 **905800962 B／13 檔**，保守峰上界 1107501222 B <1.2 GB。Light 原檔／SHA 不變，無新 Setup cache 副本。這是 release 範圍，並非使用者既有模型或整個開發工作區的容量。

Windows 完整 Setup 另經 336-entry 唯讀獨立驗包，沒有啟動 installer 或 App；Mac 兩包 CRC、每 entry SHA、Mach-O 架構及相對 symlink 檢查通過，未執行 Mac。封裝綁定同一 125 份 production 來源、13 份 compiled inputs、v4 模板與 provenance。小證據保留於 `artifacts/local/offline-package-preparation/20261206T010021Z-three-stage-framing-v4/`，`final-metadata-inventory.json` 記錄三個入口更新後的完整 release 收據。
