# 1. 具體候選與執行前提

本版綁定已存在的六主包與十個小附件，共 16 檔；原 pending 草稿原封保留。**獨立實包 reader 結果仍 PENDING，本輪雲端授權 NOT_GRANTED，現在不得執行。** 產生器收據不能代替這個 reader gate。本版沒有 push、建 tag、發布、修改舊頁或送 Support。

固定來源：candidate manifest `16b8551d58f59c00885e9fbddee9d63b45da34d59676a77c551a02f860662486`；delivery manifest `2ee7cc0570923f39492be77d1abff8ab036585918ff7794e6cdd42bbdeb6e7ee`；source readiness `d713ce5abfeaeee83565fb68b6cd2a6f79d2ac984b142502231644c276bdf543`。

# 2. A：兩個新來源與 prerelease

兩個 local branch 的 HEAD 與零 parent 已親讀；僅普通 push exact root 到對應新分支，不 force，也不讓新 tag 接回舊 parent。雲端新分支若已存在且不符即停止；必須先在 server GET 核 exact commit／零 parent／source policy，才建立新 tag 與 owned draft。

| family | 新 source root | FP | local branch | proposed tag |
| --- | --- | --- | --- | --- |
| b6 | `f54437f566aef8eda675cba6cb49705367627573` | `152c72e1db01e1676ccfe2f580d306778331f7fde369cbdbd45b99002499322d` | `refs/heads/codex/bac02-privacy-b6-20261214-r2` | `v0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01` |
| 75eb | `89375a25a2b9f35ddda6477058df3ac6cfcb354d` | `269fe7d25bd5bcdf86b4b3f2c34c6b0a0175125c57226eab6ea2ef62965b3720` | `refs/heads/codex/bac02-privacy-75eb-20261214-r1` | `v0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5` |

兩頁 create payload 固定 `draft:true`、`prerelease:true`、`make_latest:"false"`；上傳核對後才改 `draft:false`。精確文案與 create／publish JSON 在 [publication-plan-v2](publication-plan-v2/)；[v2 JSON](public-next-steps-plan-20261214-v2.json) 內亦固定 payload、body bytes／SHA 及 source policy。連結目前僅為 planned，不假稱已可下載。

| family | 檔名 | bytes | SHA256 |
| --- | --- | ---: | --- |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-win32-x64-Setup.exe` | 197570755 | `30b85b3f4263d0f464e0018630b547bd77f5678405a5665d436856011c67dd2f` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-win32-x64-Setup.receipt.json` | 97827 | `de727bf6a2eb0a3c6066dd31e5118404859e508cef003dbc8cf0b4023e1d5d19` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Apple-arm64-candidate.zip` | 157607555 | `ac93e5144359dc4790d1e97d355dcb583b5fa62d98b9d64665683cbeddcfdfaf` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Apple-arm64-candidate.receipt.json` | 130920 | `8288924e77cfaeb32d88d07d83e63d38307198c4039bb32fa170c62f4bbe493f` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Intel-x64-candidate.zip` | 161909109 | `fb4cc7387cf7f509ea8eae9105c75871526dc488cf07d107359a565c41853f4e` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-macOS-Intel-x64-candidate.receipt.json` | 130114 | `b61039fbb616c5092a85f7061cf3fe2aef5f22c14799f332510c3794afe8932d` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-SOURCE.zip` | 3106222 | `47d873849acfb9eb2b1fdac2bcf0b4069a5d3e44f2f711e2376088263d888708` |
| b6 | `belka-avatar-cam-0.1.0-dev.6-cleanup-b6-20261214-r2-152c72e1db01-SHA256SUMS.txt` | 1119 | `ee1973d0ad97635504d0822e786ffc38e61779f9c45aac499719bf5e1e44679c` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-win32-x64-Setup.exe` | 197494113 | `60336e6375fc02eae0ac5a01b0aad8b939f9f96abf7967fd25e176cbf65aa22e` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-win32-x64-Setup.receipt.json` | 97840 | `60d2104e1320d6208071ead34100cf68204cf6ece922232ace95416d5ad778cb` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Apple-arm64-candidate.zip` | 157531369 | `043e52aae1190183602e36ea9ef7c0f55f6aeeac213e561d01621674ae93c471` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Apple-arm64-candidate.receipt.json` | 131344 | `342df9783bc34e3162980e5cc69f5e903af13c5b634c48277c81490c5ca40d67` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Intel-x64-candidate.zip` | 161832925 | `fdc395aee1660a1e50caaca43094214ef22fe18de3c3b7aa451b332a84b9d6dd` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-macOS-Intel-x64-candidate.receipt.json` | 130534 | `e6fdcd474e190788ac7916e9b5daeb8ba0083c7a828764eae68f335bc2c69f34` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-SOURCE.zip` | 3044856 | `db21309a347e2a288821bea5903a85d9ad8ce385a0146b5140833f15c37045f2` |
| 75eb | `belka-avatar-cam-0.1.0-dev.6-cleanup-75eb-20261214-r1-269fe7d25bd5-SHA256SUMS.txt` | 1133 | `4c4829e07d2ad9edda87eaae68a6f02255f68fc285598eaaf9ac36e660e457c0` |

總計 1040817735 bytes；六主包皆小於 200,000,000 bytes。本文直接綁定 manifest 的六個 main SHA，沒有重讀大包；十個小附件完整 SHA 與全部 16 檔大小已另核。SHA256SUMS 每 family 列另外 7 檔，不自 hash。

# 3. B0：只追加兩個舊頁的乾淨入口

保留原 14+14 附件、原 tag 與原文；A 公開與讀回成功後才寫入兩個精確 append。完整 old body／after body 僅存私有 payload；公開 JSON 固定 before／append／after 的 UTF-8 bytes、SHA256、flags 與 asset identity set hash。before 來自前輪完成後仍受保護的 snapshot，**本輪沒有 fresh server GET**；執行前不符即 STOP_DRIFT，不能偷換 before。

| release ID | append 檔 | before body SHA256 | after body SHA256 |
| --- | --- | --- | --- |
| 477626135 | [existing-release-477626135.append.md](publication-plan-v2/existing-release-477626135.append.md) | `65c7ae5222cb0e9db7523cd014236ba9a627d2eaeb1e276db0257ec77e663f39` | `7b4796e1111d32304ace3a9d96c11a89170e60d2c49eb02250cdd08526938443` |
| 474699740 | [existing-release-474699740.append.md](publication-plan-v2/existing-release-474699740.append.md) | `eedbccca17c32cfde0f48148d9549601a5bb1bc596090f848a31f587d42ab81c` | `8431963508ef9291fa24fa598ea9d3de63811d04cf4b7709f28b8ae21d3ab9a7` |

B1 退役／刪除／覆寫舊六主包或來源 sidecar **未包含也未授權**。既有 44 附件（包含已完成的歷史 clean16）全保留；A 新16全部成功後總數60。

# 4. C、停止條件與一批批准範圍

C 沿用[遮罩 Support 草稿](public-git-history/github-support-request-masked-draft.md)，受控 locator 補件不在公開方案。資格、實際 purge 與 PR diff 影響仍由官方確認；送件許可不包含未知的 irreversible purge、history rewrite 或 force clean heads。7 舊 blob／1 retained PR ref 加同案 merge metadata 的公開可達性、28 compare UNKNOWN 與 author 下限均沿用已核 Git packet，不重掃。

reader 全六通過且形成限定 disposition 後，再一次請總監決定 **A exact16／B0 exact2頁／C私下送件**；未選項目不執行，舊批次授權不挪用。任何 reader failure、tag／branch 碰撞、預期外 CI、guard drift 或不明狀態均停止。

batch 非原子；partial 保留 owned drafts／tags／assets 與 journal，不自刪、不盲重傳。timeout 先 GET；draft 的 untagged asset URL 只能在 owned ID／membership／name／size／digest 全核對後接受，公開後必須為正式 tag URL。body GET→PATCH 和條件 rollback 未驗證 server CAS，存在剩餘競態；發現並行 writer 即停。

公開後固定核 16 server digest、10 小附件匿名全文 SHA、6 主包匿名 HEAD＋4 KiB Range；後兩者不代表六大包匿名全文核對。另核 source／tag／body／附件集合與所有原44附件／tag／main／PR狀態保留。opaque、真機、Gatekeeper、Webex 與自然度不是這份方案的通過宣稱。
