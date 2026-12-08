# 安裝介面 1：深色停用控制項的文字

## 1. 使用者問題與修正

使用者截圖中「完成後開啟 Belka Avatar Cam」上一個方框是「建立桌面與開始功能表捷徑（選用）」。安裝時此選項被正確停用，但 Windows 預設停用繪製沒有沿用表單的亮色文字，深色背景上看起來只剩空白方框。瀏覽按鈕亦有同類問題。

保留實際 Enabled 狀態、鍵盤與 CheckBox 自動切換及可及性角色，改由小型衍生控制項明確繪製啟用／停用文字、勾選符號及焦點。安裝資料夾在不可編輯階段改為 ReadOnly，保留清楚文字與複製能力；瀏覽與捷徑仍真正停用。標題增加「安裝介面 1」識別。

不勾捷徑仍可正常使用程式，從安裝資料夾開啟即可。已使用上一版完成安裝的人，不需為這個文字修正重新安裝或製作動態。

## 2. 驗證與封裝邊界

只建立離屏 Windows Forms 控制項並輸出 Bitmap，不呼叫 Show、Application.Run、安裝動作或產品程式。準備中、安裝中與完成三種狀態，96／120dpi為離屏布局模擬，不宣稱真125%螢幕驗收。實際像素與可讀性結果由本輪收據補入。

只替換 Windows Setup 的介面外殼。從已核對 SHA256 的現有 Setup 直接串流取出原 app payload，保留相同 payload／manifest SHA，再包進新編譯 stub；前後都用 production 唯讀 verifier 核對。沒有解出整個439MB程式、建立另一份197MB中間ZIP、重跑模型或重封兩份Mac包。程式本身仍為 de358f06474d，Installer UI修訂另列。

## 3. 沿用設計參考

沿用同對話已實際閱讀的三組規範與 DESIGN.md，不換品牌或字型：awesome-design-md／Raycast保留原資訊層級與中性色；awesome-design-systems／Apple HIG及Fluent的狀態原則，讓停用內容仍可讀且保留鍵盤焦點；open-design維持繁中標籤、說明與操作的相鄰關係。此修正不增加新步驟。


## 4. 實際結果

Setup.cs來源SHA256 `48efd81d82a22003d42f9ebe8941079ae6547d7bc3a2bc4b5825a0e71db6a3f1`，UI修正提交 `11e8236`。三狀態×兩種離屏布局模擬共66個實際文字pixel probes通過；停用checkbox文字與深底對比9.10、停用button7.57。90,890bytes的contact已親自檢視。私人證據：`artifacts/local/bootstrap-ui-proof/ui-contrast-20261205T1412Z/evidence.json`。

新Setup `Belka-Avatar-Cam-0.1.0-dev.6-de358f06474d-SetupUI1-win32-x64-Setup.exe`，197,789,299bytes、SHA256 `30693ef796c367add7508a7af38ceb66cdda660d04cffa379dfb332286c6d4bf`；原payload SHA仍為 `2ba3a776128a35d02145d301079a03b53128a39805a10442816ca0a4238b52c3`。輸入與輸出均production唯讀verifier通過，327個app檔案未變。這次沒有main／renderer／模型或Mac包變更；app身分仍de358f06474d，只有Windows installer介面另記修訂1。
