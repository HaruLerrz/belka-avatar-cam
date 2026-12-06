# 2026-12-06：減少原照笑意

## 行為

原先表情只能在原照基礎上增加笑容。新增「嘴角放鬆（減少笑意）」：來源相對smile=-0.30，沿用固定上游支援下界。這是小幅嘴角／臉頰調整，不宣稱能把任意大笑照片變成完全中性。原照、嘴角稍揚、微笑的偏好值0/1/2不改；新值3獨立保存，預設仍保留原照。新的通用生圖指令也明確要求平常看螢幕的表情，減少沿用參考人像的拍照笑容。

lp-expression-v2為16格4×4，前三列保留v1的0/.25/.60，末列-.30。每列四個原有眨眼程度。舊v1可繼續匯入與使用；收到尚無素材的放鬆偏好時實際回原照，直到明確更新。舊v1更新時重用可信前12格，只製作新的四格，失敗或取消保留原人物與全部其他動作。轉頭、點頭及說話沿用原照表情，回待機後恢復所選表情。

## 驗證

- Core／實際main handler／受控coordinator：20/20，涵蓋v1/v2、row3、既有像素保持、缺素材fallback、失敗／取消及模型前容量檢查。
- 前景轉換12/12；新升級案例先驗證opaque前12格，再逐RGBA複製原FG前12格，避免重建量化；其他素材保持，新增容量恰四格。
- 新偏好保存與重開1/1，保留原有值2，保存值3，拒絕值4並保留原值。沒有重跑先前49/12/1的介面套組。
- Native Python34/34、既有Light Python13/13，TSC／diff檢查通過。最初Light負界限案例找出validate_controls下界遺漏，修正後重跑通過並保留失敗記錄；模型運算式不變。
- 公開授權QA人物（與前輪同一來源）：先查看一格-.30張眼結果，確認小幅降低笑意且無明顯大皺眉／張口後，才補三格眨眼，共四個新的神經姿勢。16格比較圖已實際檢視；不是針對使用者臉部調整。base58,902,400 bytes＋v2 atlas8,761,600 bytes＝67,664,000 bytes，未提高96MiB上限；較v1增加2,190,400 bytes解碼容量。

證據分組：

- artifacts/local/expression-relax-v2-proof/ts-2026-12-06T06-48-29-446Z/evidence.json
- artifacts/local/expression-converter-proof/v2-relax-20261206/evidence.json
- artifacts/local/expression-relax-v2-proof/preferences/tests.txt
- artifacts/local/expression-relax-proof/final-20261206T064808Z/evidence.json

未操作使用者已安裝程式、資料、攝影機、麥克風或Webex；未下載模型、使用付費CI/API或訓練照片。單一公開QA樣片不代表所有照片的自然度驗收。Mac封裝與真機驗收分列。
