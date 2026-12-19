# 前景紋理融合與說話節奏修正

本輪為來源修正與限定範圍驗證；文件完成時尚未封裝。舊人物與原始三素材保留，不把本輪結果當成完整新人物、連續自然度或會議軟體驗收。

## 前景融合與相容性

前景紋理版本為 `fg-texture-delta-v2`。以 `a = alpha / 255`，紋理權重改為 `smoothstep(.94, .98, a)`；合法實心 alpha 250–255 全部套用神經紋理，避免高 alpha 區仍混留原紋理。alpha 0–239 的 RGB 保持靜止，240–249 使用連續過渡；實心素材的 `.98` 有效性門檻沒有放寬。

Straight RGBA 的紋理差值以 `F + gate × (C_t − C_ref) / a` 回到前景色域，gate 為 0 時不做除法。alpha、半透明輪廓、透明區隱藏 RGB 與固定背景不變；沒有用兩張不同位置的完整臉做時間交叉淡化。96 MiB 解碼／32 MiB ZIP 上限不變。

未帶版本的舊 FG 人物仍可還原、播放，parser 依舊版本保護軟邊；未知版本拒絕。主程序不再把舊版本當作新製作的可重用結果。需要新融合時，由本人按一次更新，從保留的原始人物／房間／完整圖完整重製；不從舊神經影格逆算來源，也不宣稱只補一個 addon 就能升級整包。取消或失敗保留舊人物與取景，新 addon 必須先完成整包更新。

## 說話節奏

沿用 v4 的 49 格與五個閉嘴錨點，不改嘴型幅度、不重生素材。以原始 12 格／(24000/1001 Hz) 約 0.5005 秒的動作為參考，單段動作限制為約 0.460–0.541 秒，不再把八段動作拉長填滿 18 秒。18 秒僅作有界定位區塊，區塊內有 24 段四種短句的 seeded 排序及短停頓。

32 個計畫、768 段的實測動作為 0.460–0.540 秒、停頓為 0.226–0.274 秒；停頓測試容許界限為 0.18–0.35 秒，實測範圍不冒充所有 seed 的保證。相同 seed／elapsed 時間的結果不依顯示 FPS，4／6／8 FPS 同時間取樣、晚加入與長時間 seek 均有檢查。這是手動說話動畫，不是聲音同步。

## 分組驗證

| 範圍 | 結果與證據 |
| --- | --- |
| 節奏與既有 ClipPlayer | 41/41 PASS：`artifacts/local/speech-cadence-repair/evidence.json`；純時間與播放邏輯，0 NN。 |
| FG 版本與進口契約 | 20/20 PASS：`artifacts/local/foreground-texture-version-proof/evidence.json`；合成 RGBA，含 legacy、unknown tag、alpha／soft RGB、roundtrip。 |
| 真 production converter | 9/9 PASS：覆蓋 alpha 250–255、多背景、clamp／量化及軟邊；已包含於下一列，不能再加一次。 |
| 主程序與 converter 合組 | 27/27 PASS＝main 18＋同一組 converter 9：`artifacts/local/foreground-upgrade-proof/2026-12-06T04-49-34-662Z/test-output.txt`。 |
| 隱藏 UI 更新生命週期 | 22/22 PASS：`artifacts/local/three-asset-ui-proof/2026-12-06T04-50-08-388Z-5ORsf6/evidence.json`；早取消、worker 取消、失敗回舊、更新成功一次、原取景保留與同卡進度。模型明示 mock，0 真 NN。 |

以上是分組收據，不合成新的總測試數。TypeScript 與 diff 檢查通過；沒有在本輪重新執行完整回歸套件。

另以本機 3 次 DML 神經姿態及 1 次 CPU 478 landmarks，將同三個姿態套入真正 production delta 作前後對照；兩位審查者親看，這三姿態的重複鏡框已消除。逐像素檢查 alpha／透明區隱藏 RGB／背景差值均為 0，來源合成差值為 0。這只驗三姿態的融合，不是完整新 bank、長時連續動作、跨人物自然度或會議軟體真機驗收。原始私人影像、來源識別與原始視覺證據不納入版本庫；此處只保留 aggregate 結論。

補充相容回歸：既有完整場景／分層／重試流程 29/29 PASS（`artifacts/local/three-asset-ui-proof/2026-12-06T04-52-49-358Z-k0umtX/evidence.json`），角色指令 21/21 PASS（`artifacts/local/three-asset-ui-proof/2026-12-06T04-52-46-768Z-xnEj3r/evidence.json`）。兩組與更新生命週期同 production fingerprint `e116df381a2ba641d4b7583515dc93f666daaccc2ea14186ec2e8c82f463045e`，本機建置亦通過。
