# 固定依賴、來源與散布紀錄

## 0. 專案原創授權與第三方邊界

專案原創程式碼依作者已確認的決策採根目錄 [MIT License](../LICENSE)；本次採用的文本與 PR #4 的已批准 MIT 完全相同。第三方程式、模型、原生函式庫及素材保留各自條款，根目錄 MIT 不會重新授權這些內容。套件的 `SOURCE-CODE.zip` 亦須含原創 MIT 文本；repo 中新增 LICENSE 不會自動改變先前已封裝的附件。

原始碼可公開閱讀、原創程式採 MIT、模型使用條件與二進位散布是分開的核對項目；實際封裝內容與驗證範圍以新封裝收據為準。

## 1. 應用程式與建置工具

| 元件 | 固定版本／revision | 授權與來源 |
| --- | --- | --- |
| Electron | 45.6.1 | MIT；Chromium 與其他元件有各自條款。[官方 release](https://github.com/electron/electron/releases/tag/v45.6.1)，保留散布檔的 LICENSE 與 LICENSES.chromium.html |
| TypeScript | 7.0.2 | Apache-2.0；僅建置工具 |
| esbuild | 0.28.2 | MIT；僅建置工具 |
| Node 型別 | @types/node 26.6.11 | MIT；僅建置工具 |
| Ajv | 8.20.0 | MIT；JSON Schema draft 2020-12 驗證 |
| MediaPipe Tasks Vision Web | 0.10.21 | Apache-2.0；[Google 官方程式碼](https://github.com/google-ai-edge/mediapipe)，本機 IMAGE mode，不開啟實體攝影機 |
| Mesh Avatar runtime | mesh-avatar 0.9.0；上游查核 revision `fb823c05c9963d241fec42e772959be562c927eb` | MIT；[上游 runtime](https://github.com/shinshin86/mesh-avatar-studio/tree/fb823c05c9963d241fec42e772959be562c927eb/packages/runtime)，示範 artwork 不隨同授權 |

精確 npm 相依樹與 integrity 由 `package-lock.json` 固定。套件保留已安裝 npm 元件的 LICENSE／NOTICE；不得把全部相依元件概括標成 MIT。

## 2. 模型與播放端

模型由 `tools/prepare-models.mjs` 自 Google 官方儲存區下載，先檢查長度與 SHA-256。開發環境保存在忽略的 `local-data/models/`；打包時放入 `resources/models/`。照片及私人 avatar 不列入 repo 或套件。

| 模型 | 固定來源 | SHA-256／大小 |
| --- | --- | --- |
| Face Landmarker | `face_landmarker/face_landmarker/float16/1/face_landmarker.task` | `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`；3,758,596 bytes |
| Selfie Multiclass | `image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite` | `c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0`；16,371,837 bytes |

來源根目錄為 `https://storage.googleapis.com/mediapipe-models/`。官方模型及使用限制以 [Face Landmarker 模型文件](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/index) 與 [Image Segmenter 模型文件](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter/index) 為準；已核對 Google 官方 [Face Mesh V2 模型卡](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf)、[BlazeFace 模型卡](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Short%20Range).pdf)、[Blendshape V2 模型卡](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Blendshape%20V2.pdf) 與 [Multiclass Segmentation 模型卡](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Multiclass%20Segmentation.pdf) 所列 Apache-2.0；套件保存授權全文與四份原始模型卡。程式碼授權與模型條件分別記錄。模型分析只產生定位／遮罩，不能單獨證明真人動畫品質。

## 3. 舊 OBS 原型的 Python helper 與原生 wheel

| 元件 | 固定版本／來源 | 條款與用途 |
| --- | --- | --- |
| CPython | 3.11.18，python-build-standalone 20261201 `install_only_stripped` | PSF 與打包之第三方條款；[Astral 官方散布](https://github.com/astral-sh/python-build-standalone/releases/tag/20261201)，保留 runtime 內的授權目錄 |
| pyvirtualcam | 0.15.0，revision `dbac4732168c21f1337e30182957130f678aa058` | GPL-2.0；[上游](https://github.com/letmaik/pyvirtualcam/tree/dbac4732168c21f1337e30182957130f678aa058)，Python helper 載入原生虛擬攝影機 adapter |
| NumPy | 2.2.6，CPython 3.11 wheel | NumPy BSD-3-Clause 與 wheel 內附第三方條款，保留 `.dist-info` 及 bundled library 授權 |
| libyuv | `19bbedfd3e37329900d34e104021f04d7205ad78` | 上游 BSD-style 條款；pyvirtualcam 固定子模組，[官方來源](https://chromium.googlesource.com/libyuv/libyuv/+/19bbedfd3e37329900d34e104021f04d7205ad78) |
| OBS Virtual Camera | App 首設引導固定 OBS Studio 33.0.3；使用者按鈕開啟官方安裝程式 | GPL；[官方固定 release](https://github.com/obsproject/obs-studio/releases/tag/33.0.3)，安裝與 OS 授權由本人完成；不隨 app 靜默安裝 |

`tools/package-artifacts.json` 固定 Windows x64、Mac arm64、Mac x64 的 CPython、Electron 與每個 wheel 的官方 URL、大小及 SHA-256。Mac NumPy 使用 macOS 10.9 x64／11.0 arm64 wheel，避免不必要地提高到 14.0。實際應用程式最低 OS 仍須符合 Electron 散布檔的要求並由真機驗證。

候選套件內的 `SOURCE-CODE.zip` 包含本次 app/helper 對應原始碼；`resources/licenses/sources/` 同時放入 pyvirtualcam 固定 commit 與 libyuv 固定子模組的完整來源封存檔。重建 pyvirtualcam 時，先解開 pyvirtualcam 來源，再將 libyuv 來源放入其 `external/libyuv/`，依上游的建置設定編譯。上游 wheel 維持原樣，沒有修改原生程式碼。

專案原創程式碼採根目錄 MIT；此紀錄及附帶原始碼不會改變各相依元件的原有條款，也不代表正式發佈授權審核已完成。

## 4. 套件邊界與已知限制

- 建置時需要開發者 Python；產出的使用者套件內含 Python，不依賴接收者安裝 Python／pip。
- 下載先核對固定 SHA-256 與長度；打包不執行其他平台的二進位檔。
- Mac 候選套件由 Windows 組裝 ZIP，保留 framework 與 Python 的符號連結及執行權限；外層 app 未由本專案簽章／公證。
- 每個套件收據分開記錄結構檢查、OS 實測與會議軟體實測。跨平台檔案存在、CRC 通過與 CPU 架構匹配，皆不能代替實機啟動與鏡頭接收證據。
- 本輪不新增付費遠端建置、不上傳私人照片、不自動安裝 OBS／修改系統權限，也不建立自訂攝影機驅動。
## 5. 舊 OBS 原型首次設定下載核對

`apps/desktop/obs-setup.ts` 只接受目前平台的固定來源，不接受 renderer 提供 URL 或檔名。下載與開啟安裝程式是兩個明確操作，下載尚未通過驗證時不啟用開啟按鈕。

| 平台安裝檔 | 固定大小 | SHA-256 |
| --- | --- | --- |
| OBS-Studio-33.0.3-Windows-x64-Installer.exe | 193,809,816 bytes | `700be33c01468c2a1e43820bbcc49ba914f570f0f82250022bb680fba43b2a67` |
| OBS-Studio-33.0.3-macOS-Apple.dmg | 209,590,030 bytes | `92212873b6f84c54285203cac3f846590ac00dfad76b312cf266100ff5edf0c8` |
| OBS-Studio-33.0.3-macOS-Intel.dmg | 221,815,078 bytes | `45269723d1265563524cb3d635fe090a0b0e1104e3a2eb02ee5355bd16742903` |

所有檔案來自 `https://github.com/obsproject/obs-studio/releases/download/33.0.3/`，與官方 release 的 checksum／GitHub asset digest 一致。Windows 額外要求 Authenticode Valid、發行者 `OBS Project, LLC` 與此固定版本證書指紋 `178EB178111547B52B3821A278653EEDC3E5B1F7`。Mac 程式路徑使用 codesign、OBS Team ID `2MMRE5MTB8` 與 Gatekeeper 評估；Mac 原生驗證仍待真機實測。

官方 OBS 完整原始碼：[OBS-Studio-33.0.3-Sources.tar.gz](https://github.com/obsproject/obs-studio/releases/download/33.0.3/OBS-Studio-33.0.3-Sources.tar.gz)，SHA-256 `784879e4ce0c5cc69a34bb6ae0ed7f0a7c5fad59950ba04c3b43614f1df41a0c`。首次設定的下載器不啟用安裝程式的 silent 參數、不操作系統授權，也不將檔案登記存在當成鏡頭已實際送幀。

## 6. 原生鏡頭版本

`0.1.0-dev.2` 預設不散布或載入 OBS／pyvirtualcam／Python。Windows software media source 以 Microsoft Windows-Camera 固定 revision `626f8b19c5f367602f2e89c6b314573d3776c9df` 的 MIT sample 修改，保留授權全文；C++/WinRT 與 WIL 的固定版本、完整性與建置收據見 `tools/build-native-windows.ps1`。broker／source 使用靜態 CRT，避免使用者自行安裝開發工具。

Mac Camera Extension／producer／host bridge 為依 Apple 官方介面撰寫的自有來源，不嵌入 OBS 的識別碼或二進位。正式 Mac 散布仍需有效的同團隊簽章、profile、公證與實機驗收，不能由 Windows ZIP 的結構檢查代替。

前述第 3–5 節記錄舊 OBS 原型及保留的候選 ZIP；dev.6 Mac 候選另見下方固定依賴與 GPL 核對。新原生套件的授權與輸入以個別封裝收據為準；原創 MIT 不取代第三方條款。

## 2026-12-05 本機人像備料

第一版候選的預設真人動態改由固定 LivePortrait core 一次性生成。官方來源固定 `9b294b3d0536135442ea73cb01e6cb3ca7029dd3`，五個人像權重固定 KlingTeam revision `82a4fa6735ca58432b6ce39301b4b9ee066dea47`、總計 522,320,239 bytes。只使用 MIT core／該五個官方人像權重；不提供或初始化 InsightFace、203 landmark、XPose、Gradio 或付費服務。定位沿用 MediaPipe 478 點，眼部比例適配的自然度以實際照片及片段判斷。

Windows 隔離 CPU runtime 的每個官方 Python／wheel／CRT 來源、大小與 SHA 固定於 `tools/motion-runtime-artifacts.json`。包含 CPython 3.11.18、CPU PyTorch 2.14.1+cpu、NumPy 1.26.4、OpenCV 4.10 與必要相依；各套件及內含第三方授權分別保留，不概括標為 MIT。Microsoft CRT 從已授權 VS BuildTools 的可重散布目錄取得，保留官方授權、檔案 hash 及簽章來源。沒有把 System32 任意 DLL 或原有 pyvirtualcam runtime 混入。

`tools/prepare-motion-runtime.py` 以全新目錄建置，實際 CPU 神經影格成功且 CUDA build 為 null 才產生 RUNTIME.json；封裝再核對全部實際檔案及五個 worker 來源 SHA。使用者照片、產生影格與私人快取不進 repo；一般播放不需這個 Python runtime。Mac runtime 不能以 Windows 的 CPU 測試宣稱通過。

## 2026-12-05 dev.6 NVIDIA 加速設定

GPU 與原本 CPU 環境分開安裝及驗證，CPU manifest/installer 保持原始位元組。GPU 固定清單在 `tools/runtime-bootstrap/runtime-manifest-win32-x64-cuda.json`：CPython 3.11、PyTorch 2.0.1+cu118，沿用同版 NumPy/OpenCV 與共同依賴，五個人像模型仍為相同來源與 SHA。Torch wheel 從 PyTorch 官方 cu118 索引釘選，大小 2,619,152,705 bytes，SHA256 `b663a4ee744d574095dbd612644de345944247c0605692309fd9f6c7ccdea022`。授權依 wheel 內的 LICENSE 與第三方 notices 分別保留。

GPU 全新下載 3,284,885,731 bytes，展開 5,838,967,820 bytes，安裝時預留 9,128,047,855 bytes。主程式只內附 CUDA manifest 與小型入口，不內附 PyTorch、CUDA runtime 或模型。CPython、模型與既有已核對的相同檔案可沿用；未通過完整大小與 SHA 校驗的內容不啟用。

硬體偵測使用受保護的 Windows 固定位置 NVIDIA 查詢工具，沒有下載、安裝驅動或 CUDA Toolkit。相容裝置仍須在獨立 GPU 環境通過真實 CUDA 張量、矩陣乘法及 5D GridSample；選 GPU 失敗時不偷偷改 CPU。完整 196 張影格與畫面品質另行驗證，安裝收據的小型 CUDA 成功本身不代表動態品質驗收。

## dev.6 Mac 候選的固定依賴

Mac 新路線使用官方 OBS33.0.3 Camera Extension，保留其官方身份及簽章，不抽取改名成 Belka extension。首次由使用者明確下載／安裝，官方 DMG 大小及 SHA 由主程序固定。原型第3節的 NumPy2.2.6 不適用此新共用 runtime。

兩個架構各自固定 CPython3.11.18 與19個 wheels，其中包含 NumPy1.26.4、pyvirtualcam0.15.0；Apple Silicon 的 CPU Torch2.7.1、Intel 的 CPU Torch2.2.2。完整官方 URL、大小、SHA、原生平台及來源證據見 `tools/runtime-bootstrap/runtime-manifest-darwin-{arm64,x64}.json` 與 `mac-assets/MAC-ARTIFACT-PINS.json`，保留各 wheel 的 LICENSE／dist-info 與模型條件，不概括成單一授權。

實際安裝會保留相對路徑收據，先匯入固定函式庫及檢查 CPU 張量；這個快速 ready 不表示196格＋v3推論、鏡頭裝置或會議軟體已成功。兩個真 CPython tar 已唯讀驗完整性及解析；沒有在 Windows 執行 Mac binary，也未為此重新下載完整 runtime。


## 通用說話動作 v3

`speech-motion-v3.json` 為 6,543 bytes 的嘴部相對運動資料，來源為 OJjnr 自作並以 CC0-1.0 提供的 [Wikimedia.webm](https://commons.wikimedia.org/wiki/File:Wikimedia.webm)。只取前 0–1.5015 秒的 37 個姿勢，透過上述固定 LivePortrait motion 模型擷取官方 lip-only 索引 6、12、14、17、19、20；只保留 18 維相對表情差、六位小數、gain 0.65。來源、原影片 SHA、模型 revision／manifest／motion graph SHA 及取樣參數均保存在 JSON。

App 不攜帶該影片、音訊或人物影像，也不使用使用者提供的影片作出貨動作。套用時保留目前照片的身份、姿態與非嘴部區域；這是本機模型推論，沒有訓練、錄音或語音同步。正式模型及相依套件授權仍依上方各項分別處理。

## 2026-12-09 輕量元件與 DirectML 二進位條款

Windows Light 元件包使用 CPython 3.11.18、NumPy 1.26.4、OpenCV Python Headless 4.10.0.84、Pillow 13.0.0 與 ONNX Runtime DirectML 1.24.4。原包中的 `onnxruntime/capi/DirectML.dll` 產品版本為 **1.15.4+241025-1615.1.dml-1.15.fac7597**；這個 DLL 適用 [Microsoft DirectML 1.15.4 二進位授權](https://www.nuget.org/packages/Microsoft.AI.DirectML/1.15.4/License)。ONNX Runtime 的 MIT，以及 DirectML GitHub 原始碼／範例的 MIT，都不取代這份二進位條款。

- 未刪節條款保存於 [Microsoft-DirectML-1.15.4.txt](../tools/licenses/Microsoft-DirectML-1.15.4.txt)，來源、精確 DLL 身分及取得／正規化方式見 [provenance](../tools/licenses/Microsoft-DirectML-1.15.4.provenance.json)。
- 條款第 1 節允許在 Windows／Xbox 上使用，並在開發的機器學習應用程式及服務中散布；第 3 節保留其用途、不得獨立提供、不得移除 Microsoft／供應者 notices 等限制。條款全文亦包含資料、出口及其他規定；此處摘要不增減任何權利。
- Belka 將它作為 Windows 人物動畫元件的一部分；不把 DirectML 當成獨立通用軟體提供。Light 重新封裝須將上述條款與 provenance 放入 ZIP 的 `licenses/`，保留 ONNX Runtime `LICENSE`、`ThirdPartyNotices.txt`，以及各 Python 套件的 dist-info／第三方 notices。
- 新增 repo 文件與條款不會自動修好舊 ZIP。新元件包必須有新檔名、完整 catalog 與 SHA-256；主程式須使用相符 catalog。封裝收據通過前，不宣稱二進位散布條件已全部核對完成。

輕量模型由固定 LivePortrait MIT core 與上述五個官方 human weights 轉為 ONNX。`models/model-manifest.json` 記錄原權重、來源 revision 與每份圖的 hash；FP16 只作有損儲存、計算回 FP32。保留 LivePortrait MIT 與官方模型卡，且不加入非商業研究限定的 InsightFace 偵測模型。這些條件不能概括套用到上游 repo 內的所有 artwork 或其他模型。

## 2026-12-09 Mac GPL 對應來源與示範素材

Mac 首次元件會下載固定 pyvirtualcam 0.15.0 wheel；其上游固定 revision 的 [GPLv2](https://github.com/letmaik/pyvirtualcam/blob/dbac4732168c21f1337e30182957130f678aa058/LICENSE) 與 native 子元件條款均須保留。`helpers/virtualcam/virtualcam_helper.py` 在獨立 BVC1 process 中載入 pyvirtualcam；原創程式 MIT 與這個部署邊界不會取消 GPL 相依元件本身的義務，也不能單靠 process 分離就宣稱已完成所有組合關係的法律判定。

散布 GPL 可執行物時，須按其第 2、3 節提供完整相符的可機器讀取來源與編譯／安裝腳本，或符合條款的其他來源提供方式。候選包已保存 pyvirtualcam 固定 commit 與 libyuv 固定子模組的來源封存；重建時將 libyuv 放入 `external/libyuv/`，保留 pyvirtualcam 的 setup／native 來源、上游與子元件 LICENSE，以及建置依賴與版本的可追溯紀錄。封存存在及 SHA 相符可證明內容身分；尚未執行的獨立重建須另外標示，不以這兩項代替重建證據。OBS 由使用者明確取得官方安裝程式，其本身及虛擬鏡頭條件另依官方 GPL 與附帶第三方條款處理。

上游 source archives 原本帶有示範 GIF 與測試 JPEG；上游程式授權不能直接證明每份示範 artwork 的獨立權利。為避免將未核清的示範素材一起再散布，重新封裝採以下界線：

1. 僅略去 pyvirtualcam 的 `examples/nyancat.gif`、`examples/screencasts/{latency,simple,video}.gif`，以及 libyuv 的 `unit_test/testdata/test{0..4}.jpg`。前四檔只供文件或範例播放；後五檔供圖像測試，核心 native 函式庫編譯不依賴這些媒體。
2. 所有其餘程式、標頭、編譯／安裝腳本、LICENSE、AUTHORS 與子模組資訊保留原始位元組；附上被略去項目的相對路徑、理由、原始上游 tar 身分與新封存 hash。保留測試程式不表示在缺少測試媒體時已執行或通過該組測試。
3. 篩選後的封存須明確命名及標註「略去示範／測試媒體的對應來源」，不能沿用原始 tar 的 hash，或稱其為未修改的完整上游壓縮檔。必要的 native 建置來源不能為縮小容量或移除媒體而刪去。
4. 這個處理只改善附件範圍；原創 MIT、GPL 對應來源、模型及 Microsoft 二進位條款仍各自核對。真正的新附件清單與結果由封裝收據及公開前稽核報告記錄。
