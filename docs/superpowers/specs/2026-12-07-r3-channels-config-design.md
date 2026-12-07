# R3 通路改為 14 個（設定檔＋API）— 設計文件

- 日期：2026-12-07
- 任務：F130-channels-config（分支 `feat/F130-channels-config`，自 `dev` 建立）
- 需求來源：`成偉_銷售預估平台_第一階段調整_需求確認_20261201_v4.pdf` 第 2、3、15、20 頁

## 背景

v4 R3：取消通路管理畫面與維護權限；通路改為 14 個，依成偉提供的順序排列；之後通路新增或更名由科智報價處理（PDF 第 15 頁）。系統尚未上線，更名後一律用新名稱、不保留舊名稱（第 20 頁第 2 項）。

現況：12 個舊通路名稱寫死在 7 個後端 service、`IntegrationRowDTO` 的 12 個固定欄位、5 個前端頁面，以及約 30 個測試／e2e／腳本檔；資料庫有 8 張表以名稱字串存通路。

## 14 個通路（順序即顯示順序）

| # | 通路 | 由來 |
|---|---|---|
| 1 | 經銷 | 原「市面經銷」更名 |
| 2 | 康達盛通 | 原「家樂福」更名 |
| 3 | 愛買 | |
| 4 | 楓康 | |
| 5 | 美廉社 | 原「美聯社」名稱更正 |
| 6 | 康是美 | |
| 7 | 全聯 | 由「PX + 大全聯」拆出 |
| 8 | 大全聯 | 由「PX + 大全聯」拆出 |
| 9 | 電商 | |
| 10 | 7-11 | |
| 11 | 全家 | |
| 12 | 萊爾富 | 由「Ok+萊爾富」拆出 |
| 13 | OK便利 | 由「Ok+萊爾富」拆出 |
| 14 | 好市多 | |

## 1. 通路清單來源

- `backend/src/main/resources/application.yml` 新增：
  ```yaml
  app:
    channels:
      - 經銷
      - 康達盛通
      - 愛買
      - 楓康
      - 美廉社
      - 康是美
      - 全聯
      - 大全聯
      - 電商
      - 7-11
      - 全家
      - 萊爾富
      - OK便利
      - 好市多
  ```
- 新增 `com.sinker.app.config.ChannelProperties`（`@ConfigurationProperties(prefix = "app")`，欄位 `List<String> channels`）。啟動時驗證：清單不可為空、名稱不可重複、不可有空白名稱；違反時丟例外讓應用程式啟動失敗。提供 `List<String> getChannels()`（不可變）與 `boolean isValid(String channel)`。
- 新增 `GET /api/channels`（`ChannelController`），`@PreAuthorize("isAuthenticated()")`，回傳 `["經銷", "康達盛通", ...]`。
- 以下寫死的清單全部改為注入 `ChannelProperties`：
  - `FormSummaryService.CHANNEL_ORDER`（被 `ReopenService`、`ForecastFormDetailService` 等引用，改為透過 `ChannelProperties` 取得）
  - `ProductionFormService.CHANNEL_ORDER`
  - `SalesForecastService.FORM_SUMMARY_CHANNEL_ORDER` 及其他通路常數
  - `SalesForecastUploadService`、`GiftSalesForecastUploadService` 的允許通路清單
  - `UserService` 的允許通路清單
  - `ForecastIntegrationService` 的通路對欄位對照表
- 上傳、補登、使用者通路歸屬的通路驗證一律比對 `ChannelProperties`。
- 部署時要覆蓋清單，用外掛的 `application.yml`（Spring 原生支援），不另做機制。

## 2. 銷售預估量整合頁改為動態欄位

- `IntegrationRowDTO`：移除 `qtyPx`、`qtyCarrefour` 等 12 個固定欄位，改為 `Map<String, BigDecimal> channelQuantities`（`LinkedHashMap`，鍵依設定檔順序，14 個通路皆有值、無資料為 0）。`originalSubtotal`、`difference`、`remarks` 等其他欄位不變。
- `ForecastIntegrationService`：依通路名稱累加到 `channelQuantities`，不再用名稱對欄位名的對照表。
- `ForecastIntegrationPage.jsx`：表頭與數值依 `getChannels()` 的順序動態產生，取值為 `item.channelQuantities[channel]`（專案 JSON 為 Jackson 預設 camelCase，與 `item.warehouseLocation` 等既有欄位一致）。
- 既有缺陷（本次順帶修正）：前端現在以拼音鍵名（`item.pxDaQuanLian`、`item.jiaLeFu`…）取值，後端實際回傳 `qtyPx`、`qtyCarrefour`…，兩邊對不上，通路欄位一律顯示 `0.00`。改為 `channelQuantities` 後兩邊一致。

## 3. 前端

- 新增 `frontend/src/api/channels.js`：`getChannels()` 呼叫 `GET /api/channels`，結果以模組層級變數快取同一個 Promise，失敗時清除快取以便重試。
- 以下頁面移除寫死的通路陣列，改用 `getChannels()`：
  - `pages/sales-forecast/ForecastUploadPage.jsx`
  - `pages/sales-forecast/GiftForecastUploadPage.jsx`
  - `pages/sales-forecast/ForecastIntegrationPage.jsx`
  - `pages/users/UserCreatePage.jsx`
  - `pages/users/UserEditPage.jsx`
- 載入通路失敗時以 Toast 顯示錯誤（沿用專案錯誤處理慣例）。
- 生管表單（`ForecastListPage`）與生產表單（`ProductionPlanPage`）的通路順序本來就由後端回傳，不改前端。

## 4. 資料庫遷移 `V37__channels_v4.sql`

1. 清空預估相關資料（皆為測試資料，使用者已確認）：
   `sales_forecast`、`sales_forecast_version_reason`、`gift_sales_forecast`、`gift_sales_forecast_version_reason`、`sales_forecast_form_version`、`sales_forecast_reopen_window`、`sales_forecast_form_log`、`production_plan`。
2. 轉換 `sales_channels_users`（唯一鍵 `(user_id, channel)`，用 `INSERT IGNORE` 避免重複）：
   - 拆分：擁有「PX + 大全聯」者新增「全聯」「大全聯」；擁有「Ok+萊爾富」者新增「萊爾富」「OK便利」。
   - 更名：擁有「家樂福」者新增「康達盛通」；「市面經銷」→「經銷」；「美聯社」→「美廉社」。
   - 刪除所有舊名稱列（「PX + 大全聯」「Ok+萊爾富」「家樂福」「市面經銷」「美聯社」）。
3. 不動：`sales_forecast_config`、`product`、`users`、`roles`、`permissions`、`role_permissions`、物料／採購／ERP／生產排程等表。

注意：此遷移在每個環境只執行一次，包含正式環境。使用者已確認目前所有預估資料皆為測試資料。**部署前先備份資料庫。**

追加 `V38__clear_inventory_sales_forecast.sql`（最終審查發現，使用者 2026-12-07 同意）：`inventory_sales_forecast` 的預估量／銷量由舊預估算出，V37 清空預估後一併清空，避免生產表單讀到對不上的舊數字。`production_form`（年度緩衝量）不依賴預估版本，不清。

## 5. 測試、e2e 與腳本

- 測試、e2e fixtures、`scripts/generate_upload_excels.py`、`scripts/gen-test-excels.sh` 中的舊通路名稱改為新名稱（舊名稱會被驗證拒絕）。
- 需要通路清單的單元測試以 `new ChannelProperties(...)` 或測試用設定注入，不 mock 整個清單來源。

## 驗收

- `GET /api/channels` 依上表順序回傳 14 個通路；未登入回 401。
- `application.yml` 的 `app.channels` 為空或有重複時，應用程式啟動失敗。
- 上傳頁、禮品上傳頁的通路下拉、使用者新增／編輯頁的通路勾選清單，皆為 14 個且依上表順序。
- 生管表單（銷售預估量表單）與生產表單的通路欄位為 14 個且依上表順序。
- 銷售預估量整合頁的通路欄位為 14 個且依上表順序，數值與該通路上傳量一致（不再一律顯示 0.00）。
- 以舊名稱（例如「家樂福」）上傳或開放補登，回 400。
- 遷移後：預估相關 8 張表為空；`sales` 帳號擁有 14 個通路；原擁有「PX + 大全聯」的帳號擁有「全聯」「大全聯」；資料庫中不再有任何舊通路名稱。
- 後端、前端測試與基線相比無新增失敗；改動檔案 ESLint 無新增 error。

## 不在範圍

- R1 備註、R2 檔期。
- 通路管理畫面與維護權限（v4 取消）。
- 通路代碼化（以代碼取代名稱存資料庫）：v4 改名由科智報價、需配合遷移，名稱字串足夠。
- 銷售預估量整合頁「匯出 Excel」：前端呼叫 `GET /api/sales-forecast/integration/export`，但後端沒有此端點（既有缺陷，與通路無關），另案處理。
