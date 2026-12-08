# Excel 上傳欄位規格文件

## 文件目的

本文件詳細描述 SinkerProject26 專案中兩個 Excel 上傳功能的欄位規格、驗證規則及錯誤處理方式。此規格基於實際的 backend parser 實作，確保測試數據與系統要求完全一致。

**最後更新日期**: 2026-12-08

---

## 1. 預測上傳 (Sales Forecast Upload)

預測上傳與下載範本共用同一份新版範本格式；單月與檔期（多月）皆使用同一格式，期間內各月在同一交易寫入。

### 1.1 API Endpoint

**上傳**: `POST /api/sales-forecast/upload`（禮品：`POST /api/gift-sales-forecast/upload`）

**請求參數**:
- `file` (MultipartFile, 必填) - Excel 檔案 (.xlsx 格式)
- `periodRef` (String, 必填) - 預估期間，單月 `M:YYYYMM`（例: `M:202603`）、檔期 `P:{檔期 id}`（例: `P:12`）；其他格式回 400 `預估期間格式錯誤`
- `channel` (String, 必填) - 銷售通路

**範本下載**: `GET /api/sales-forecast/template?channel=&periodRef=`（禮品：`GET /api/gift-sales-forecast/template?channel=&periodRef=`）

**有效通路清單** (共 12 個):
- 家樂福
- 大潤發
- 愛買
- 全聯
- 頂好
- 美廉社
- 7-11
- 全家
- 萊爾富
- OK
- 電商
- 其他

### 1.2 Excel 範本規格

| 列 | 內容 |
|----|------|
| 第 1 列 | A 欄 `通路：{channel}` |
| 第 2 列 | A 欄 `預估期間：{label}`（單月 `YYYY-MM（單月）`；檔期 `[檔期] {name}（YYYY/MM–YYYY/MM）`） |
| 第 3 列 | 表頭（共 11 欄） |
| 第 4 列起 | 資料列 |

**表頭（共 11 欄）**:

| 欄 | 表頭 |
|----|------|
| 1 | `品號` |
| 2 | `品名` |
| 3–10 | 第 i 組（i=1..4）：`YYYY/MM 箱數`、`YYYY/MM 備註`；期間不足 4 個月的不適用組為 `（不適用）箱數`、`（不適用）備註`（表頭與資料列灰底） |
| 11 | `合計箱數` |

**重要規則**:
- ✅ **檔案格式**: 僅接受 `.xlsx` 格式，且須為新版範本（可從「下載上傳範本」取得）
- ✅ **月份比對**: 範本內各組月份須與所選預估期間的月份一致
- ✅ **數量驗證**: 箱數須為數字且不可為負數
- ✅ **空行處理**: 自動跳過空行
- ✅ **同一交易**: 期間內各月同一交易寫入；任一月鎖定（非補登中）回 403（由 `ForecastEditGuard` 拋出）
- ✅ **品號**: 未知品號回 400，沿用既有訊息格式

### 1.3 範例數據行

**第 1–3 列（單月 2026/03）**:
```
通路：家樂福
預估期間：2026-03（單月）
品號 | 品名 | 2026/03 箱數 | 2026/03 備註 | （不適用）箱數 | （不適用）備註 | （不適用）箱數 | （不適用）備註 | （不適用）箱數 | （不適用）備註 | 合計箱數
```

**資料列**:
```
P001 | 可口可樂 | 125.50 | | | | | | | | 125.50
P002 | 雪碧 | 150.50 | 急單 | | | | | | | 150.50
```

### 1.4 錯誤情境與預期錯誤訊息

| 錯誤情境 | 預期錯誤訊息 (HTTP 400) |
|---------|-------------|
| 舊格式或表頭不符 | `請使用新版範本（可從「下載上傳範本」取得）` |
| 範本月份與所選期間不符 | `範本月份與所選預估期間不符` |
| 箱數為負數 | `第 {n} 列 {YYYY/MM} 箱數不可為負數`（n 為 Excel 列號） |
| 箱數非數字 | `第 {n} 列 {YYYY/MM} 箱數格式錯誤` |
| periodRef 格式錯誤 | `預估期間格式錯誤` |

**實作參考**: `/backend/src/main/java/com/sinker/app/service/ForecastTemplateParser.java`（解析）、`ForecastPeriodResolver.java`（periodRef 解析）、`SalesForecastUploadService.java`（寫入）

---

## 2. 週生產排程上傳 (Weekly Schedule Upload)

### 2.1 API Endpoint

**URL**: `POST /api/weekly-schedule/upload`

**請求參數**:
- `file` (MultipartFile, 必填) - Excel 檔案 (.xlsx 或 .xls 格式)
- `week_start` (String, 必填) - 週開始日期，格式 YYYY-MM-DD (例: "2026-03-02")，**必須是星期一**
- `factory` (String, 必填) - 工廠名稱

### 2.2 Excel 欄位規格

| 中文名稱 | 系統欄位名 | 資料型別 | 必填 | 長度限制 | 驗證規則 |
|---------|-----------|---------|------|---------|---------|
| 需求日期 | demand_date | DATE | ✅ | - | 必填，支援 Excel 日期或 YYYY-MM-DD 字串 |
| 品號 | product_code | VARCHAR | ✅ | 50 | 必填，不可空白 |
| 品名 | product_name | VARCHAR | ✅ | 200 | 必填，不可空白 |
| 庫位 | warehouse_location | VARCHAR | ✅ | 50 | 必填，不可空白 |
| 箱數小計 | quantity | DECIMAL(10,2) | ✅ | - | 必填，必須 >= 0 (可為 0) |

**重要規則**:
- ✅ **動態欄位順序**: 欄位順序不固定，系統透過中文 header 名稱檢測欄位位置
- ✅ **檔案格式**: 接受 `.xlsx` 或 `.xls` 格式
- ✅ **Header 行**: 必須有 header 行（第一行），包含所有必需的中文欄位名稱
- ✅ **所有欄位必填**: 與預測上傳不同，所有 5 個欄位均為必填
- ✅ **數量驗證**: quantity 必須 >= 0 (可以為 0，與預測上傳不同)
- ✅ **日期格式**: 支援 Excel 日期格式或 YYYY-MM-DD 字串
- ✅ **空行處理**: 自動跳過空行

### 2.3 範例數據行

**Header 行** (順序可變):
```
需求日期 | 品號 | 品名 | 庫位 | 箱數小計
```

**正常數據行**:
```
2026-03-02 | P001 | 可口可樂 | A區 | 100.50
2026-03-03 | P002 | 雪碧 | B區 | 0.00
```

**日期為 Excel 格式**:
```
45353 | P003 | 七喜 | C區 | 50.00
(Excel 會自動將日期儲存為數值格式)
```

### 2.4 錯誤情境與預期錯誤訊息

| 錯誤情境 | Excel 內容 | 預期錯誤訊息 |
|---------|-----------|-------------|
| 缺失需求日期 | 需求日期欄位為空 | `Row X: 需求日期 is required` |
| 缺失品號 | 品號欄位為空 | `Row X: 品號 is required` |
| 缺失品名 | 品名欄位為空 | `Row X: 品名 is required` |
| 缺失庫位 | 庫位欄位為空 | `Row X: 庫位 is required` |
| 缺失數量 | 箱數小計欄位為空 | `Row X: 箱數小計 is required` |
| 數量為負數 | 箱數小計 = -10 | `Row X: 箱數小計 must be >= 0` |
| 無效日期格式 | 需求日期 = "abc" | `Row X: 需求日期 invalid format` |
| 檔案格式錯誤 | .csv, .txt 等 | `Invalid file format. Only .xlsx and .xls files are accepted` |
| 缺失必需欄位 | header 缺少必需欄位 | `Excel file missing required columns: [欄位名稱]` |
| 空檔案 | 僅有 header 無數據 | `Excel file has no data rows (only header or empty)` |

**實作參考**: `/backend/src/main/java/com/sinker/app/service/WeeklyScheduleExcelParser.java` (lines 24-36, 174-252)

---

## 3. 對應關係總結

### 3.1 Entity 對應表

| 功能 | Entity 類別 | 資料表名稱 |
|------|-----------|-----------|
| 預測上傳 | `com.sinker.app.entity.SalesForecast` | `sales_forecast` |
| 週生產排程 | `com.sinker.app.entity.WeeklySchedule` | `production_weekly_schedule` |

### 3.2 Controller 對應表

| 功能 | Controller 類別 | Endpoint |
|------|----------------|----------|
| 預測上傳 | `com.sinker.app.controller.SalesForecastUploadController` | `POST /api/sales-forecast/upload` |
| 週生產排程 | `com.sinker.app.controller.WeeklyScheduleController` | `POST /api/weekly-schedule/upload` |

### 3.3 Parser 對應表

| 功能 | Parser 類別 | 欄位檢測方式 |
|------|------------|-------------|
| 預測上傳 | `com.sinker.app.service.ForecastTemplateParser` | 固定 11 欄新版範本（第 3 列表頭、第 4 列起資料） |
| 週生產排程 | `com.sinker.app.service.WeeklyScheduleExcelParser` | 動態檢測 (透過中文 header 名稱匹配) |

---

## 4. 測試建議

### 4.1 正常情境測試
- ✅ 上傳包含所有必填欄位的正常檔案
- ✅ 上傳僅填寫必填欄位的檔案（預測上傳適用）
- ✅ 上傳包含 0 數量的檔案（週排程適用）

### 4.2 驗證錯誤測試
- ❌ 缺失必填欄位
- ❌ 數量為負數或零（預測）/ 數量為負數（週排程）
- ❌ 無效的資料型別
- ❌ 檔案格式錯誤

### 4.3 效能測試
- 📊 上傳大檔案 (5000+ 行)
- 📊 上傳包含重複資料的檔案

### 4.4 邊界測試
- 🔍 超過欄位長度限制的字串
- 🔍 極大或極小的數值
- 🔍 特殊字元處理

---

## 5. 更新歷史

| 日期 | 版本 | 變更內容 | 作者 |
|------|------|---------|------|
| 2026-02-25 | 1.0 | 初始版本，完整規格文件 | Claude |
| 2026-12-08 | 1.1 | 預測上傳改為新版共用範本（periodRef、11 欄範本、範本下載） | F132 |

---

**注意**: 本文件基於實際 backend 程式碼生成，請在修改 parser 邏輯後同步更新此文件。
