# Windows 原生虛擬鏡頭

## 1. 本次交付範圍

Windows 11 build 22000 以上的 x64 軟體鏡頭原型，使用 Media Foundation `MFCreateVirtualCamera`。日常使用只需 Belka；不以 OBS／Streamlabs 作為必要條件，也不會開啟實體攝影機。鏡頭可見名稱以 **Belka Avatar Cam** 開頭；Windows 會依系統語言加上後綴，本機實際名稱為 **Belka Avatar Cam (Windows 虛擬攝影機)**。原生 probe 的內部英文 cameraName 識別仍維持嚴格比對，不用它要求使用者比對作業系統選單。

已完成編譯、BVC1 協定測試與直接載入來源 DLL 的狀態機／像素測試。本機經使用者完成受保護元件安裝後，已通過實際 Windows OS 相機擷取：Edge 158.0.4370.45 以精確 Belka device ID、audio=false 接收 640×360 畫面，約 8 秒有 167 次畫面 callback、103 個不同畫面 hash，來源 ACK 170；broker 目標 13 FPS、實測 12.979 FPS。證據：artifacts/local/native-os-consumer/2026-12-04T14-35-42-403Z/evidence.json。**Webex 接收仍待獨立驗證。** Windows 10 的原生 DirectShow 後端仍待實作，不能把本原型宣稱為完整 Windows 10 支援。Mac 的相機元件也不由本文件的 Windows 測試涵蓋。

## 2. 元件與傳輸

- `BelkaAvatarCamBroker.exe`：讀取 stdin 的 BVC1 完整、不透明 BGRA8 影格，驗證 UUID、尺寸、stride、長度、alpha、序號及時間戳。最多保留 8 個等待影格及 1 個上一影格；依接收端到達時間處理 0／100／200 ms 緩衝，使用最新合格影格。
- `BelkaAvatarCamSource.dll`：基於 Microsoft MIT 範例的 SimpleMediaSource／SimpleMediaStream 狀態機。實體／Augmented camera 路徑已移除。來源只從 Belka 管線取得像素；離線或身分不符時輸出不透明黑色佔位畫面，不持續曝露上一張照片。
- 正式來源 CLSID：`{9AD226F6-93D7-4A58-BA43-7F92A591A371}`。
- 內部命名管線：`\\.\pipe\BelkaAvatarCam.Native.v1`，拒絕遠端連線、使用 first-instance 防止第二個 broker 擁有者。DACL 僅目前使用者、LocalService、SYSTEM；不使用 Everyone 或 Global 共享記憶體。
- Broker 在啟用前將目前使用者 SID 與登入工作階段寫入 IMFVirtualCamera attributes。來源驗證管線 owner／DACL、server PID token SID／session，並驗證固定 Program Files broker 與來源 DLL 的路徑、owner 及寫入權限。本機實際 OS 相機擷取已通過；其他系統權限／政策仍須各自測試。遇到拒絕時保持黑色佔位。
- Broker 只在自身暫時性 process／primary-token 物件的既有 DACL 中，加入 LocalService 的 PROCESS_QUERY_LIMITED_INFORMATION（4096）與 TOKEN_QUERY（8），供來源核對身分；保留既有 ACE，並檢查有效權限。不授予寫入、複製 token、模擬身分或除錯權限，也不修改全域安全政策。
- 管線 I/O 有逾時；取消完成最多再等 500 ms。若取消無法確認，保留該一次 I/O 的 heap buffer／event 並停止該來源後續 I/O，避免釋放仍被核心使用的記憶體或無限等待。

相機協商提供 320×180、640×360、1280×720，各有 NV12 與 RGB32，標示 30 FPS。Broker 的新照片影格可依每次輸出獨立選定的 7–24 FPS 更新；來源重複最新畫面以符合接收端協商的 30 FPS。這兩個速率分別回報，不能把重複畫面當成新增動畫影格。尺寸不同時只在這三種已知 16:9 全影格之間縮放，不拉伸未知 dirty rectangle。

RGB32 明確指定正值 MF_MT_DEFAULT_STRIDE（top-down），寫入時使用實際 Lock2DSize pitch；負 pitch 目前拒絕。NV12 使用 top-down BT.601 limited range、2×2 UV 平均；媒體類型明確設定 MF_MT_YUV_MATRIX=MFVideoTransferMatrix_BT601、MF_MT_VIDEO_NOMINAL_RANGE=MFNominalRange_16_235，與實際像素運算一致。本機 Edge 接收畫面已目視確認方向正確、照片可見；其他接收端的格式與 Webex 相容性仍待驗證。

## 3. CLI 與證據語意

唯讀檢查：

```text
BelkaAvatarCamBroker.exe --probe
```

輸出單一 JSON：event=probe、protocolVersion=1、backend=native-mf、evidence=readonly、supported、installed、registeredPath、installPath、cameraName、protectedInstallLocation、registrationRequired、sourceDllExists；缺少安裝時仍 exit 0，並以 installed=false／reason 回報。這個命令只讀取 API 可用性、自己的註冊與檔案狀態，不建立相機。

一般輸出引數：

```text
--session <nonzero UUID> --request-id <nonzero UUID>
--width 640 --height 360 --fps 13 --buffer-ms 100
--first-frame-timeout-ms 10000
```

stdout 只使用一行一筆 JSON receipt：helper_started、device_opened、first_frame、frames、error、stopped；含 protocolVersion、sessionId、requestId、pid、monotonicMs 與 evidence。stderr 放診斷。

- first_frame／sentFrames 表示 **broker 已發布**，不表示 Webex 已接收。
- consumerDelivered／deliveredToMediaSource 只在來源成功將前一影格加入 MF sample event queue 後 ACK；仍不代表 Webex 使用或顯示該畫面。
- `--simulate` 明確 evidence=simulated，使用相同原生 decoder／queue／安全管線，略過 COM 註冊檢查及 MFCreateVirtualCamera。可用於無硬體測試；不能宣稱已連接 OS 相機。
- STOP 是 BVC1 kind=2 的零 metadata 封包；EOF、截斷資料、錯誤封包與停止會清理 broker。訊號與失敗也會關閉相機物件及管線。

## 4. 安裝界線

正式固定位置：

```text
%ProgramFiles%\BelkaAvatarCam\native\BelkaAvatarCamBroker.exe
%ProgramFiles%\BelkaAvatarCam\native\BelkaAvatarCamSource.dll
```

安裝工具負責一次 UAC、驗證內嵌 SHA256／大小、將自己的檔案放到受保護目錄，再呼叫受保護 broker 的 `--install`。Broker 拒絕 GitHub／temp／使用者可寫目錄，不會自行提升權限，也不寫入 System32。它只註冊上述自己的 HKLM 64-bit CLSID；遇到不同既有路徑時拒絕覆寫。`--uninstall` 也只移除自己的相機與 CLSID，檔案由安裝工具處理。

本次本地化指引修正包含安裝程式來源的完成提示。現有內嵌安裝程式與已安裝原生元件未重建或重新安裝，因此舊安裝程式完成畫面仍可能顯示英文後綴；App 與文件改以「Belka Avatar Cam」名稱前綴指引。這是來源文字與現有安裝程式二進位的明確差異，原生 broker／DLL 校驗碼不變。

一般輸出使用 CurrentUser、Session lifetime；Stop／Shutdown 後相機不再可列舉。Windows 的相機隱私設定與管理政策仍會影響實際啟用，不承諾所有電腦都出現相同的首次權限對話框。

本機沒有正式程式碼簽章憑證。原生元件使用 /MT 靜態 CRT，使用者不需自行安裝 Visual Studio。正式 Authenticode 信任與企業政策相容性須另行處理；本軟體相機 API 不採自訂核心驅動／WHQL 路線。

## 5. 建置、授權及驗證

`tools/build-native-windows.ps1` 使用 VS2022 v143、SDK 10.0.26100.0、Release x64 /MT。NuGet 固定版本及 SHA256 寫在腳本與 native/windows/UPSTREAM.json；只在 artifacts/local/native-windows/packages 還原，沒有全域工具安裝。

來源版本：Microsoft Windows-Camera `626f8b19c5f367602f2e89c6b314573d3776c9df`（MIT）。保留 Microsoft 版權聲明及 LICENSE.microsoft.txt；CppWinRT、WIL 與其第三方 notices 位於 native/windows/licenses。只保留軟體來源狀態機，影格產生器已改寫為真實 Belka BGRA 管線讀取。

`native/windows/tests/run-tests.mjs` 會使用真實 broker exe、直接載入不同 CLSID 的 `BelkaAvatarCamSource.Test.dll`。測試 DLL 只略過受保護安裝位置檢查，仍驗證 SID／session／管線 ACL；**正式 DLL 沒有環境變數或執行時測試繞過開關**。測試 DLL 與 BelkaNativeSourceSmoke.exe 不得封裝成正式相機元件。

已通過的綁定證據：artifacts/local/native-windows/tests/2026-12-04T12-02-01.866Z/evidence.json，19／19；包括錯誤／截斷 BVC1、alpha、緩衝上限、單一擁有者與重新開始、三尺寸 RGB32／NV12 像素、來源 Start／Stop／Shutdown、錯誤 SID／session、正式 DLL 拒絕開發位置、未完成管線要求的停止、離線佔位，以及公開 NASA 樣片的實際 renderer BGRA 逐位元保留。該免註冊測試階段的所有程序已結束，未建立 OS 相機，也未驗證 Webex。先前編譯失敗與早期 15 項測試證據保留。

最終固定安裝路徑的 broker 另有唯讀／拒絕／模擬送幀檢查：artifacts/local/native-windows/final-fixedroot-20261204.json。之後僅新增 NV12 色彩屬性，對應三組針對性媒體屬性／像素／照片／正式路徑拒絕測試為 artifacts/local/native-windows/tests/2026-12-04T12-09-09.345Z/evidence.json（3／3）。各檢查自帶實際二進位 SHA256；保留前階段測試，未把它們冒充新版本的完整 OS 驗收。

最後僅整理行尾空白與檔尾空行，內部程式碼與行號不變；重新連結後的正式／測試 DLL 可執行 .text 區段均與前版相同。最終針對性 3／3 證據：artifacts/local/native-windows/tests/2026-12-04T12-18-08.199Z/evidence.json。前版 DLL、來源與綁定收據保留於 artifacts/local/native-windows/before-whitespace-20261204T121651Z。

最終正式二進位：Broker 339,968 bytes，SHA256 0faa451a506c90ca5c724dd24dd079bb607f3533327315b19f1ee93bcd8faf2c；Source DLL 250,368 bytes，SHA256 722550154272e76c7646eb036754df2d050b993666abb89f6c2b8858d7f2ee36。dumpbin 相依檢查只列出 Windows 系統 DLL，沒有 MSVCP／VCRUNTIME 動態相依。
NASA 樣片沿用專案照片證據來源：Eileen Collins，KSC-99pp0310，僅供軟體測試，無 NASA 推薦或代言之意。原始照片與 QA 產物留在忽略目錄，不提交私人照片。

## 6. 主要來源

- [Microsoft MFCreateVirtualCamera](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nf-mfvirtualcamera-mfcreatevirtualcamera)
- [Microsoft IMFVirtualCamera／IMFAttributes](https://learn.microsoft.com/en-us/windows/win32/api/mfvirtualcamera/nn-mfvirtualcamera-imfvirtualcamera)
- [Microsoft 軟體來源範例固定版本](https://github.com/microsoft/Windows-Camera/tree/626f8b19c5f367602f2e89c6b314573d3776c9df/Samples/VirtualCamera)
- [FrameServer 來源安全限制](https://learn.microsoft.com/en-us/windows-hardware/drivers/stream/frame-server-custom-media-source)
- [MF_MT_DEFAULT_STRIDE 方向規則](https://learn.microsoft.com/en-us/windows/win32/medfound/mf-mt-default-stride-attribute)
- [Cisco Webex 選擇虛擬鏡頭](https://help.webex.com/article/uo2yur/Webex-App-%7C-Select-a-virtual-camera-for-calls-or-meetings)
