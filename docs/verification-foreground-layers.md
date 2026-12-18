# 真圖層身體與小幅說話返修

本文件為舊 0f8 範圍。單一說話循環與可選分層已由[兩階段三素材與說話 v4](verification-three-assets-framing-v4.md)取代；下列舊 PASS 不作新版或自然度驗收。

日期：2026-12-06（Asia/Taipei）。本輪App **0f8f810bab82**，production source `c47526e97daca6f18937ada85f135982cb4b14b9`，118 inputs；fingerprint `0f8f810bab8210384492ef5de38edfb821600436a28792c60e440b67d2e0517d`。

## 1. 問題與結果

184版實際連續錄影仍有頭髮雙輪廓及右肩椅背變形。前輪靜態數值、CPU/GPU一致與原生renderer取樣沒有涵蓋這個品質失敗，不能繼續稱身體已通過。Light與原版共用合成方式；換CUDA／大模型不能替平面合照分出正確髮絲與椅子。

本輪改用真正透明的人物F/A與完整固定房間B，停用舊估計遮罩的身體，保留舊頭、眼、嘴及備份讀取。GUI只有一個「準備穩定身體」入口：複製AI指令＋儲存參考PNG，再一起匯入兩PNG或ZIP。自動依透明度辨識、共同縮放、顯示兩層和合成預覽，不要求JSON、命名或手動去背。新來源需要重新製作一次動態，模型沿用；取消回原人物，元件錯誤保留圖層重試。

每個前景texel先premultiply再內插，只合成一次F over固定B；零姿勢也合成，不混原合照或估計的舊房間。局部臉部動作只在A>.98處套神經texture delta，髮絲半透明色不變。這是固定透明輪廓的小幅平面微傾，不是未見角度或立體頭髮重建。

說話v3選現有較小的0–7姿勢來回，仍每0.8秒一輪，最後0.25秒精確閉嘴；不拖慢節奏、不混合兩張嘴。沿用原圖集及模型，既有v3人物不必重新製作。閉嘴停止不再張開，其他姿勢循最近中性錨點退出。仍為手動切換、沒有聲音同步。

## 2. 已完成的分層驗證

- Node **475/475 PASS、0fail/skip**，concurrency2、110.8秒；包含原格式相容、RGBA codec、分層parser/alias/預算、真PNG converter/addon及player。focused數是其中範圍，不再相加。最後TypeScript與production build通過。
- 選取實際main原碼的隔離handler mock **14/14 PASS**：錯誤F/B/C在probe/worker前拒絕、matching reuse、取消與過期來源、真converter/strict importer、body ready失敗恢復、persist失敗rollback及不覆蓋較新source。只讀當前使用者真12檔，解碼93,509,344B；新straight codec/restore/import仍通過，頭眼嘴可用、舊估計body禁用。不是Electron／真鏡頭測試。
- 隱藏renderer私有source snapshot＋明示mock analyzer/bridge **26/26 PASS**：三步AI、免JSON配對、取消回原人物、進度、重試逐SHA保留兩層、換備份清saved狀態、一般本機錯誤不推給AI。1536×1024兩層marker經共同cover仍對齊，不同aspect明確拒絕。真FG11檔還原後GPU不可用時，靜態F+B仍有圖、頭部動作繼續、身體禁用。這份UI fixture不算神經或最終dist自然度驗收。
- 真長髮公開照片＋獨立CC0背景，唯一新來源經正式coordinator→真140格worker→strict FGv2 importer，**177.47秒**、11檔、解碼**58,902,400B <96MiB**。未新裝套件或模型；既有Light runtime只讀檢查580,705,648B。第一個遠景QA未偵測到單臉、未跑神經；修正QA上半身構圖後成功，保留失敗。
- Intel UHD兩個硬體WebGL context一致、CPU premult參考最大差1；零姿勢精確合成。此為compositor能力，不是Light模型在所有Intel GPU的驗收；髮辮案例也不能當散亂細髮ground truth。

本機小型證據：`layered-body-final-checks/full-node.log`、`foreground-patches-proof/main-handlers-evidence.json`、`body-layer-ui-proof/2026-12-05T18-58-29-829Z-unP8TD/evidence.json`、`native-motion-proof/layered-long-hair-20261205T1854Z/generation-evidence.json`。真人QA圖片與動態只留ignored本機，未提交或放進安裝包。

額外MODNet候選未能排除椅子，因此沒有採用；唯一試用模型25,888,640B已按SHA精確刪除，保留失敗證據。沒有新增matting模型、Torch/CUDA或付費API/CI。

## 3. 設計與驗收邊界

沿用本對話實讀三技能：awesome-design-md／Raycast中性層級；awesome-design-systems／Apple HIG與Fluent的操作命名、真實狀態、取消與重試；open-design的繁中排版與state coverage。新增兩層對照留在原工作區，沒有換字體、框架或要求素材DIY。Shader沿用highp、單一座標及premult規則，未加入Three.js。

AI交回的人物仍須本人確認身份、透明邊緣、椅桌是否歸背景與共同光線；程式無法保證AI一定產生正確圖層。公開QA的不同人物/房間只驗技術分層，不冒充自然光影整合或當前使用者新版照片驗收。Mac仍為未簽章／未公證候選，沒有真機啟動、生成、Gatekeeper或會議軟體驗收。本輪不操作使用者App、前景、OS鍵盤、鏡頭、麥克風或會議軟體。

## 4. 最終dist連續影像

正式dist renderer SHA `5ddc2becd9dbe6e9aa50cbe1d05acdc3c0c87aa5bf116e427e4fde492323ac86`，main SHA `f95dfe246937e729b53f2a7b70cb1af7e42dbf6bdd503a199720f6451f469314`。真新FG11檔透過最終播放器，4／6／8FPS各完整12秒，共**478/478 PASS、216逐tick樣本**。包含保持頭部同時左右傾／前傾、完整回正、小幅說話與停止到中性；兩個隱藏硬體context逐pixel一致，零／極限姿勢CPU premult參考max差1。

獨立detail run **78/78 PASS**，補6個同版受控姿態的原生1:1髮辮／肩椅crop，以及3個實際GPU→CCD→signal處理畫面。Root與獨立代理均親看fullscene roundtrip contact及兩組native連續crop；這個公開照片案例未見舊輪廓雙影或桌椅隨肩移動。此為固定圖層技術案例，不是普通光線自然度、散髮ground truth或當前使用者新圖層的驗收。

完整證據 `native-renderer-proof/2026-12-05T18-59-32-065Z/evidence.json`；3個4／6／8FPS小MP4共292,196B。細節證據 `native-renderer-proof/2026-12-05T19-02-02-374Z/evidence.json`。前一輪harness在切FPS時錯誤重用舊Aim seq，保留FAIL；修正工具的單調序號後重跑全段。未修改production以繞過錯誤、未重新跑神經。

兩組暫存profile分別5,462,755／5,462,736B，逐目錄無link清理通過。只啟動隔離show:false fixtures，mock bridge不含產品main/preload、OS快捷鍵或會議／媒體裝置。UI私bundle的source fingerprint也與正式0f8版相同，但分析器仍為明示mock，沒有混成真人生成驗收。

## 5. 三平台完整封裝

| 平台／元件 | bytes | SHA256 |
| --- | ---: | --- |
| win32-x64 / desktop-setup | 198222526 | `562412e1a93bdf6eab363552e271cc34073d15d0fa357e8e0e027140d6b2b3bd` |
| darwin-arm64 / desktop-candidate | 160346328 | `21667c50b37ab9c9e3546ba6b6652bb71dfd8790b87a109095ed6982a6b458c7` |
| darwin-x64 / desktop-candidate | 164801994 | `a234b34a23633368aba65c04f5192a415bad47ea2843648a88fa9f3c36669132` |
| win32-x64 / optional-light-components | 381790103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

三平台逐一綁定相同118份production來源、12份dist及未變的worker/math/template/Light pins。Windows完整Setup獨立唯讀驗包通過（334entries，未啟動App）；Mac兩ZIP的CRC、每entry SHA、Mach-O架構及14相對symlink通過，未執行Mac。

每份主包<200MB；Windows全新主程式＋Light共 **580,012,629B**，已安裝Light不重抓。精確退休舊184三主包與本輪Windows中間ZIP **721,037,743B**，相關小metadata **321,811B**；Light原381,790,103B/SHA未變、沒有新Setup cache副本。release含三平台與Light，最終 **905404070B**；保守峰上界 **1,107,057,966B <1.2GB**。不是整個工作區或使用者已裝runtime容量。

封裝證據 `offline-package-preparation/20261205T185750Z-0f8-layered-body/evidence.json` 及final-metadata-inventory.json；Windows獨立驗包 `bootstrap-full-package-proof/20261205T190715Z-96a61488/evidence.json`。執行fixture與後續工具提交差異由兩份fixture-source-binding.json保留；production renderer始終相同5ddc pin。

[公開機器摘要](evidence/dev6-foreground-layers-summary.json)。維持Draft PR，未合併、部署、上傳GitHub Release或執行CI。
