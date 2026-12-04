# AI 素材工作包

## 1. 使用流程

先在程式選擇照片。即使自動備料失敗，只要照片已轉成有效 canonical PNG，仍可複製提示詞或匯出工作包。工作包包含 `source.png`、完整提示詞、鎖定來源資料、`result.template.json`、回覆 Schema，以及唯讀的 `regions.json`／`mask-manifest.json`。定位與遮罩已備妥時，另附原尺寸 `eye-edit-mask.png` 與 `motion-mask.png`。

將提示詞與 `source.png` 交給自己選擇的 AI 工具。程式不呼叫雲端 AI，也不會自動上傳照片。請工具建立實際圖片與 `result.json`，最好放入同一個平面 ZIP。回到程式後拖入 ZIP，或一次拖入整組 PNG 與 JSON；使用者無須編輯 JSON、重新命名圖片或手動縮放、裁切、對齊。

可回傳下列任一組合：

- `closed_eyes`：完整閉眼圖，程式沿用目前照片並嘗試以臉部錨點自動對齊。
- `portrait`：完整主要照片，可另附 `closed_eyes`。照片修復流程允許修正姿態、構圖及頭肩比例，並保留同一人物與原照片的真實背景。
- `person`＋`background`：具有可見人物及真正透明背景的 PNG，配合完整不透明背景，可另附 `closed_eyes`。這兩張須使用相同的實際畫布尺寸並相互對齊。

slot ID 固定，實際 PNG 檔名由工具建立並由 JSON 精確引用。閉眼圖應保留完整畫布及對應主要人像的臉部位置、比例與姿態，僅將雙眼自然閉合；請勿只交眼睛裁片。

提示詞要求工具盡量沿用原畫布或相同長寬比。部分圖像工具只輸出固定的原生解析度，程式接受上限內的實際 PNG，並自動整理主要人像的長寬比、重新偵測人臉，以及嘗試閉眼素材對齊；使用者不必先把圖片改成原始像素尺寸。匯入階段不修改原生 PNG 位元組，也不把格式通過寫成幾何已對齊。

## 2. 回覆契約與原始來源

`schemas/prepared-bundle.schema.json` 是生成後圖片的檔案關聯回執，與 `schemas/asset-plan.schema.json` 的準備規劃契約分開。已填好真實值的 JSON 由程式匯出，AI 逐值複製固定欄位，並替使用者整理檔案；使用者無須編輯 JSON。

| 欄位 | 固定規則 |
| --- | --- |
| `schema_version` | `1.0.0` |
| `source.source_id` | 原始工作包來源 ID，逐字保留 |
| `source.source_sha256` | 原始 `source.png` 完整位元組的 SHA-256，逐字保留，不由 AI 重算 |
| `source.canonical.width/height` | 原始 `source.png` 的實際尺寸，與生成 PNG 的尺寸分開 |
| `assets` | 只列出實際交付的 PNG；每個 slot 至多一次，`file` 精確引用檔名 |

即使生成圖片採用原生放大、修正姿態或構圖，也不能用生成尺寸覆寫 `source.canonical`。程式會重新核對原始 PNG 的 hash、header、實際解碼尺寸與鎖定 metadata；回覆中的來源 ID、hash、canonical 尺寸任一不符就拒收，避免換照片後沿用舊素材。

生成檔案須存在、符合真正的 PNG 格式並能實際解碼。其 header 與解碼尺寸必須相符，但不要求等於原始來源尺寸。`person` 與 `background` 額外要求兩者的實際解碼尺寸相同；`person` 須有可見人物與透明像素，`background` 須填滿畫布。

## 3. 匯入、對齊與預覽的邊界

ZIP 先檢查完整中央目錄、檔名、本機 header 與資料範圍，再開始解壓。上限為壓縮檔 32 MB、單檔 32 MB、展開總計 96 MB、20 個檔案；JSON 上限 256 KB。圖片每張上限 16×1024×1024 像素，單邊最多 16,384 像素。程式在 native 解碼前檢查 PNG signature、IHDR 結構／CRC 與像素上限，再核對實際解碼尺寸。展開時另檢查實際長度與 CRC，不信任壓縮檔自報長度；路徑、大小寫衝突、符號連結、加密、多磁碟及 ZIP64 都不接受。

格式匯入與對齊各自有明確狀態。閉眼素材剛通過檔案檢查時會說明「程式將自動對齊，尚待對齊與預覽」。圖片原生放大或尺寸相同都無法單獨證明眼皮正確、雙眼自然閉合或像素精確對齊。程式完成後續分析與錨點處理後，仍需在預覽中確認人物相似度、眼口、邊緣、背景及眨眼效果。

若閉眼素材無法可靠對齊，或檢查出雙眼未自然閉合，程式保留可用主要人像並停用該素材。再按「複製提示詞」時，程式把目前來源與固定的修正原因一併交給原素材工具重做，使用者無須手動修圖、處理座標或修改 JSON。照片修復目標仍需先交付可用 `portrait` 或完整圖層，只有閉眼圖不能修復原照片。

匯入成功不代表真人照片動畫品質、虛擬鏡頭或 Webex 已通過驗收。純函式測試使用受控 PNG fixture 與注入解碼器，支持來源、Schema、slot／檔案關聯、有界實際尺寸、透明度及 ZIP 完整性。Electron wrapper 使用 `nativeImage` 實際解碼，真實生成圖的自動對齊與動畫品質另以 App 流程與樣片驗證。

## 4. 程式修正上下文

可信 main-frame 的 `assets:report-issue` 僅接受 `generated-alignment` 或 `closed-eyes-not-closed` 兩個固定代碼，不接受 renderer 提供自由文字、路徑或命令。它將固定程式原因寫入目前來源／目標專屬的修正上下文；後續複製提示詞沿用原有 instructions／correction 流程。來源或工作目標變更後，上次原因自動失效。
## 5. 唯讀區域與遮罩工作包

程式只在已準備的人物與目前 canonical SHA-256 相符時提供區域及遮罩。照片修復前幾何未知時，`regions.json` 明確記錄 `geometry_status: unknown` 與空清單，`mask-manifest.json` 也保留空清單，沒有猜測座標或假遮罩。

`regions.json` 保存固定來源、唯讀標記與程式提供的區域。座標以 canonical 原圖左上為原點，x 向右、y 向下，單位為像素；`box` 為 `[x,y,width,height]`，`polygon` 為頂點清單。ID 僅允許 `eye_image_left`、`eye_image_right`、`mouth`、`background_gap`，左右指畫面左右。檢查唯一 ID、有限數值、來源畫布及 box 範圍，每個 polygon 上限 256 個頂點；這些檢查不代表像素幾何或偵測結果已人工驗收。

| 檔案 | 語意 |
| --- | --- |
| `eye-edit-mask.png` | 同 canonical 尺寸的不透明黑白 PNG：白色眼區可修改，黑色保留原圖，灰階過渡作柔邊引導 |
| `motion-mask.png` | 同 canonical 尺寸的動態權重：alpha 0 保留原圖，alpha 255 允許局部動態，中間值為羽化；RGB 不是編輯區 |

每張遮罩都先檢查 PNG header／CRC、尺寸上限及實際 native 解碼尺寸，且必須匹配鎖定 canonical。`mask-manifest.json` 由程式計算遮罩實際位元組 SHA-256、已核對的寬高、來源 hash、通道及語意，同時附 `regions.json` 的 SHA-256；不接受 AI 自報 mask 已準確或回填座標。

工作包目前為 8 個固定檔案，加最多 2 張遮罩，共最多 10 個；全部都納入 20 檔、單檔 32 MB、總展開 96 MB、壓縮 32 MB 及 JSON 256 KB 的檢查。Native wrapper 在複製前驗證上限，為匯出對話框保存獨立的 PNG／遮罩位元組、box 及 polygon 快照。

AI 將區域與遮罩作唯讀引導，生成圖可以使用工具原生解析度；原始來源欄位仍逐字保留。回傳套件只需新的 `result.json` 與它列出的生成 PNG，不要把工作包的 guide JSON 或遮罩當成已生成資產回傳。使用者無須調座標、改 JSON、處理遮罩或手動縮放。

複製提示詞會等待 Electron 剪貼簿寫入實際完成後才顯示成功；寫入失敗會由原生 IPC 回報，避免尚未複製完成就讓使用者前往素材工具。
