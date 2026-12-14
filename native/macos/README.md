# macOS 原生鏡頭來源

**SOURCE_ONLY_UNCOMPILED_UNVERIFIED**。此目錄是待 Mac 編譯、簽名及實測的來源；Windows 上的 plist／協定檢查不代表可用的鏡頭元件。既有 C 版 ZIP 原型未被修改，也未加入尚不存在的 native binary。

- `camera-config.json`：Belka 固定 bundle ID、裝置／stream UUID、畫布與 FPS 上限。
- `extension/`：自家的 CoreMediaIO source＋sink Camera Extension。
- `producer/`：Swift BVC1／生命週期與 Objective-C++ CoreMediaIO queue producer。
- `host-bridge/`：由外層 Electron main 載入的 Node-API 啟用 bridge 與型別。
- `common/`：Foundation-only 的 BVC1 decoder／有界 latest queue。
- `plists/`：必須以真實 Team ID 展開的設定，沒有 ad-hoc 或關閉安全驗證的替代設定。
- `tests/`、`fixtures/`：可在 Windows 檢查的真實協定位元組及待 Mac 執行的 Swift tests。

完整建置、整合、簽名與驗收步驟見 [Mac 原生鏡頭文件](../../docs/native-macos-camera.md)。
