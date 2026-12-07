# Acceptance Criteria - F128

## Functional
1) 業務於上傳頁「新增項目」填備註「9/30前需生產完成」，結果表顯示；禮品上傳頁同樣可行。
2) 列內編輯同時修改數量與備註並儲存，兩者皆更新；清空備註儲存後顯示「-」。
3) `PUT` 只送 `{ "quantity": 10 }`，原備註、填寫人、日期皆不變。
4) 新增／編輯 API 送 201 字備註回 400，訊息 `remark must be at most 200 characters`，前端 Toast 顯示；Excel 上傳超過 200 字備註仍成功。
5) Excel 上傳含備註後，該列 `remark_by` 為上傳者、`remark_at` 為上傳時間；備註空白的列兩者為 null。
6) 生管表單「業務備註（自動帶入）」欄：同品號 3 個通路有備註時，直接顯示前 2 則 `[通路/M月] 內容` 並出現「＋1 則」；點開彈窗列出 3 則，各含填寫人姓名與日期；此欄不可編輯。
7) 生管表單「生管備註（修改原因）」欄：編輯模式可填（200 字），儲存為新版本後新版本顯示該備註；切回前一版顯示前一版的生管備註；送 201 字回 400 `planner_remark must be at most 200 characters`。
8) 關帳產生第 1 版後，生管版本列的 remark 為空，業務備註仍由業務原始資料顯示。
9) 補登期間業務修改備註，生管表單業務備註即時反映；補登結束合併的新版本沿用上一版生管備註。
10) 生產表單查 M～M+1：「業務備註」依「先月份、再通路」排序、可收合；「生管備註」欄內容與改版前「備註」相同；CSV 有「業務備註」欄（多則以換行分隔）。
11) 庫存銷量預估量整合表單顯示「業務備註」欄，內容與該月業務備註一致。
12) 無業務備註的品項，各畫面業務備註欄顯示「-」。

## Build / Test
13) `BusinessRemarkService` 單元測試：多通路＋禮品、排除 `form_v%`、取最新業務版本、排序、空白不收、姓名查詢與使用者不存在顯示 `-`。
14) `SalesForecastService`／`GiftSalesForecastService` 單元測試：新增帶備註寫填寫人與時間；更新 `remark` 為 null／空字串／相同／不同四種情境。
15) 上傳 service 測試：有備註寫 `remark_by`／`remark_at`、空白為 null。
16) `FormSummaryService` 單元測試：remarks 來自業務來源、`planner_remark` 存取、第 1 版快照不複製業務備註、補登合併沿用生管備註。
17) V39 遷移測試：欄位與新表存在。
18) 前端測試：`RemarkCell`（0／2／3 則）、`RemarkListModal` 顯示填寫人與日期、`AddItemDialog` 送出含 remark、上傳頁列內編輯送 `{ quantity, remark }`、`ForecastListPage` 兩個備註欄與生管備註編輯、`ProductionPlanPage` 業務備註欄與改名、`InventoryIntegrationPage` 業務備註欄。
19) 後端、前端全套與基線相比無新增失敗；改動檔案 ESLint 無新增 error。
