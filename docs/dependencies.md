# 固定依賴、來源與散布紀錄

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

本 repo 的原創專案程式碼由作者選定 MIT License，授權全文見根目錄 `LICENSE`。這項授權不會改變第三方程式碼、模型權重、素材與隨附二進位檔各自的授權義務；正式散布前仍需逐項核對並保留必要的來源與授權文件。

## 4. 套件邊界與已知限制

- 建置時需要開發者 Python；產出的使用者套件內含 Python，不依賴接收者安裝 Python／pip。
- 下載先核對固定 SHA-256 與長度；打包不執行其他平台的二進位檔。
- Mac 候選套件由 Windows 組裝 ZIP，保留 framework 與 Python 的符號連結及執行權限；外層 app 未由本專案簽章／公證。
- 每個套件收據分開記錄結構檢查、OS 實測與 Webex 實測。跨平台檔案存在、CRC 通過與 CPU 架構匹配，皆不能代替實機啟動與鏡頭接收證據。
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

前述第 3–5 節只記錄舊 OBS 原型及其保留的候選 ZIP。新原生套件的授權與輸入以個別封裝收據為準；本專案原創程式碼採 MIT License，第三方授權仍須各自遵守。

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

實際安裝會保留相對路徑收據，先匯入固定函式庫及檢查 CPU 張量；這個快速 ready 不表示196格＋v3推論、鏡頭裝置或 Webex 已成功。兩個真 CPython tar 已唯讀驗完整性及解析；沒有在 Windows 執行 Mac binary，也未為此重新下載完整 runtime。


## 通用說話動作 v3

`speech-motion-v3.json` 為 6,543 bytes 的嘴部相對運動資料，來源為 OJjnr 自作並以 CC0-1.0 提供的 [Wikimedia.webm](https://commons.wikimedia.org/wiki/File:Wikimedia.webm)。只取前 0–1.5015 秒的 37 個姿勢，透過上述固定 LivePortrait motion 模型擷取官方 lip-only 索引 6、12、14、17、19、20；只保留 18 維相對表情差、六位小數、gain 0.65。來源、原影片 SHA、模型 revision／manifest／motion graph SHA 及取樣參數均保存在 JSON。

App 不攜帶該影片、音訊或人物影像，也不使用使用者提供的影片作出貨動作。套用時保留目前照片的身份、姿態與非嘴部區域；這是本機模型推論，沒有訓練、錄音或語音同步。正式模型及相依套件授權仍依上方各項分別處理。
