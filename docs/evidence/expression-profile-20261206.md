# 完整表情圖包：2026-12-06 公開驗證摘要

這份摘要於 2026-12-09 逐份讀取十三份仍保留的本機收據後整理，只公開下列選取欄位。它記錄 2026-12-06 的歷史測試，沒有在本次重新執行模型、Electron、安裝或會議驗收。

原始收據位於不受 Git 追蹤的開發機證據資料夾，沒有作為公開附件發布；本文不包含原始日誌、影像、個人路徑或受測人物素材。各節 SHA-256 與 bytes 指向當時的原始收據，不是本頁檔案的 hash。部分收據與測試範圍重疊，不能把通過數直接相加。

功能與當時判定請配合[完整驗證紀錄](../verification-expression-profile-consistency.md)閱讀；目前下載、來源身分及實機限制見[現行公開收尾報告](../publication-audit-report.md#11-2026-12-09-一般使用者預覽版整合與公開收尾)。

可公開檢視的測試來源包括[表情家族](../../packages/avatar-core/test/expression-family.test.ts)、[主程序切換](../../packages/avatar-core/test/expression-family-main.test.ts)、[人物持久化](../../packages/avatar-core/test/avatar-persistence.test.ts)與[場景備份／還原](../../packages/avatar-core/test/source-scene-main.test.ts)。這些是測試程式，不等於當年的原始執行日誌。

## backend-evidence

對應紀錄：backend evidence。原始收據 `evidence.json`，4,049 bytes。

原始收據 SHA-256：`b6156ac7ab6ffe5927518b233d8084741667ad295d08c30df5e9a551daf2ca9b`。

公開選取欄位：

```json
{
  "uniqueTests": 36,
  "tsc": {
    "exitCode": 0
  },
  "boundaries": {
    "perBankCompressedBytes": 33554432,
    "perBankDecodedBytes": 100663296,
    "familyOuterBytes": 135266304,
    "familyInnerTotalBytes": 134217728
  }
}
```

## final-additions

對應紀錄：final additions／來源 SHA。原始收據 `final-additions.json`，2,721 bytes。

原始收據 SHA-256：`17d4795398ca250a96eb7d6679661e7a1b516d9f3ed8a2cd762908de313f47a1`。

公開選取欄位：

```json
{
  "status": "SOURCE-FROZEN",
  "limitsUnchangedPerBank": true,
  "newNeuralCalls": 0,
  "installedDataWrites": 0,
  "lateFocused": [
    {
      "name": "Closing output removes only its consumer and remaining preview can commit",
      "pass": 1
    },
    {
      "name": "Owned generation cancellation during ACK loading never commits new selector",
      "pass": 1
    },
    {
      "name": "Actual family restore adopts backup active level after durable save, including preference-write failure warning",
      "pass": 1
    }
  ],
  "finalTscExitCode": 0,
  "diffCheckExitCode": 0,
  "sourceFileHashes": [
    {
      "file": "apps/desktop/main.ts",
      "sha256": "03d83a4a803b9eccb175be1934ee6e78dd2f0b53761ef8fde13c79b41eb935e6"
    },
    {
      "file": "apps/desktop/shared.ts",
      "sha256": "1d65b2852ffb1c5eb7deb69ebd1fee95e5cf2241c185935945d9c769a07d757b"
    },
    {
      "file": "apps/desktop/preload.ts",
      "sha256": "16bf0da1c6213e2264060bf5f87edd7d665b25558c017fb3022a23181947a9d4"
    },
    {
      "file": "apps/desktop/controller-preload.ts",
      "sha256": "19178ef19382a439ad5117089046573729bb70673728b68883ab4957ba247968"
    },
    {
      "file": "apps/desktop/expression-family-storage.ts",
      "sha256": "a641fe081507e0668afb89e019fe7f49d8686ee48a7b6638ab5dc826e89ec438"
    },
    {
      "file": "apps/desktop/expression-family-backup.ts",
      "sha256": "e5f7ee130ed611dcef7b7f8436191cff9bb31baefeca04a693ec55ffbd814d4c"
    },
    {
      "file": "apps/desktop/avatar-change-protocol.ts",
      "sha256": "5bbcdd48825b93228192ece8be9131ef6135d14ea44cf6dc5c3669642173c391"
    },
    {
      "file": "packages/avatar-core/test/expression-family.test.ts",
      "sha256": "8c22540ebcc250fb9ac2846f6ab99ee61345a9615fa09e438e766e74f9b93480"
    },
    {
      "file": "packages/avatar-core/test/expression-family-main.test.ts",
      "sha256": "8e26ee1837b0b6d363dab4f58b3a6dcefa39fed8ded814b864613a248a62c327"
    },
    {
      "file": "packages/avatar-core/test/avatar-persistence.test.ts",
      "sha256": "0a329c8b34743323ec7a7d96f57edac0f1cc22c7406c6a28e266fabd86050466"
    },
    {
      "file": "packages/avatar-core/test/source-scene-main.test.ts",
      "sha256": "c29b2f8f03a428147cec4080ea730bd93541782bac6ec0bc25cc18a96b2546d6"
    }
  ]
}
```

## core-contracts

對應紀錄：core evidence。原始收據 `evidence.json`，5,159 bytes。

原始收據 SHA-256：`61661784bbda3d2805f19e8c4e80bf62e8d880e669cabf3c8d87f9d51ec86530`。

公開選取欄位：

```json
{
  "status": "PASS",
  "checks": {
    "coreCompatibilityFocused": {
      "pass": 30,
      "fail": 0
    },
    "backgroundPngBytePreservation": {
      "pass": 2,
      "fail": 0,
      "skippedUnrelated": 12
    },
    "actualProfileGetterMismatch": {
      "pass": 1,
      "fail": 0,
      "skippedUnrelated": 6
    },
    "rendererActualFunctionExtraction": {
      "pass": 8,
      "fail": 0
    },
    "tscExitCode": 0,
    "diffCheckExitCode": 0
  },
  "boundaries": {
    "neuralCalls": 0,
    "networkDownloads": 0,
    "productMainExecuted": false,
    "userDataReadOrChanged": false,
    "foregroundDesktopOrOSKeys": false,
    "cameraMicrophoneWebex": false,
    "actualBrowserImageDecoderOrGpuTested": false,
    "naturalnessAccepted": false
  }
}
```

## ui-closeout

對應紀錄：final-ui-closeout.json。原始收據 `final-ui-closeout.json`，1,710 bytes。

原始收據 SHA-256：`143b3f655f9999c14aa585dd9f896dace83ac1f6db65c09621bfecd0e04a0504`。

公開選取欄位：

```json
{
  "status": "PASS",
  "checks": [
    {
      "exitCode": 0
    },
    {
      "exitCode": 0
    }
  ]
}
```

## model-profile3

對應紀錄：final-model-evidence.json。原始收據 `final-model-evidence.json`，3,430 bytes。

原始收據 SHA-256：`39d16e3380c1c900b144fdb5ddc76c1390badc727522cbeee950a80ef7a99cfa`。

公開選取欄位：

```json
{
  "status": "PASS-scoped-full-profile3-production-coordinator-and-FG",
  "checks": {
    "nativePython": 35,
    "lightPython": 14,
    "coordinatorFocused": 26
  },
  "actualRuns": {
    "reviewedMixProbes": 4,
    "uniqueCompleteProfileJobs": 1,
    "fullProfilePoseRenders": 124,
    "fullPoseRecords": 123,
    "biasedNeutralRenders": 1,
    "otherProfileFullRuns": 0,
    "fullJobChildSeconds": 127.39,
    "fullJobWithStrictConversionSeconds": 146.81994760000705
  },
  "bindings": {
    "allRecordedBiases": -0.3,
    "allRecordedBiasesMatch": true,
    "biasedNeutral": true,
    "sourcePngExact": true,
    "parentProfilePreserved": true,
    "foregroundAlphaExactSourceF": true,
    "strictRawAndFGAndRoundtrip": true,
    "expressionAtlasIncluded": false
  },
  "budget": {
    "rawDecodedBytes": 49740000,
    "foregroundDecodedBytes": 53426400,
    "decodedLimitBytes": 100663296,
    "foregroundFiles": 11,
    "looseForegroundBytes": 6891699
  },
  "actions": {
    "download": false,
    "modelsCopied": false,
    "installedAvatarChanged": false,
    "cameraOpened": false,
    "WebexOpened": false,
    "committed": false,
    "packaged": false
  }
}
```

## renderer-final

對應紀錄：actual evidence。原始收據 `evidence.json`，82,519 bytes。

原始收據 SHA-256：`81719f02b0ea49339617515f9bd698964d9e8c86d6bc60263ff64162dd1d54c6`。

公開選取欄位：

```json
{
  "status": "PASS",
  "checked": 8,
  "failed": 0,
  "checks": [
    {
      "passed": true,
      "details": {
        "bodyPoseEnabled": true,
        "imagesPerConsumer": 9
      }
    },
    {
      "passed": true,
      "details": {
        "acks": [
          {
            "sender": 1,
            "revision": 1,
            "ok": true
          }
        ]
      }
    },
    {
      "passed": true,
      "details": {
        "frame": {
          "frameIndex": 11,
          "overlay": {
            "frameIndex": 11,
            "sourceRect": {
              "x": 318,
              "y": 60,
              "width": 106,
              "height": 30
            },
            "destinationRect": {
              "x": 536,
              "y": 216,
              "width": 106,
              "height": 30
            }
          },
          "sourceRect": {
            "x": 1110,
            "y": 740,
            "width": 370,
            "height": 370
          },
          "destinationRect": {
            "x": 404,
            "y": 28,
            "width": 370,
            "height": 370
          }
        },
        "closedBeforeDecode": [
          9,
          9
        ]
      }
    },
    {
      "passed": true,
      "details": {
        "speakingSince": 104.125,
        "frameIndex": 6
      }
    },
    {
      "passed": true,
      "details": {
        "neuralCalls": 0,
        "cacheBankReads": 2
      }
    },
    {
      "passed": true,
      "details": {
        "failedAck": [
          {
            "sender": 2,
            "revision": 4,
            "ok": false
          }
        ],
        "revisions": [
          5,
          5
        ]
      }
    },
    {
      "passed": true,
      "details": {
        "stats": [
          {
            "created": 49,
            "closed": 49,
            "live": 0,
            "maxLive": 9,
            "events": [
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              }
            ],
            "faults": 0
          },
          {
            "created": 47,
            "closed": 47,
            "live": 0,
            "maxLive": 9,
            "events": [
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              },
              {
                "live": 0
              },
              {
                "live": 1
              },
              {
                "live": 1
              },
              {
                "live": 2
              },
              {
                "live": 2
              },
              {
                "live": 3
              },
              {
                "live": 3
              },
              {
                "live": 4
              },
              {
                "live": 4
              },
              {
                "live": 5
              },
              {
                "live": 5
              },
              {
                "live": 6
              },
              {
                "live": 6
              },
              {
                "live": 7
              },
              {
                "live": 7
              },
              {
                "live": 8
              },
              {
                "live": 8
              },
              {
                "live": 9
              },
              {
                "live": 8
              },
              {
                "live": 7
              },
              {
                "live": 6
              },
              {
                "live": 5
              },
              {
                "live": 4
              },
              {
                "live": 3
              },
              {
                "live": 2
              },
              {
                "live": 1
              },
              {
                "live": 0
              }
            ],
            "faults": 1
          }
        ]
      }
    },
    {
      "passed": true,
      "details": {}
    }
  ],
  "boundaries": {
    "actualRendererFunctions": true,
    "actualElectronImageBitmapDecoder": true,
    "actualProductionTwoPhaseProtocol": true,
    "productMain": false,
    "productPreload": false,
    "physicalOrSoftwareCamera": false,
    "microphone": false,
    "Webex": false,
    "desktopInput": false,
    "visibleWindows": false,
    "modelInference": false,
    "naturalnessAccepted": false
  },
  "identity": {
    "sourceSame": true,
    "profile": {
      "level": 3
    },
    "decodedBytes": 53426400
  },
  "rendererSourceSha256": "173cd3cc78a7a1ce6801e45de24cd13fe7692fe52deddf8ccd0e26c941d0b22d"
}
```

## decode-cache

對應紀錄：decode-cache audit。原始收據 `decode-cache-audit.json`，1,960 bytes。

原始收據 SHA-256：`500eac4f98b21eee0a2018212fcd31fcb15cb3a4821b7d60a041a2988227871d`。

公開選取欄位：

```json
{
  "status": "PASS",
  "newNeuralCalls": 0,
  "everyNewBankDecodeStartsWithOldLiveCount0": true,
  "decodedBankSetNeverMoreThan9Images": true,
  "allBitmapsClosed": true,
  "additionalElectronRuns": 0,
  "checks": [
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    },
    {
      "exactDecodedPngHashes": 9,
      "passed": true
    }
  ]
}
```

## renderer-closeout

對應紀錄：closeout。原始收據 `closeout.json`，2,003 bytes。

原始收據 SHA-256：`271078faf171e8fa9d56ae4169fe664bdb8ff5ca26db3b4e21de65204be0bf53`。

公開選取欄位：

```json
{
  "status": "PASS",
  "tscExitCode": 0,
  "diffCheckExitCode": 0,
  "neuralCalls": 0,
  "finalSourceFrozen": true,
  "userAppOrDeviceUsed": false
}
```

## prior-lifecycle

對應紀錄：lifecycle-followup.json。原始收據 `lifecycle-followup.json`，625 bytes。

原始收據 SHA-256：`0ed343f03bd7c9b7fa0d6a715d63edc2546d544d53388420569dfa542278b1bd`。

公開選取欄位：

```json
{
  "status": "PRIOR_COARSE_PASS_NOT_FINAL_LIFECYCLE_ACCEPTANCE",
  "newNeuralCalls": 0,
  "meaning": "首輪只有粗略通過，不能作為最終生命週期接受；後續修正另有收據。"
}
```

## package-preflight

對應紀錄：prior interrupted round。原始收據 `preflight.json`，1,024 bytes。

原始收據 SHA-256：`ca2cf46317544f35de3c832b8228587a87b4bee51674f508c38476cf77e5299c`。

公開選取欄位：

```json
{
  "status": "PASS",
  "initialReleaseBytes": 906474698,
  "originalArtifactsVerified": 4,
  "onlyMetadataCopied": true,
  "network": false,
  "productExecuted": false
}
```

## prior-arm-intermediate

對應紀錄：68fe arm intermediate receipt。原始收據 `prior-68fe-superseded-arm-intermediate.json`，429 bytes。

原始收據 SHA-256：`d5cc2e830761c91c1e4b233b219f44517b62c727075a084859d0ef31d2a6b837`。

公開選取欄位：

```json
{
  "status": "PASS",
  "bytes": 160764568,
  "sha256": "29e8aecf080c7f325890ee2938dd4da52ccbe193e4ba5b51bc5f9226d93679ca"
}
```

## package-result

對應紀錄：完整封裝／retention收據。原始收據 `result.json`，13,618 bytes。

原始收據 SHA-256：`dea363e0465bb9cf3d5ab7bd4dfc72b22c47dd523fc223695a88a7debc3a0ae8`。

公開選取欄位：

```json
{
  "status": "PASS",
  "newNeuralCalls": 0,
  "initialReleaseBytes": 906474698,
  "productExecuted": false,
  "releasePeakBytes": 1105121171,
  "releaseBytes": 906665601,
  "removedBinaryBytes": 722967122,
  "metadataOnlyArchive": true,
  "lightArchiveUnchanged": true,
  "allThreeEntrypointsCurrent": true,
  "networkDownloads": 0,
  "userDataTouched": false,
  "sourceFrozenDuringPackaging": true,
  "grossDeletedBinaryBytes": 722967122,
  "netReleaseChangeBytes": 190903,
  "windowsFirstUseInstall": "NOT_RUN",
  "realOSConsumer": "NOT_RUN",
  "Webex": "NOT_RUN",
  "macOSExecution": "NOT_RUN",
  "Gatekeeper": "NOT_RUN"
}
```

## package-check

對應紀錄：唯讀check-release結果。原始收據 `release-check.json`，339 bytes。

原始收據 SHA-256：`66f46f6ceea10c61643efa82ddabdda4e5547c3afb7a2e23bfa25677bdb0c4c9`。

公開選取欄位：

```json
{
  "status": "PASS",
  "releaseBytes": 906665601,
  "checkedArtifacts": 4,
  "checkedArtifactBytes": 906418499,
  "stalePackageBytes": 0,
  "readOnly": true
}
```
