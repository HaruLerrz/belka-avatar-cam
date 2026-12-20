# 場景流程恢復與留邊檢查修正

本輪 build `8cb7b413c87c`，production fingerprint `8cb7b413c87c8b4f14627ebce0332e88c7802e46b270b6b153535e54da058aec`。TypeScript／build 通過；本文件完成時尚未封裝，以下 UI 證據是來源快照，不冒充已安裝程式或模型驗收。

## 根因與修正

- 照片預檢拋出 `SourcePhotoNeedsPreparationError` 時，舊 renderer 直接重設第 1 階段，清掉流程中的已確認圖／分層引用，造成 UI 退階；原圖檔沒有被刪除。現在保留階段、已確認圖與分層供重試，只有本人明確選擇 AI 重整才重開第 1 階段。確認角色必填，單張 photo 不得使用 `layers-confirm`；缺 pair 留在第 2 階段，已有 pair 的重啟／重試會載回三素材。
- 純合成座標確認另一個通用問題：960×720 的 4:3 內容左右留邊成 1280×720 後，臉部像素幾何不變，原 `12%` 門檻卻由 115.2 px 變成 153.6 px，等於內容寬的 `16%`。現在只用經 bounds 驗證的 `contentRect.width` 作原 12% 分母；rig 座標仍在完整畫布，100 px 臉高、眼／嘴的絕對細節門檻不變。未傳 contentRect 的 legacy 行為不變，沒有對任何人的臉調閾值。

第 1 階段新增次要入口「這張已是完整場景，直接確認」。只有不透明照片可使用，仍先開完整圖確認，由本人按套用後才進第 2 階段；可恢復已退階的流程，不自動判斷圖片合格、不猜測分層配對，也不繞過後續三圖檢查。

## 本輪證據

| 範圍 | 結果 | 本機收據 |
| --- | --- | --- |
| 實際 click／reload／缺 pair／有 pair／人工完整圖確認／typed failure 後重試 | 29/29 PASS | `artifacts/local/three-asset-ui-proof/2026-12-06T04-17-47-578Z-QL91NQ/evidence.json` |
| 人物／房間角色指令與各自複製操作 | 21/21 PASS | `artifacts/local/three-asset-ui-proof/2026-12-06T04-18-32-561Z-8EH3Tr/evidence.json` |
| 真正 production 純幾何：padding 不變性、invalid rect、legacy 與原細節門檻 | 14/14 PASS | `artifacts/local/padding-rig-invariance-proof/content-rect-fix.json` |

合計本輪 64 項檢查。修前受控 baseline 保留於 `artifacts/local/three-asset-ui-proof/2026-12-06T04-11-24-193Z-qRl2kJ/evidence.json`：前 8 項通過，第 9 項注入 typed 預檢錯誤後，確實觀察到流程回到 scene、approved 為空。這是公開素材的受控重現，不是使用者私圖失敗重現。首輪 `04-10-04-644Z-Z6YAQq` 因 fixture 回交原參考圖被 parser 拒絕，另保留，不算產品失敗。

UI 使用實際 renderer、parser、Canvas 與 Temp scene storage，但照片分析刻意注入錯誤／mock landmarks，動態製作也明示 mock：實際 NN 呼叫為 0，沒有載入或下載模型，未讀取使用者私人影像，不開實體相機、麥克風或會議軟體。純幾何測試只用合成 landmarks。沒有新的外部 GPT 生成、真 alpha 成品品質、真人自然度或會議軟體驗收，亦不能據此斷言使用者當次錯誤必由 padding 引起。
