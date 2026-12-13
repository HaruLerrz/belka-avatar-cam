# 1. 結論、目標與授權

依 [方向校正工單 7675324289](https://github.com/HaruLerrz/belka-avatar-cam/pull/7#issuecomment-7675324289)（2026-12-13T15:48:17Z，台灣時間12月13日23:48）處理實際新包的已知私人資訊導路。前一輪 `bba28f774f309612e3ccc16a23f9160989601b32` 的 B1/B2 是本次補查基準；舊警示提案沒有獲批准、沒有執行，也不作為本輪修復終點。

**本輪已建立兩份新的零 parent 來源與六份新身分候選，清理已確認的包內精確歷史導路，並修正來源重建的三個 raw byte pins。** 實際判定及各包 exit 見第3節。狀態分開保留：`LOCAL_VERIFIED` 是限定本機 gate；`SUPERVISOR_BYTES_UNVERIFIED` 表示外部監工仍未取得完整實包；`HISTORY_EXPOSURE_OPEN` 表示 GitHub 舊物件仍可達；六份 binary 均 `NOT_PUBLISHED`。本報告不核發全面隱私／法律驗收或產品真機驗收。

唯一下一公開操作提案是：**在監工對具體證據完成必要核對、總監對具體檔名／SHA 批准後，建立兩個全新重建 prerelease，再於兩個缺下載的歷史頁面加上新入口。** 詳見第6節。沒有改既有 Release body、附件、tag 或 main，亦未聯絡 Support。

# 2. 為何原六份候選需要再修

精確舊定位零命中只涵蓋那個值。補查實讀六包外層、全部 SOURCE、metadata／maps 及 Mac 對應來源後，確認四個 project source/base identity 可經其 committed tree 的內容繼續導回已知敏感歷史；helper 的 baseline blob 本身又能取回含原定位的文件。baseline blob 導路共16處、歷史 fingerprint／tag12 共93處。這些是先前未切斷的精確導路，不能歸入一般來源身分。

必要 native／runtime metadata 未發現這些已知 project anchors；其他固定 Git refs 多屬 Microsoft、OBS、Kling／LivePortrait、Hugging Face 等必要上游來源或一般內容 digest，依實際角色保留。四類分開處理：

| 類別 | 本輪處理 |
| --- | --- |
| 已知私人家目錄原值／明確變體 | 在實讀範圍精確比對；原值不進 Git／PR |
| 已確認可導回敏感歷史的 project Git／blob／歷史 tag identity | 從新交付的公開 provenance 與來源快照移除，內部轉換證據另留本機 |
| 合法必要的上游來源、授權、正常產品／作者身分、內容 checksum | 保留並分類，不當成已確認的私人定位；一般搜尋／repository 導航仍可能回到歷史 |
| 其他未判定內容與 opaque binary | 保留 UNKNOWN；已知值零命中不提升成全面無個資 |

新的公開 sourceRevision 是零 parent 的完整來源快照；SOURCE-POLICY 以內容／mode 綁定可建置來源，不沿用舊 safeSourceRef、baseline blob 或原歷史 fingerprint 作公開 provenance。來源包含應用程式、原生元件、workers、固定 lock、必要建置／封裝與 runtime 工具、授權及產品／平台指南；與建置無關的歷史取證、工單、一次性舊 QA／更新工具不附帶。內部完整映射留在 ignored 稽核，不偽裝找回原始 binary。

| 新來源 | 零 parent source commit | production fingerprint |
| --- | --- | --- |
| 28a r5 | `538e6ccb566bd14415f6f7f5badf49bab6d0a116` | `547ac3e63e512ef84b6614531f6d36ccaae6180aee21f82e7fb91590a9ea40b5` |
| 94b r4 | `390d058423050bdfa76a3a75bc1d1909550d41ee` | `89bf63e37230e6abfcf2f5f6d4e40a7207fad681f8b36c23fd4b8dfaffb1a6cd` |

兩份來源已 source-only push；GitHub commit 的 parent count 0、tree、package、policy 與 helper 已實讀回相符。[28a來源](https://github.com/HaruLerrz/belka-avatar-cam/tree/538e6ccb566bd14415f6f7f5badf49bab6d0a116)／[94b來源](https://github.com/HaruLerrz/belka-avatar-cam/tree/390d058423050bdfa76a3a75bc1d1909550d41ee)。每份395檔；SOURCE-POLICY列393檔，加 package／policy 自身；policy SHA-256同為 `400df939f8a6119bdcee82efb869afc0400ea1f1841bb6324af40da0ba1cc9b7`。這些來源 ref 與 PR #7 文件 head、實際包 SHA 分開。

218個 apps／packages／native／helpers／schemas 的既有功能檔 Git bytes／mode 零差異；必要上游及 notices 保留。兩個 packager consumer 僅改 schema2 marker 欄位，另以新 helper 與來源投影切斷精確歷史導路。每族132個 production inputs，實際 tsc/build exit0；28份 dist 中僅 build-info 改變，其他27份 compiled code、maps 與 runtime 檔 raw bytes 相同。Mac仍是歷史 OBS 候選，沒有引入 PR #6 功能。

## 2.1 來源 raw pins 的實際失敗與修正

第一次新 28a r4／94b r3 六包雖完成 producer，自洽的 Git／policy／SOURCE 比對仍漏掉三份來源的原始 byte pin：工作檔 CRLF 正確，Git 暫存快取卻保留 LF。獨立複核因此拒絕；整六包及初稿根來源標為 `BLOCKED_SOURCE_BYTE_PIN_REPRODUCIBILITY` 並保留，不能沿用其 producer exit0 作可交付結論。

修正以原始 bytes 寫入新的 Git objects，再建立另外兩個零 parent 根來源與 r5／r4 新身分；未 amend、移動或強推既有 ref，未覆寫任何包。三份檔案各自完成「工作檔／Git blob／SOURCE ZIP／原始固定檔」四方完整 bytes／SHA 相同，且有獨立 closure：

| 固定檔 | bytes | SHA-256 |
| --- | ---: | --- |
| tools/motion-runtime-artifacts.json | 11550 | `b390532054c35988800548f5e5c12b5ea5a9e5323c2c89316462c2da4ffda3ec` |
| tools/runtime-bootstrap/installer.py | 20825 | `4b2f192f5faa8955a148340d6193316ca2c9d6e53f019d5be17686a1cba0ab40` |
| tools/runtime-bootstrap/runtime-manifest-win32-x64.json | 2553227 | `a6b847ee3c58dcbf41327a838fcf2391a0f156f592823df4dc1d87a20463487a` |

新 delta reader 另有負向 fixture，拒絕「Git／policy／ZIP自洽，但這三檔已被LF化」的輸入。原失敗／中止紀錄與 raw logs 均在本機保留；公開只交去識別 JSON／SHA，不發布原始 log。

# 3. 六份新候選與獨立限定取證

[固定六包宣告](evidence/clean-delivery-20261214/corrected-six-candidate-manifest-20261214.json) raw SHA-256為 `8cad72f68d10a3112ac8558f2d4723b293b75eec9073641be85f6932c41f845d`。組裝器再次讀取主包及sidecar完整大小／SHA，六份主包合計 **1,036,771,778 bytes**，各低於200,000,000 bytes；沒有改原始候選收據或主交付目錄。

| family | target | bytes | SHA-256 |
| --- | --- | ---: | --- |
| 28a | win32-x64 | 198288232 | `3c19152a079b8c418d159acff4ada6cc813392586545ccb7b423bd1545bf1250` |
| 28a | darwin-arm64 | 157821008 | `2cb6dece09339eb9d77e696e4e86dea2a0ec2645d43553286301e643fc989656` |
| 28a | darwin-x64 | 162276653 | `79f06565d719e56a2ab0afaf28b41bb720a3d0c2cbbb811f4398de3145bda4da` |
| 94b | win32-x64 | 198288230 | `d8ad6bb4f47a7e1a8ea508bb888d5543e39002a1e0c47d57ee87c2c7fb658488` |
| 94b | darwin-arm64 | 157821006 | `9d82e2fbe7a05300927047078cbf73df6d045b69b969b38b435e5b395b38c46c` |
| 94b | darwin-x64 | 162276649 | `141b6c893b2250a1b1000755500c7e98e05db3cc45f538cd30950e8d2b136f53` |

獨立 delta reader 的凍結 source SHA-256為 `9446f2e0c574e796b4c3ff22a2902b97adb43d0bdd3837667c359c1a87bc809d`；它不import producer或新來源helper，只重用已固定SHA的B1通用容器 parser。新12個小fixtures已實跑通過，同儕另讀實作。它重新讀六個新完整包、sidecar、SFX regions、outer CRC／SHA／mode，將 runtime、五maps、模型、notices與TAR逐entry對既有固定B1記錄比對；只允許明列的來源／身分metadata差異。

SOURCE395檔另外獨立對零 parent Git objects、完整 policy、canonical archive 與原始三pin；metadata schema2、source revision text、sidecar及5maps／168 sourcesContent重新綁定。已知敏感 seed、四組舊 project refs、baseline blob、歷史fingerprint／可解析短hex定位，以及已知家目錄完整前綴／轉義／UTF16變體，依類別比對，不把泛用 Users 字串當作已確認私人值。完整分片、實際 exit、時間、tool／manifest／報告SHA及重組收據見[新delta交件索引](evidence/clean-delivery-20261214/delta/manifest.json)。

| family | target | actual exit | 已知參照 | outer相同／變更 | source／maps |
| --- | --- | ---: | ---: | --- | --- |
| 28a | win32-x64 | 3 | 0 | 332／6 | 395／5 maps＋168 contents |
| 28a | darwin-arm64 | 3 | 0 | 390／5 | 395／5 maps＋168 contents |
| 28a | darwin-x64 | 3 | 0 | 390／5 | 395／5 maps＋168 contents |
| 94b | win32-x64 | 3 | 0 | 332／6 | 395／5 maps＋168 contents |
| 94b | darwin-arm64 | 3 | 0 | 390／5 | 395／5 maps＋168 contents |
| 94b | darwin-x64 | 3 | 0 | 390／5 | 395／5 maps＋168 contents |

SOURCE或maps的CRLF／LF限定比較會保留兩份raw SHA；三個真正byte pins完全不做正規化。與舊包相同的runtime bytes只繼承相應舊證據的限定結果，沒有繼承全面隱私結論、重用壓縮後的physical offsets或將未知語意清掉。新增的Windows Setup stub及sidecar另做小範圍generic path／email／token掃描與編譯來源綁定，各0命中，PE／opaque語意仍UNKNOWN。

# 4. B1仍需複核的類別

對既有B1共4308筆pattern命中補查，實際match／contextSHA吻合。原240筆角色UNKNOWN中再確認136筆的角色，仍104筆角色待核；另有6筆已確認測試角色，其輸入身份仍UNKNOWN。矩陣乘法的 `@`、固定虛擬runtime home、測試literal及上游作者聯絡欄各有實際範圍／檔案SHA證據；不能把標成control-rich的二進位範圍當作已證明false positive。

既有Windows及兩Mac Electron caches重新對官方固定宣告完整archive SHA，並把選定PE／Framework／ffmpeg／crashpad／Chromium notice成員逐一綁定；MediaPipe則綁本機固定dependency檔，沒有重下載或聲稱完整npm tarball已驗。Mac對應來源TAR的保留內容／metadata／九項非build媒體排除沿既有證據，由新包完整compressed SHA相等繼承；沒有刪改必要編譯或安裝來源以隱藏歷史。

上述數量屬既有B1報告範圍；新包的繼承項目由delta逐SHA選取，與新／改動內容分開。所有PE／Mach-O／WASM／模型／影像等opaque語意、未確定的上游origin或授權組合繼續保留限制，不作整個vendor免審。未重跑27＋11、683序列或舊完整pattern audit。

# 5. GitHub歷史仍可達，不能由新包代替處理

補查確認一個歷史PR的內部head ref仍以敏感舊來源為祖先（兩路讀取、merge-base相同、ahead3／behind0），該PR正文也有原定位一處。為免新增可直接導到原值的入口，公開附錄使用角色alias；精確PR／ref映射及完整原始內容只留內部。

原named refs觀測為10 branches／4 tags；14個固定比較與其他10個PR refs明確回 `NO_COMMON_ANCESTOR`。這能縮小已確認的祖先可達面，不能概括所有副本。匿名API／raw仍可取得舊內容；HTML完整讀取未成功，保持UNKNOWN。公開forks列表與counter為0，不排除private fork、clone、第三方保存或內部cache。[安全凝縮歷史證據](evidence/clean-delivery-20261214/history-summary.json)區分各傳輸與觀測時點；本輪新增兩個乾淨source branches另有零parent證據。

Owner可另案私下向GitHub Support評估該內部PR ref／敏感物件與cache的處理，或評估需要協作者配合的歷史介入。單改PR正文只能減少一個breadcrumb，不能消除head祖先；單關PR、刪目前檔案或新包零命中也不證明舊object已消失。Support是否受理、能處理哪些副本均UNKNOWN；沒有送件、改PR舊正文、改寫歷史、刪tag或下架資產。固定歷史與已有原始下載仍依既有保留範圍保護。

# 6. 可操作的下載恢復方案與唯一下一公開動作

新28a r5三包與94b r4三包是可供本輪限定審查的`SANITIZED_REBUILD`，不能冒用原六個下載檔身分。既有b6／75eb受影響入口仍在，未獲替換／撤回授權；這兩組新歷史包也不能當成b6功能的修補替身。C8新發布繼續HOLD。

完整具體檔名／SHA、兩個新tag的零parent target、每個prerelease8附件、歷史兩頁before與planned新增入口、部分成功／timeout／CAS未知及保留失敗新draft的規則，見[下載恢復 operative v3](evidence/clean-delivery-20261214/publication/new-publication-plan-20261214-v3.json)。v3固定SHA為 `4dc4a29ccee008510a3d094162f62428aff3b152bd47800a0a764c99e43d8cc3`；沿用v2完全相同的16資產及正文／guard，只補齊實際完成的本機delta證據，仍非GO。新頁面與下載URL是計畫，未有server ID／digest以前不稱已發布或可公開下載。舊v1提案指向raw pin阻擋包，整組superseded，不可執行；v2待delta的準備快照也不能單獨執行。

**唯一下一個總監公開決策：在監工核對本批具體證據及剩餘門檻後，是否批准依v3建立兩個新prerelease，驗齊16個新附件後才為兩個缺下載歷史頁面加入口。** 批准需綁定v3 SHA與六份主檔SHA，且明確處理仍未驗證的bytes／opaque門檻。只處理新身分版本與明確兩頁；原tag、原正文及既有28附件保留。不把警示、舊b6／75eb撤回、main合併、Git rewrite或Support聯絡包進同一批准。

外部監工完整實包的安全存取仍為 `SUPERVISOR_BYTES_UNVERIFIED`，本機代理讀包與第二套程式不會改變這一事實。未獲需要的監工核對及總監具體批准前，維持`NOT_PUBLISHED`。目前connector未提供Release寫入／附件上傳，gh未安裝，其他既有授權route尚未probe；批准後由執行者確認已授權通道及fresh guards，不能冒稱現有GET工具可上傳。

本輪全程背景，沒有安裝／升級或保留真人資料的Windows實測、快捷鍵／最小化／Webex、自然度、Mac arm64／Intel真機、簽章／公證或免OBS驗收。主程式EXE與元件占用未瘦身；主包低於200MB只描述下載包。六候選、阻擋包、既有userData／人物／模型／runtime及原始ignored證據保留，不宣稱全機使用量低於1.2GB或已釋放容量。
