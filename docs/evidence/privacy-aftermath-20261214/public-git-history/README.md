# 1. 本輪結論

工單 7684241649 的 Git 歷史唯讀調查已完成：原稽核的 **7 個不同文字 blob、4 個路徑、10 處個人家目錄特徵**，本輪全部由匿名 GitHub GET 重新取得，並與已連結的 GitHub connector 逐份核對完整 bytes／SHA256 相同。這 7 份也逐一綁到目前保留的 `PR_REF_01` 歷史鏈。

目前另一個同案 PR merge metadata 入口亦匿名 HTTP 200，且包含舊 seed 的祖先鏈。此處用別名與 locator 的 SHA256，避免新增可直接取回舊內容的定位。

本輪沒有發現這 7 份文字內的指定可用 token／私鑰／含帳密 URL 模式或嵌入照片資料。這是限定分類，**不代表全倉庫或所有下載檔已通過完整安全審核**。文字中的 QA 圖檔名稱也不等於照片檔已被上傳。

# 2. 可核對證據

- [影響矩陣](history-impact-matrix-20261214.json)：7／10 去重、目前可達入口、author／committer 與範圍限制。
- [匿名固定讀取](history-fixed-anonymous-20261214.json)：7 blob、目前 refs、12 份目前 QA 檔案與 author 代表讀取。
- [connector 交叉核對](history-current-connector-crosscheck-20261214.json)：29 refs 集合與 7 份完整內容一致；21 個不同 target 的 compare 結果。
- [四條已知路徑的有限歷史 join](history-four-path-chain-supplement-20261214.json)：13 筆 commit metadata 綁定 7／7 blob；未重新全掃歷史。
- [PR head／merge metadata 覆蓋](pull-metadata-coverage-20261214.json)、[額外 merge 匿名入口](history-extra-merge-metadata-20261214.json)、[同入口 connector 讀取](history-extra-merge-connector-20261214.json)。
- [原稽核及前次 rewrite 的來源區分](history-audit-lineage-20261214.json)：歷史 157 個人 commits／314 author+committer records；不冒稱本輪逐筆重讀。
- [處置選項](history-risk-options-20261214.md)、[尚未送出的遮罩 Support 草稿](github-support-request-masked-draft.md)。

# 3. 完成與保留限制

匿名清單現為 12 heads、6 tags、11 PR refs、7 PR。1 個保留 PR ref 確認有舊 seed 祖先；其他 28 個 ref pair 回覆 `NO_COMMON_ANCESTOR`，其祖先關係保留 UNKNOWN，不能據此宣稱資料已刪除。7 個 PR 的 head 全映射目前 ref；1 個額外 merge metadata 指向同案舊歷史。公開 fork 清單為 0，私人 fork、外部 clone 及所有 cache 的完整狀態 UNKNOWN。

main、目前工單 head、另一個已關閉 review head 的四個固定 QA 檔案，共 12 份讀取，原 prefix 與一般 home-path 形式皆 0；歷史舊物件仍可讀。author 本輪直接重讀 seed 的 2 個 contact 欄位，以及四路徑 13 commits 的 26 欄位，不能加總成全歷史人數。原公開聯絡方式的條件式接受是歷史決定，未擴張成全面隱私豁免。

沒有 fetch、重寫 Git、改 ref、刪換 Release、重發安裝包、改可見性或發送 Support。所有私有原值／可取回原內容的定位只在 ignored private 證據；此目錄是明確白名單，勿遞迴公開父目錄。[index.json](index.json) 固定各文件雜湊。
