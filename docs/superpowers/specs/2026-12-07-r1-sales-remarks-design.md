# R1 業務備註與生管備註 — 設計文件

- 日期：2026-12-07
- 任務：F128-sales-remarks（分支 `feat/F128-sales-remarks`，自 `dev` 建立）
- 需求來源：`成偉_銷售預估平台_第一階段調整_需求確認_20261201_v4.pdf` 第 3、5、6、7、13、20 頁

## 背景

v4 R1：業務填的備註不再被刪除，生管看得出是哪個通路、哪個月份的需求。

1. 新增項目／編輯視窗加備註，選填、200 字內（第 6 頁）。
2. 生管表單新增「業務備註（自動帶入）」唯讀欄，每則前綴 `[通路/月份]`；超過 2 則收合為「＋N 則」，點開看全部備註、填寫人與日期（第 7 頁）。
3. 原備註欄改名「生管備註（修改原因）」，維持選填（第 7 頁）。
4. 生產表單備註帶入業務備註（第 3、13 頁）。
5. 庫存銷量預估量整合表單帶入業務備註（第 3 頁、第 20 頁第 8 項）。

### 現況（2026-12-07 盤點）

- `sales_forecast.remark`、`gift_sales_forecast.remark` 已存在；Excel 上傳第 7 欄寫入 remark（`ExcelParserService.COL_REMARK = 6`）。
- 沒有任何欄位記錄備註的填寫人與日期；`updated_at` 改數量也會變，不能當備註日期。
- `CreateForecastRequest`／`UpdateForecastRequest` 沒有 remark；`AddItemDialog` 與列內編輯不能填備註。
- 生管表單（F126）看到的是「生管版本列（`form_v*`）上的備註」：關帳產生第 1 版時從業務最新版複製，之後由生管逐通路編輯後存入新版本；業務後續修改不會反映。
- 生產表單「備註」＝各月版本的修改原因（`FormSummaryResponse.versionRemark`）。
- 庫存銷量預估量整合表單完全沒有備註。
- 可沿用：`RemarkListModal.jsx`、`remarkUtils.js`（`remarkLabel` 產生 `[通路/M月]`）、`FormLogService` 以 user id 查姓名的做法。

## 使用者已確認的決策（2026-12-07）

- 生管備註採「每列各自的生管備註」（方案 A）：每個品項一格，編輯模式可填，選填 200 字；業務備註一律即時讀業務原始資料、唯讀。版本層級修改原因維持現狀（「本版修改原因」）。
- 範本格式本次不改（單月 7 欄、備註為最後一欄）；v4 的 4 組「箱數＋備註」共用範本屬 R2。
- 重新上傳即為新的一筆：新版本中每則備註的填寫人／日期為本次上傳者與時間，即使文字未變。
- Excel 上傳不加 200 字限制（僅新增／編輯視窗限制）。

## 1. 資料（Flyway V39）

`V39__remark_author_and_planner_remark.sql`：

```sql
ALTER TABLE sales_forecast
    ADD COLUMN remark_by BIGINT NULL AFTER remark,
    ADD COLUMN remark_at DATETIME NULL AFTER remark_by;
ALTER TABLE gift_sales_forecast
    ADD COLUMN remark_by BIGINT NULL AFTER remark,
    ADD COLUMN remark_at DATETIME NULL AFTER remark_by;

CREATE TABLE sales_forecast_planner_remark (
    id          INT           NOT NULL AUTO_INCREMENT,
    month       VARCHAR(7)    NOT NULL,
    version_no  INT           NOT NULL,
    product_code VARCHAR(50)  NOT NULL,
    remark      VARCHAR(200)  NOT NULL,
    created_at  DATETIME      NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_planner_remark (month, version_no, product_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

- `remark_by` 存 user id（與 `sales_forecast_form_log.operator_id` 一致），顯示時查 `users.full_name`，無則 `username`。
- `remark_at` 為台灣時間（沿用注入的 `Clock`）。
- 生管備註另開表：生管版本列依通路分列存放，「每個品項一格」放進通路列會重複且難維護。空白生管備註不存列。

## 2. 業務備註寫入

- Excel 上傳（`SalesForecastUploadService`、`GiftSalesForecastUploadService`）：remark 非空白的列寫 `remark_by = 上傳者 userId`、`remark_at = now`；空白則兩者為 null。
- 新增（`createForecast`）：`CreateForecastRequest.remark`，`@Size(max = 200, message = "remark must be at most 200 characters")`；非空白時同上寫入填寫人與時間。
- 編輯（`updateForecast`）：`UpdateForecastRequest.remark`，同樣 200 字限制。語意：
  - `null`：不變更備註（只改數量的呼叫不會洗掉備註）。
  - 空字串（trim 後為空）：清除備註，`remark_by`／`remark_at` 設 null。
  - 其他值：trim 後與原備註不同才更新 remark、`remark_by`、`remark_at`；相同則不動填寫人與時間。
- 銷售預估與禮品預估兩邊都做。
- 生管版本列（`form_v*`）不經過這些路徑，維持既有保護。
- 前端：`AddItemDialog.jsx` 加選填「備註」（`maxLength=200`，顯示字數）；`ForecastUploadPage.jsx`、`GiftForecastUploadPage.jsx` 列內編輯時備註格同時變輸入框（`maxLength=200`），「儲存」或 Enter 一次送出 `{ quantity, remark }`。

## 3. 業務備註讀取（共用）

新增 `BusinessRemarkService`：

- `Map<String, List<ChannelRemarkDTO>> collect(String month)`：鍵為品號；取該月每個通路「最新業務版本」（排除 `form_v%`，沿用 `FormSummaryService.collectBusinessLatest` 的取版本方式，抽出共用）的銷售與禮品列中，remark 非空白者。
- 每則 `ChannelRemarkDTO` 增加欄位 `author`（姓名）與 `at`（`LocalDateTime`）；同一通路銷售與禮品各自成一則（不再以「；」串接，因為填寫人與日期可能不同）。
- 排序：依通路清單（`ChannelProperties`）順序，同通路銷售在前、禮品在後。
- 姓名以一次查詢批次取得（`UserRepository.findAllById`）。

## 4. 生管表單（銷售預估量表單）

- 後端 `FormSummaryRowDTO`：
  - `remarks`：改為業務備註，來源一律 `BusinessRemarkService.collect(month)`（不論查哪個版本）。
  - 新增 `planner_remark`（String）：該版本此品號的生管備註。
- `FormSummaryService`：
  - `createFormVersion1Snapshot`、補登合併寫入版本列時，`remark` 不再複製業務備註（寫 null）。
  - `saveFormSummaryVersion`：`SaveFormSummaryVersionRequest.FormSummaryRowEditDTO` 以 `planner_remark`（`@Size(max = 200)`）取代 `remarks`；新版本的生管版本列 remark 寫 null；非空白的 `planner_remark` 寫入 `sales_forecast_planner_remark`（新版本號）。
  - 補登結束合併成新版本時，複製上一版全部生管備註到新版本號。
  - 讀取版本時帶出該版本的生管備註。
- 前端 `ForecastListPage.jsx`：
  - 「業務備註（自動帶入）」唯讀欄：用共用元件 `RemarkCell` 顯示。
  - 「生管備註（修改原因）」欄：唯讀模式顯示文字（無則 `-`）；編輯模式為輸入框（`maxLength=200`）。
  - 移除 F126 的「生管於編輯模式逐則編輯各通路業務備註」。
  - 「本版修改原因」區塊與儲存對話框維持現狀。
  - 匯出：業務備註欄（`remarksToText`，換行分隔）＋生管備註欄。

## 5. 生產表單

- `ProductionFormRowDTO` 新增 `sales_remarks: List<ChannelRemarkDTO>`；`ProductionFormService.getProductionFormByMonthRange` 逐月呼叫 `BusinessRemarkService.collect(month)` 依品號累加，排序先月份、再通路。
- 既有 `remarks`（版本修改原因）不變。
- 前端 `ProductionPlanPage.jsx`：新增「業務備註」欄（`RemarkCell`），原「備註」欄改名「生管備註」；CSV 加「業務備註」欄。

## 6. 庫存銷量預估量整合表單

- `InventoryIntegrationDTO` 新增 `sales_remarks: List<ChannelRemarkDTO>`，查詢時由 `BusinessRemarkService.collect(month)` 依品號帶入（不存資料庫）。
- 前端 `pages/inventory/InventoryIntegrationPage.jsx` 新增唯讀「業務備註」欄（`RemarkCell`）。

## 7. 共用前端元件

- `frontend/src/components/remark/RemarkCell.jsx`：輸入 `remarks`；無備註顯示 `-`；直接顯示前 2 則 `[通路/M月] 內容`；超過 2 則顯示按鈕「＋N 則」，點擊開啟 `RemarkListModal`。
- `RemarkListModal.jsx`、`remarkUtils.js` 移到 `frontend/src/components/remark/`（三個畫面跨目錄共用）；彈窗每則加顯示填寫人與日期（`王小明 12/08`），唯讀。

## 錯誤處理

- 備註超過 200 字：新增／編輯 API 與生管儲存回 400，訊息分別為 `remark must be at most 200 characters`、`planner_remark must be at most 200 characters`；前端 Toast 顯示後端訊息。
- `remark_by` 對應的使用者已刪除：姓名顯示 `-`。

## 驗收

1. 業務於新增視窗填備註，結果表顯示；生管表單業務備註欄出現 `[通路/M月] 內容`，彈窗顯示該業務姓名與日期。
2. 列內編輯同時改數量與備註；只送 `{ quantity }` 時備註不變；送空字串清除備註。
3. API 送 201 字備註回 400；Excel 上傳超過 200 字備註仍成功。
4. 同品號 3 個通路有備註：生管表單直接顯示 2 則＋「＋1 則」，點開列出 3 則含填寫人與日期。
5. 生管於編輯模式填生管備註並儲存為新版本；新版本顯示該備註，切回前一版顯示前一版的生管備註；業務備註欄不受影響、不可編輯。
6. 補登期間業務修改備註，生管表單業務備註即時反映；補登結束合併的新版本沿用上一版生管備註。
7. 生產表單查 2 個月：業務備註依「先月份、再通路」排序並可收合；「生管備註」欄內容與改版前「備註」相同；CSV 有業務備註欄。
8. 庫存銷量預估量整合表單顯示業務備註欄。
9. 後端、前端測試與基線相比無新增失敗；改動檔案 ESLint 無新增 error。

## 不在範圍

- R2 檔期與 4 組「箱數＋備註」共用範本（R2 上傳解析將沿用本次的備註寫入邏輯）。
- 重新上傳時比對備註文字以沿用舊填寫人（已決定不做）。
- 版本差異視窗（`getVersionDiff`）只比數量，不比備註。
- 年度模式 `ProductionFormService.getProductionForm(year)`（前端未使用）。
