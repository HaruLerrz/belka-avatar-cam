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

未操作使用者已安裝程式、資料、攝影機、麥克風或會議軟體；未下載模型、使用付費CI/API或訓練照片。單一公開QA樣片不代表所有照片的自然度驗收。Mac封裝與真機驗收分列。

## 實際圖集與本機交付

正式codec從公開QA來源建立可信opaque v1參照，套用真實v2 addon、嚴格attach並序列化重匯入通過。原前三列6,571,200 bytes逐RGBA差異0，其餘9個檔案的PNG、來源與中性圖保持原bytes。opaque圖集合計63,977,600 bytes；含前景背景預留的估計為上述67,664,000 bytes。證據：artifacts/local/expression-relax-v2-proof/actual-codec-2026-12-06T06-51-04-235Z/evidence.json。模型端最終來源與4個新姿勢：artifacts/local/expression-relax-proof/final-20261206T064808Z/final-model-evidence.json。

App 0.1.0-dev.6 · c90765812263，128個production來源；sourceRevision 6f8fbb1493d05dde9776a31b6d13ad75e9c0fbb3。三平台使用相同App來源，後續僅補交文件。

- Windows完整SetupUI2：198,548,224 bytes；SHA256 5cd4d5a3235d37ca81e9e2265e0ed83a8bf36aaa1dc5658280d7575a03b13520；336檔驗包通過，未執行安裝。
- Apple Mac候選：160,669,133 bytes；SHA256 e98bda5e194799d1dd2b8d875845e19d860ac5b3ec1192d5c26319cf80558dac。
- Intel Mac候選：165,124,791 bytes；SHA256 d85b1e8bd10c15128893e866f2315b01ca2ccdd7bc0dad750c9875aa1cfa234e。

Mac各392entries、架構、逐檔SHA與14個相對符號連結通過；仍未簽章、公證或真機驗收。不能以封裝檢查代表Mac正式可用。Light原檔沿用。

release現在只有各平台最新主包、必要Light與入口／小收據，總906,379,174 bytes；本輪峰值1,104,891,587 bytes，低於1.2GB上限。替換包驗證後，三個舊主包與本輪中間ZIP共722,737,730 bytes已精確刪除，歷史小收據保存；退役統計包含本輪新產中間檔，更新前後總量同為約906MB。沒有搬移舊二進位隱藏用量。

必要check-release：PASS／issues空／stalePackageBytes=0。結果與完整檔名：artifacts/local/release-refresh-c90765812263/result.json、release-check.json。三份入口同步c907，指引說明既有v1按「更新表情，加入嘴角放鬆」，完成後自行選「嘴角放鬆（減少笑意）」；保留原三段選擇與偏好。UTF-8指令文字已核對。沒有新模型下載或付費流程。
