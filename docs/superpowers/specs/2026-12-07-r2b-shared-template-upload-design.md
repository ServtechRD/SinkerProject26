# R2-B 共用範本、上傳拆單月與預估期間查詢 — 設計文件

- 日期：2026-12-07
- 任務：F132-shared-template-upload（於 F131 合併後自 `dev` 建立分支 `feat/F132-shared-template-upload`）
- 需求來源：`成偉_銷售預估平台_第一階段調整_需求確認_20261201_v4.pdf` 第 2、5、6、9、10、12、13 頁
- 依賴：R2-A（F131）的檔期資料（`sales_forecast_period`、`sales_forecast_config.period_id`）；R1（F128）的 `RemarkWriter`

## 背景

v4 R2：單月與檔期共用同一個上傳範本（品號、品名＋4 組「箱數＋備註」）；下載時依預估期間帶入通路與月份；單月只填第 1 組、其餘反灰；檔期依月份填寫；「預估期間」改關鍵字查詢；業務端查詢依期間顯示 1 或 4 個月；上傳後拆成單月資料，生管表單介面不變。

### 現況（2026-12-07 盤點）

- 範本 `ExcelTemplateService.generateTemplate(channel)`：7 欄（中類名稱、貨品規格、品號、品名、庫位、箱數小計、備註），無月份。
- 解析 `ExcelParserService`：固定欄位索引、單一數量欄、只檢查欄數不檢查欄名。
- 上傳 `SalesForecastUploadService.upload(file, month, channel, userId, roleCode)`：驗證通路、月份、`ForecastEditGuard`、通路歸屬、品號存在 → 刪除該月該通路業務列（不碰 `form_v*`）→ 以新版本字串 `yyyy/MM/dd HH:mm:ss(channel)` 寫入；品名／中類／規格／庫位以產品主檔覆蓋。禮品同結構。
- 業務端 `ForecastUploadPage.jsx`／`GiftForecastUploadPage.jsx`：月份下拉（所有 config）、通路、查詢、版本、列內編輯、新增項目、下載範本（後端）＋前端只含表頭的 CSV 範本按鈕。
- 生管表單、生產表單、庫存整合、R1 業務備註皆逐月讀 `sales_forecast`／`gift_sales_forecast`，因此上傳拆成單月列後不需修改。

## 使用者已確認的決策（2026-12-07）

1. 檔期畫面可直接編輯：每列「編輯」視窗列出各月箱數與備註、逐月更新；「新增項目」一次填各月（方案 A）。
2. 只接受新範本：舊 7 欄格式上傳時拒收並提示；移除前端只含表頭的 CSV 範本按鈕（方案 A）。
3. 檔期與單月寫入同一組資料表（`sales_forecast`、`gift_sales_forecast`），每列仍為「月 × 通路 × 品號」；同一月份只屬於一張表單（R2-A 擋重疊），不會互相覆蓋。同一通路同一期間重新上傳即取代該通路在期間內各月的舊上傳（沿用單月既有行為）。

## 1. 預估期間（期間參照）

- 期間以 `periodRef` 表示：單月 `M:202703`、檔期 `P:{periodId}`；後端 `ForecastPeriodResolver.resolve(periodRef)` 回傳 `{ label, months: List<String> }`（單月 1 個、檔期 1–4 個，依時間排序）。
- 業務端選單資料：`GET /api/sales-forecast/periods/options` 回傳所有單月（非檔期成員）與檔期，元素 `{ ref, label, kind: "MONTH"|"PERIOD", months }`，label 例：`[檔期] 2027 CNY（2026/11–2027/02）`、`2027-03（單月）`。

## 2. 範本

- 下載：`GET /api/sales-forecast/template?channel=…&periodRef=…`；禮品 `GET /api/gift-sales-forecast/template?channel=…&periodRef=…`。
- xlsx 格式：
  - 第 1 列「通路：全聯」，第 2 列「預估期間：<label>」。
  - 第 3 列表頭：`品號`、`品名`、第 i 組 `YYYY/MM 箱數`、`YYYY/MM 備註`（i=1..4；不適用組為 `（不適用）箱數`、`（不適用）備註` 且灰底）、`合計箱數`。
  - 第 4 列起：預先帶入該通路在期間內各月最新業務版本已有的品項（品號、品名、各月箱數與備註），合計欄寫入數值（各月箱數加總；上傳時忽略此欄，由系統重算）。
- CSV：同一表頭列（第 1、2 列說明可有可無）。

## 3. 解析（新 `ForecastTemplateParser`）

- 找到第一個 A 欄為「品號」的列為表頭列；表頭必須依序為 品號、品名、4 組（箱數、備註）、合計箱數，否則 400：`請使用新版範本（可從「下載上傳範本」取得）`。
- 第 i 組表頭月份須等於期間第 i 個月；期間月數不足 4 的組別表頭須為「（不適用）」；不符 → 400：`範本月份與所選預估期間不符`。
- 資料列：品號空白略過；各月箱數空白為 0、負數 400（訊息含列號）；備註原樣交給 `RemarkWriter`；合計欄忽略。
- 回傳 `List<TemplateRow{ productCode, productName, List<MonthValue{ month, quantity, remark }> }>`。
- `ExcelParserService` 的舊 7 欄解析移除（無其他使用者時刪除）。

## 4. 上傳寫入

- `POST /api/sales-forecast/upload`（multipart：`file`、`periodRef`、`channel`）；禮品同。
- 同一 `@Transactional`：對期間內每個月依序 —— 取 config（不存在 404）、`ForecastEditGuard.assertBusinessEditable`、通路歸屬檢查 → 刪除該月該通路業務列（不碰 `form_v*`；禮品沿用現有刪除）→ 以新版本字串寫入該月各品號列（產品主檔覆蓋品名等、`RemarkWriter.onCreate`）。
- 品號不存在 → 400 並列出品號，整份不寫入。
- 回應：`{ months: [{ month, rowsProcessed }] }`。

## 5. 業務端查詢頁（銷售與禮品）

- 「預估期間」：可輸入關鍵字的下拉（輸入文字即時過濾 label），取代「銷售預估量月份」下拉。
- 選單月：沿用現有畫面與功能（版本下拉、列內編輯、新增項目、版本複製、差異），範本下載與上傳改用 `periodRef`。
- 選檔期：顯示檔期表格（品號、品名、各月「箱數＋備註」、檔期合計、編輯），資料為各月最新業務版本。
  - 「編輯」：視窗列出各月箱數與備註；儲存時逐月呼叫既有更新 API（該月已有該品號列）或新增 API（該月尚無，且箱數非 0 或有備註）。
  - 「新增項目」：選品號，一次填各月箱數與備註，逐月呼叫新增 API。
  - 截止／補登提示、按鈕反灰、生管最新版數量：沿用 F129，取期間第一個月的 edit-status（成員月同步）。
- 移除前端只含表頭的 CSV 範本按鈕；只保留「下載上傳範本」。

## 6. 測試資料腳本

- `scripts/generate_upload_excels.py`、`scripts/gen-test-excels.sh` 改產新範本格式（單月與 4 個月各一份）。

## 驗收

1. 下載檔期範本：表頭 4 組月份正確、第 1、2 列帶通路與期間；有既有資料時預先帶入。單月範本後 3 組為「（不適用）」灰底。
2. 上傳檔期範本：4 個月各產生新版本，數量、備註（含填寫人）正確；生管表單、生產表單（查 4 個月）、庫存整合可讀到各月資料。
3. 上傳舊 7 欄範本、月份不符的範本、負數、未知品號 → 400 並有明確訊息，且任何月份皆未寫入。
4. 其中一個月已截止（非補登中）→ 整份上傳 403，無任何寫入。
5. 預估期間輸入「2027」列出 2027 的單月與檔期；選單月畫面與功能同改版前。
6. 檔期畫面：每品項一列含各月與合計；編輯視窗修改其中兩個月後各自更新；某月原無該品號時新增成功；新增項目一次寫入各月。
7. 禮品上傳頁同上。
8. 後端、前端測試與基線相比無新增失敗；改動檔案 ESLint 無新增 error。

## 不在範圍

- 檔期設定（R2-A／F131）。
- 生管表單、生產表單、庫存整合的畫面改動（逐月讀取，不需改）。
- 檔期畫面的版本下拉與版本複製（檔期畫面固定顯示各月最新業務版本）。
