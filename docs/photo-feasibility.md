# 照片轉接與固定原背景驗證

## 1. 實作範圍

`packages/avatar-core/src/photo-preparation.ts` 使用本機 MediaPipe Face Landmarker IMAGE mode 與 SelfieMulticlass。人臉偵測上限為 2，結果必須剛好一人；定位、分離及分層不開啟實體攝影機、麥克風或雲端生成服務。

以同一 canonical canvas 產生 source SHA-256、快取鍵、五官區域、24 點上下眼曲線與 mesh-avatar Rig。真人照片的眼球及上下眼皮窄帶由原圖取樣；眼區底圖使用鄰近皮膚插值補片。原圖閉眼紋理、口腔、額外表情照片尚未產生，張嘴保持停用；眨眼自然程度須看實際片段。

基礎合成保留原照片背景及人物外緣：先畫完整原照片，再將 runtime 畫面限制於固定、羽化的臉部與衣服內側遮罩。遮罩會侵蝕人物邊界並排除低信心區域。人物外緣與原照片背景維持原位置；微動幅度有限，無法據此宣稱可做大角度轉頭。

2026-12-05 使用者修訂要求課堂人物中性放鬆、嘴巴閉合，取消微笑動作。MotionController 的 mouthForm／eyeSmile／mouthOpen 固定為 0，但這不會改寫來源照片中的笑容或牙齒。先前微笑的 NASA 樣片只保留為歷史功能素材，不符合新的表情要求；像素變動與送幀通過也不構成真人動畫視覺驗收。新的來源及可見動畫須另行驗證。

## 2. 呼叫契約

`preparePhoto(canvas, { faceModelUrl, segmentationModelUrl, wasmRoot, onProgress? })` 回傳 `rig`、檔名到 blob URL 的 `assets`、固定座標 `regions`、`warnings`、`capabilities`、`composition` 與 `release()`。

呼叫端須完整遵守合成：

1. runtime canvas 需附加至 DOM 並有非零 CSS 尺寸；隱藏可用移到視窗外，不能 `display:none`。
2. runtime 用 `manual:true`、`fit:'contain'`、`padTop:0`、`padSide:0`、`preserveMouthForm:true`；停用 runtime 自動動作、待機及 hair sway，以共用 MotionController 為唯一動作來源。
3. `composition.sourceUrl` 是固定原圖；`composition.motionMaskUrl` 是同尺寸固定羽化遮罩。
4. 將 runtime canvas 明確縮放到 `composition.width × composition.height`，再以 `destination-in` 套用固定遮罩，最後疊至原圖。runtime 會乘上 devicePixelRatio，直接以自然尺寸 drawImage 會造成錯位。
5. `bodyAngleX`、`bodyAngleZ` 與 `mouthOpen` 固定為 0；不適合的閉眼照片以 capabilities 停用眨眼。
6. 銷毀使用這些素材的 runtime 後再呼叫 `release()` 撤銷 URL。

此模式不重建人物移動後的原背景空洞。後續可由介面引導匯出固定來源及遮罩，再匯入經驗證的人物、背景或眼口素材；素材匯入完成後仍須以實際畫面驗收。

## 3. 實際證據與重跑

以 Node.js 22.12 以上執行：

```sh
npm run prepare:models
node tools/photo-proof.mjs
node tools/photo-proof.mjs --review-video
```

工具將 NASA 官方公開照片下載至 ignored `artifacts/local/photo-proof/`，保存官方來源及使用依據，並使用本機 Electron 實際執行定位、分離和 WebGL runtime。輸出原圖、neutral／blink／nod／gaze、固定遮罩、診斷，以及 60 秒待機與動作 WebM。錄製 FPS 每個 session 在 7–24 之間獨立抽選，動作採單調實際時間。這是 software 照片渲染證據，無法代替 OBS 裝置或會議軟體接收結果。

2026-12-04 Windows x64 初次幀驗證：實際單人照片 canonical 763×960，人物覆蓋率約 0.407。點頭有 15,796 個有差異的遮罩內像素；遮罩外有差異像素為 0。檢視原圖、neutral 與 blink 後，人物五官對齊、原背景固定，眨眼可見；閉眼皮膚補片較柔，保留品質限制，不標記為自然程度驗收通過。

目前 60 秒實錄使用本 session 獨立抽選的 10 FPS、seed 989997695；實際記錄 60.022 秒、599 次渲染更新、VP9 WebM 3,455,716 bytes。採每次更新明確 requestFrame 擷取，避免隱藏視窗的自動擷取漏過短眨眼。Chromium 已逐一解碼十次預定眨眼附近及動作時刻；video-decode.json 同時記錄請求時刻及實際呈現的 mediaTime，9.102 秒的抽樣可看到閉眼。此 WebM 的 duration metadata 為 streaming 形式；本機 seek／解碼抽樣成功，實際錄製長度另由診斷記錄。先前獨立抽選 24 FPS 的第一版錄影保存在 recording-r1/，一秒快速檢查另抽選 16 FPS。

保留的失敗：Node 18 無法載入 Electron 45 安裝器；初版 detached canvas 被 runtime 調為零尺寸；初版未處理 DPR 的合成造成五官比例及位置錯誤，其圖片及診斷保存在 `failure-dpr-scale/`。修正後另行產出目前結果。

## 4. 來源與版本

- [mesh-avatar runtime 0.9.0](https://github.com/shinshin86/mesh-avatar-studio/blob/fb823c05c9963d241fec42e772959be562c927eb/packages/runtime/package.json)，對應上游 revision `fb823c05c9963d241fec42e772959be562c927eb`，[MIT 授權](https://github.com/shinshin86/mesh-avatar-studio/blob/fb823c05c9963d241fec42e772959be562c927eb/LICENSE)。本專案自行實作 landmark 與真人照片分層轉接，未把 Studio CLI 的選用雲端生成當成本機能力。
- [MediaPipe Face Landmarker IMAGE API](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker?tab=Web)；SDK 固定 0.10.21，[Apache-2.0](https://github.com/google-ai-edge/mediapipe/blob/v0.10.21/LICENSE)。模型來源及完整性檢查見 `tools/prepare-models.mjs`。
- [Face Mesh model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf) 與 [SelfieMulticlass model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Multiclass%20Segmentation.pdf) 均列出 Apache-2.0。遮罩不保證 pixel-perfect，品質仍需影像覆核。
- [NASA Eileen Collins 照片來源](https://www.nasa.gov/former-astronaut-eileen-collins/) 與 [NASA 使用條件](https://www.nasa.gov/nasa-brand-center/images-and-media/)。僅作教育／資訊性的軟體驗證；動畫為程式產生，不表示本人或 NASA 背書。私人使用者照片不提交或預設上傳。
