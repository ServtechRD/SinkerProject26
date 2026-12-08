# R2-A 檔期設定 — 設計文件

- 日期：2026-12-07
- 任務：F131-forecast-period（分支 `feat/F131-forecast-period`，自 `dev` 建立）
- 需求來源：`成偉_銷售預估平台_第一階段調整_需求確認_20261201_v4.pdf` 第 3、9、11、17、19、20 頁
- 後續：R2-B（F132，共用範本與上傳）依賴本任務提供「期間 → 涵蓋月份」

## 背景

v4 R2：生管在「銷售預估量-表單設定」開立檔期，設定涵蓋月份（可跨年、上限 4 個月）與一個共用截止時間；檔期內月份不再另開單月表單；同一月份只屬於一張表單（第 9 頁「已確認」、第 11 頁列表下方說明、第 20 頁第 3 項）。

### 現況（2026-12-07 盤點）

- `sales_forecast_config` 每月一列（`month` UNIQUE、`auto_close_at`、`is_closed`、`closed_at`），銷售與禮品共用；一次只能建一個月（`SalesForecastConfigService.createMonth`）。
- 截止、補登、異動紀錄、生管版本快照全部以 month（＋channel）為鍵：`AutoCloseScheduler`→`autoCloseDue`、`ForecastEditGuard`、`ReopenService`、`sales_forecast_reopen_window`、`sales_forecast_form_log`、`FormSummaryService.createFormVersion1Snapshot`。
- 前端：`ForecastConfigPage.jsx`（列表、「新增填寫月份」）、`CreateMonthsDialog.jsx`、`EditConfigDialog.jsx`、`ForecastConfigDetailPage.jsx`（通路狀態、開放補登、異動紀錄）、`ReopenDialog.jsx`。

## 使用者已確認的決策（2026-12-07）

1. 資料：新增檔期表，每月仍保留各自的 `sales_forecast_config`（帶 `period_id`），現有單月機制不改（方案 A）。
2. 檔期在設定頁與明細頁當成「一張表單」管理：一列一個檔期，結束、截止、補登、明細都以檔期為單位（方案 A）。
3. 「適用表單」不做勾選：檔期一律同時適用銷售與禮品（沿用兩者共用設定）；彈窗顯示兩項固定勾選、不可修改。

## 1. 資料（Flyway V40）

`V40__create_sales_forecast_period.sql`：

```sql
CREATE TABLE sales_forecast_period (
    id            INT          NOT NULL AUTO_INCREMENT,
    name          VARCHAR(50)  NOT NULL,
    start_month   VARCHAR(7)   NOT NULL,
    end_month     VARCHAR(7)   NOT NULL,
    auto_close_at DATETIME     NOT NULL,
    is_closed     BOOLEAN      NOT NULL DEFAULT FALSE,
    closed_at     DATETIME     NULL,
    created_at    DATETIME     NOT NULL,
    updated_at    DATETIME     NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_period_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE sales_forecast_config
    ADD COLUMN period_id INT NULL AFTER month,
    ADD CONSTRAINT fk_config_period FOREIGN KEY (period_id) REFERENCES sales_forecast_period (id);
```

- 月份格式沿用 `YYYYMM`；時間為台灣時間（注入的 `Clock`）。
- 「月份是否已存在」由 `sales_forecast_config.month` UNIQUE 保證；檔期的所有月份在 config 中各一列。

## 2. 規則

- 建立檔期：
  - 名稱必填、不可重複（400：`檔期名稱已存在`）。
  - 起訖月份 `YYYYMM`，起 ≤ 迄，可跨年，最多 4 個月（沿用 `MonthRangeUtil.validateMonthRange`／`listMonthsInRange`）。
  - 涵蓋月份中任一月已存在 config（單月或其他檔期）→ 400，訊息列出衝突月份，例：`2027/04 已存在表單，無法建立檔期`。
  - 截止時間必填。
  - 同一交易內：建立 period，並為每月建立 config（`period_id`、`auto_close_at` 同檔期、`is_closed=false`）。
- 新增單月：該月已屬於檔期 → 400：`2027/04 已屬於檔期「2027 CNY」，不可另開單月表單`（現有 UNIQUE 也會擋，但改為明確訊息）。
- 編輯檔期：可改名稱、截止時間（同步寫入所有成員月 config）、手動結束（整個檔期，不可還原）。月份範圍建立後不可改；不提供刪除（與單月一致）。
- 成員月 config 不可單獨編輯：`PUT /config/{id}` 對 `period_id` 非 null 的 config 回 400：`此月份屬於檔期，請編輯檔期`。
- 結束（手動或自動）：period `is_closed=true`、`closed_at`；每個成員月沿用現有單月結束流程（寫 `MANUAL_CLOSE`／`AUTO_CLOSE` 紀錄、建立生管第 1 版）。
- 自動截止：`AutoCloseScheduler` 在既有單月處理外，處理到期且未結束的 period（成員月一起結束）；單月處理排除 `period_id` 非 null 的 config（避免重複處理）。
- 業務上傳／編輯：照舊檢查單月 config（成員月狀態永遠同步，`ForecastEditGuard` 不改）。

## 3. 補登與明細頁（檔期為一張表單）

- 新端點，權限比照現有單月對應端點：
  - `POST /api/sales-forecast/period`（建立）、`GET /api/sales-forecast/period`（列表，供第 4 節設定頁組合單月與檔期）、`PUT /api/sales-forecast/period/{id}`（名稱、截止時間、結束）。
  - `GET /api/sales-forecast/period/{id}/detail`、`GET /api/sales-forecast/period/{id}/logs`。
  - `POST /api/sales-forecast/period/{id}/reopen`、`POST /api/sales-forecast/period/{id}/reopen/end`（body：channel）。
- 開放補登：對每個成員月呼叫 `ReopenService` 既有單月邏輯（同一交易）；期限、原因、通路皆相同。任何一月不符規則（例如該月無生管版本、通路已在補登中）→ 整批失敗。
- 提前結束：對每個成員月結束該通路的補登期間；到期由既有排程逐月處理（每月各自合併成新生管版本）。
- 明細：
  - 通路狀態：每通路一列；業務最後上傳時間取各月最新；補登狀態取成員月（同步）；生管修正次數取各月加總。
  - 異動紀錄：列出所有成員月紀錄，依時間排序，每筆加上月份欄。

## 4. 畫面

- `ForecastConfigPage.jsx` 列表：
  - 資料來源：`GET /api/sales-forecast/config` 回應新增 `periodId`；另以 `GET /api/sales-forecast/period` 取檔期。前端組合為「單月列（`periodId` 為 null 的 config）＋檔期列」，依起始月份倒序。
  - 欄位：類型（`月份`／`檔期` badge）、表單名稱（單月為月份、檔期為名稱）、涵蓋月份（單月為該月；檔期 `2026/11 – 2027/02`）、截止時間、結束狀態（含「補登中 N 通路」）、編輯。
  - 屬於檔期的月份不另列。
  - 列表下方說明：「檔期內的月份不再另開單月表單；同一月份僅能屬於一張表單（單月或檔期）。」
- 「新增檔期」按鈕，與「新增填寫月份」並列；`CreatePeriodDialog.jsx`：
  - 欄位：*檔期名稱、*起始月份、*結束月份（`type="month"`）、即時提示「涵蓋 N 個月（上限 4 個月）：2026/11、2026/12、…」、*自動結束新增設定時間、適用表單（兩項固定勾選、disabled）。
  - 前端先擋：起 > 迄、超過 4 個月；後端錯誤以 Toast 顯示。
- `EditPeriodDialog.jsx`：名稱、截止時間、結束新增開關（只能開不能關，沿用 `EditConfigDialog` 的確認流程）；月份範圍唯讀。
- 檔期明細頁：沿用 `ForecastConfigDetailPage.jsx` 版面，路由區分單月／檔期（例：`/sales-forecast/config/:id` 與 `/sales-forecast/period/:id`），API 依類型切換；異動紀錄多一欄「月份」。`ReopenDialog` 沿用，送出改打檔期端點。

## 錯誤處理

- 規則違反丟 `IllegalArgumentException`（中文訊息）→ 400；找不到檔期 → 404；權限不足 → 403。

## 驗收

1. 建立檔期「2027 CNY」202611–202702、截止 2026/10/31 00:00：建立 1 筆 period 與 4 筆 config（`period_id` 相同、截止相同）。
2. 5 個月、起 > 迄、名稱重複、與既有單月或其他檔期月份重疊 → 400 並有明確訊息；不建立任何資料。
3. 新增單月 202612（屬於檔期）→ 400 `已屬於檔期「2027 CNY」`。
4. 編輯檔期截止時間：4 個成員月 `auto_close_at` 同步；直接編輯成員月 config → 400。
5. 截止時間到：period 與 4 個月皆結束，各月有 `AUTO_CLOSE` 紀錄與生管第 1 版；手動結束同理（`MANUAL_CLOSE`）。
6. 檔期開放補登「全聯」：4 個月各有全聯補登期間；全聯業務可上傳這 4 個月；提前結束後 4 個月各合併成新生管版本。
7. 檔期明細頁：通路狀態一張表、異動紀錄含月份欄。
8. 設定頁列表：單月與檔期並列，檔期一列，成員月不另列；類型、表單名稱、涵蓋月份正確。
9. 後端、前端測試與基線相比無新增失敗；改動檔案 ESLint 無新增 error。

## 不在範圍

- 共用範本、上傳拆單月、業務端預估期間查詢（R2-B／F132）。
- 檔期刪除、修改月份範圍。
- 「適用表單」個別勾選（銷售或禮品單獨開放）。
