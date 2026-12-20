# 完整人物先製作、取景後調整與備料失敗修復

本輪 App **64237c9daa5a**，production source `e333dd7bb3d193d66a3799563cee323c5fee3928`，127 份 production 來源。這是本機 Windows 安裝候選與 Mac 雙架構候選，不代表所有人物自然度或 Mac／會議軟體真機已驗收。

## 1. 失敗原因與修正

2198 的實際完整製作在約 97.81 秒、look-control 後段碰到 `Native complete decoded budget exceeds96MiB`。worker 的 failed event 原先只換成泛稱錯誤，stderr／code 被丟掉且 job 清理後沒有診斷；因此介面只剩「本機動作備料失敗」。前輪三位公開人物的 v4 證據是說話 addon 路徑，不能用來證明此次完整生成能成功。

新流程先用全部場景製作人物，不將使用者選的縮放與裁切烘進模型來源；同時以 exact-cell 圖集移除空白格，保持每格 RGBA、動作與 96 MiB 解碼上限。完整預算在第一個神經 frame 前檢查全部 clips、固定來源／中性圖與前景背景預留量。合法 RGB 灰遮罩、錯誤遮罩與極限尺寸均有檢查；超預算先顯示原因及第 1 階段補足場景空間的操作，不要求重裝元件。

同一組使用者原始分層，透過 production 完整場景 helper 與真 478 點、真 coordinator 重新製作：**140 格資源、124 次神經呼叫、119.371 秒、11 檔前景 bundle strict 重讀通過**。raw 解碼 59,369,216 B，前景完成 63,055,616 B <100,663,296 B；前置保守估算 65,719,984 B 涵蓋實際量。舊裁切來源在純幾何測試估算 110,003,600 B，會在第一個神經 frame 前拒絕；這個早拒測試沒有載模型。曾有 planner 遮罩通道假設錯誤，在 0 frame 時被擋，原失敗與修正均保留，未混成照片問題。

這是用原輸入重現程式錯誤及驗證通用修復，沒有調整個人面孔、光影、參數或訓練。私人照片、模型、生成 bank 與樣片只留 ignored 本機，未提交、上傳或塞進安裝包。未安裝新模型，也未重新下載 Light。

## 2. 現行操作順序

1. 第 1 階段先確認完整不透明場景，第 2 階段再拆同一張圖的透明人物與無人房間；三張原圖仍必須具備。
2. 確認完整素材時只顯示完整畫布，不先拖取景。先製作整個人物；內部固定畫布保留完整場景，人物／背景使用相同縮放與位置。
3. 製作完成自動開啟「調整輸出取景」，右側為動態預覽。拖動、縮放、套用或取消都不重新呼叫模型、不重寫來源 SHA。之後先停止輸出即可再調。
4. 人物與固定房間先合成，再用同一視窗取景，最後套 CCD 與輸出設定；預覽／輸出同樣處理。真正的小幅轉頭仍由人物控制窗操作，2D 取景不會重建新的光學視點。

`modelSpace: full-scene-v1` 明確區分新整幅模型與舊版已裁切模型。舊資料可讀且不會二次裁切；要使用自由取景時，從保留的三圖重做一次完整人物，已驗元件沿用。三圖原始 bytes／尺寸及新座標旗標隨備份保存，模型與取景不再綁成同一個重做作業。

### 2.1 取景只寫設定，不複製動作圖集

封裝前 review 發現 avatar:set 原保存路徑會為每次取景建立一份新 motion 目錄；雖不重跑模型，仍會累積磁碟，該候選未交付。現在以完整 validated 動作檔案的內容 key 共用已完成或正在寫入的 bank；重啟 strict 還原後也可重用，取景僅原子更新 manifest。命中時核對同一目錄、清單、bytes／SHA，漂移就拒絕，保留原 pointer，不另造副本。新 bank 在任何 PNG 寫入前驗父路徑及新目錄，防止先寫到重新解析點後才拒絕。

實際 Temp 檔案系統與 actual main focused **20/20 PASS**：8 次 cloned 取景與重啟仍只有一份 bank，PNG SHA／mtime／inode 不變；inflight 共用、真正動態變更才新 bank、改檔／缺檔／未知檔／junction 拒絕、ENOSPC 保留原 avatar／canonical／manifest pointer。沒有掃描或刪除使用者舊 bank。證據 `avatar-bank-reuse-proof/evidence.json`；source mock 的 23 項不冒充此實際保存檢查。

## 3. 生圖指令與失敗訊息

可複製的第 1／2 階段及修正提示只留下畫面要求與要交回的 PNG。JSON、Schema、雜湊、source／canonical 等程式內部說明已移除，連「不用提供 JSON」也不塞進給 AI 的文字。程式仍自行保存內部來源紀錄，舊格式匯入相容沒有放寬。

安裝成功會重新取得目前運算狀態；過期的安裝前回覆無法覆蓋已備妥狀態。製作失敗的短原因直接顯示，並保存有界 `last-motion-error.json`；診斷限制大小並遮蔽影像／478 點資料，取消及來源更新不錯報成失敗。輸出 renderer 讀場景時只允許當前人物 id、正確主 frame 與固定 output URL。

## 4. 驗證範圍

- TypeScript／production build PASS，完整 Node **555/555**，零 fail／skip／cancel，98.535 秒。worker 的 30 項 Python 與 motion preparation 18 項 scoped、診斷／actual main 21 項 focused 通過。上文的真完整製作另有獨立來源／worker SHA 證據，沒有以 mocks 取代。
- 幾何 8 項與 DOM 11 項：16:9 新舊正規化 bytes 相同；4:3 整幅保留、透明人物 padding 全 RGBA0、背景全不透明且邊緣延伸；輸出取景不取 padding，變更視窗不改模型 SHA。新座標旗標與三圖備份的 storage 測試 15/15。
- renderer bytes 完全相同的前一 build source UI **23/23 PASS**：分析與一次生成明示 mock；確認前不可裁切、一次生成後多次改 view 仍只有一次 model call、來源 SHA 不變、安裝後狀態更新及舊回覆 race、預覽與第二個 hidden output 的同 crop／CCD 像素一致。
- 原 bytes exact compiled output renderer **17/17 PASS**：以現成公開 bank 直接 mount，整幅／裁切像素不同，同時消費者及重新 mount 同 crop 精確一致；legacy 無新旗標不二次裁切；0 新神經生成／模型或 WASM 請求。主 UI 的分析／生成資料流由上一項 source mode 分開支持。本輪未新收 UI 截圖，不拿舊版取景截圖當新對話框驗收。

renderer SHA `1d5f41718739db854a0e449f687297f63d5424ac345e6330d610d671431630f2`，main SHA `2c9879ef67ac1900b4d661a96aadc39c89a415d70d68e64def561484e4b9fd23`，worker SHA `6927bb0d2c3f7b51ce586696e97c37beeb24fc5472e690d031abc85de498763a`。

本機證據：`native-motion-proof/current2198-failure-20261206T014255Z-5656f76e/SUMMARY.json`、`three-asset-ui-proof/fullscene-handoff-20261206T020240Z.json`、`full-scene-view-final-checks/final-checks.json`。原 2198 失敗、planner 0-frame 失敗、修復與早拒結果各自保留。

## 5. 設計與交付邊界

沿用實讀三技能：awesome-design-md 的深色中性層級；awesome-design-systems 的明確動詞、鍵盤／取消與單一可信狀態；open-design 的繁中排版、非同步狀態覆蓋與原資料保留。完整素材確認和製作後動態取景採同一對話框的明確兩種狀態，不新增框架、字體、模型或帳號費用。

三平台完整主包逐一驗包、每包 <200 MB，再核 exact SHA 退休舊 2198 及 Windows 中間檔。Light 原 381,790,103 B ZIP 與已安裝模型沿用。未操作使用者正在執行的 App、前景、攝影機、麥克風或會議軟體，沒有付費 CI／代付 API。Mac 仍未簽章／公證，真機啟動、生成、Gatekeeper／OBS 與會議軟體為 NOT_RUN；私人素材的通用自然度與其他硬體組合不因技術 PASS 被宣稱通過。

最終檔名、SHA、容量與清理收據見[機器摘要](evidence/dev6-full-scene-view-summary.json)。

## 6. 最終完整包與清理

| 平台／元件 | bytes | SHA256 |
| --- | ---: | --- |
| win32-x64 / desktop-setup | 198414649 | `3de442488822b3410c860350353d5cccc23fec0c4a6c87210297d96ce6bb88e8` |
| darwin-arm64 / desktop-candidate | 160537544 | `0468d76a6a13ecdab58c3d3d01749f534bfb7ac330540412d9a6973077ea6727` |
| darwin-x64 / desktop-candidate | 164993177 | `63a7143ff365cfa98bd8519830e6ee2dab4ce7c5db998cdcc65aafa6ae5866cf` |
| win32-x64 / optional-light-components | 381790103 | `2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338` |

Windows 全新主程式＋Light 為 **580204752 B**，已安裝者不重抓 Light。三份主包均 <200 MB，Windows 完整 Setup 獨立唯讀驗包 336 entries；Mac 兩包 CRC／逐檔 SHA／Mach-O／14 相對 symlinks 通過，未執行 Mac。

release 更新三個入口後最終 **905979966 B／13 檔**，最保守逐平台上界 **1155358192 B <1.2 GB**。Light 原 381,790,103 B／SHA 不變，沒有新增模型或重複 Setup cache。

依兩次直接授權，精確刪除舊 2198 三個 binary 523,766,390 B、停用 19b 的兩個中間 binary 396,694,931 B、本輪 Windows 中間 ZIP 198,302,474 B，合計 1,118,763,795 B。這是刪除檔案量，不是相對工作開始時的磁碟淨釋出量。metadata 刪除 0；所有收據／checksum 保內容同卷保留。先前被拒的超範圍腳本未執行；取得直接 binary 授權後才按 exact path／SHA／process guard 清理。照片、模型、既有 bank 和正在執行的使用者 App 未被工具更動。

最終包與綁定：`offline-package-preparation/20261206T021744Z-64237-view-bank-reuse/evidence.json`；Root 三入口後的 `final-metadata-inventory.json` 保存最終清單。源碼與驗證留在原 Draft PR，不合併、不發佈 GitHub Releases，不啟動雲端 CI。
