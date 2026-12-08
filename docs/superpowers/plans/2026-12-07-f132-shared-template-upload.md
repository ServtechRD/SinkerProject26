# F132 共用範本、上傳拆單月與預估期間查詢（R2-B）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 單月與檔期共用一個上傳範本（品號、品名＋4 組「箱數＋備註」）；上傳拆成單月寫入既有資料表；業務端「預估期間」可關鍵字查詢，檔期顯示多月表格並可直接編輯。

**Architecture:** 以 `periodRef`（`M:YYYYMM` 單月、`P:{id}` 檔期）表示預估期間，`ForecastPeriodResolver` 解析成月份清單。新 `ForecastTemplateParser` 解析新範本；上傳服務對期間內每月沿用既有單月寫入（同一交易）。`PeriodGridService` 組出「品項 × 各月最新業務資料」供檔期畫面與範本預填使用。前端以共用元件 `PeriodSelect`、`PeriodForecastGrid`、`PeriodItemDialog` 套到銷售與禮品兩頁。

**Tech Stack:** Spring Boot 3.2 / Apache POI 5.2.5 / JUnit 5 + Mockito 5 + TestContainers；React 19 / Vitest + RTL；MariaDB。

**設計文件:** `docs/superpowers/specs/2026-12-07-r2b-shared-template-upload-design.md`；任務規格 `spec/feat/F132-shared-template-upload/`。

**與設計文件的差異（刻意簡化，待使用者確認）:**
1. 檔期表格不顯示 F129 的「生管最新版數量」欄（需逐月逐品項取生管版本，成本高）；截止／補登提示與按鈕反灰照做。單月畫面維持顯示。
2. 上傳回應沿用既有 `UploadResponse`，新增 `months` 清單與合計 `rowsProcessed`，不做「每月各自筆數」的結構。

**前置條件:** F131 已合併進 `dev`。本計畫依賴 F131 的介面：`SalesForecastPeriod`（`id, name, startMonth, endMonth, autoCloseAt, isClosed, …`）、`SalesForecastPeriodRepository`（`findAllByOrderByStartMonthDesc()`）、`SalesForecastConfig.getPeriodId()`、`SalesForecastConfigRepository.findByPeriodIdOrderByMonthAsc(Integer)`。分支 `feat/F132-shared-template-upload` 自 F131 合併後的 `dev` 建立。開工前以 `grep` 確認上述名稱存在；若 F131 實作後名稱不同，以實際為準並在報告說明。

## Global Constraints

- `periodRef` 格式：單月 `M:YYYYMM`、檔期 `P:{periodId}`；其他格式 → 400 `預估期間格式錯誤`。
- 選項 label 逐字格式：檔期 `[檔期] {name}（YYYY/MM–YYYY/MM）`；單月 `YYYY-MM（單月）`。只列非檔期成員的單月。
- 範本：
  - 第 1 列 A 欄 `通路：{channel}`；第 2 列 A 欄 `預估期間：{label}`；第 3 列表頭；第 4 列起資料。
  - 表頭逐字：`品號`、`品名`，第 i 組（i=1..4）`YYYY/MM 箱數`、`YYYY/MM 備註`；不適用組 `（不適用）箱數`、`（不適用）備註`；最後 `合計箱數`。共 11 欄。
  - 不適用組欄位灰底（表頭與資料列）。
- 解析錯誤訊息逐字（400）：
  - 舊格式或表頭不符：`請使用新版範本（可從「下載上傳範本」取得）`
  - 月份不符：`範本月份與所選預估期間不符`
  - 負數：`第 {n} 列 {YYYY/MM} 箱數不可為負數`（n 為 Excel 列號）
  - 箱數非數字：`第 {n} 列 {YYYY/MM} 箱數格式錯誤`
- 上傳：期間內各月同一交易；任一月鎖定（非補登中）→ 403 由既有 `ForecastEditGuard` 拋出；未知品號 → 400 沿用既有訊息格式。
- 業務端只接受新範本；移除前端只含表頭的 CSV 範本按鈕（`downloadDefaultForecastTemplate` 與禮品對應）。
- 單月畫面功能（版本下拉、列內編輯、新增項目、版本複製、差異）不得改變行為，只改範本下載與上傳參數。
- 回覆、程式註解一律繁體中文；commit 訊息不加任何 Claude 署名或 `Co-Authored-By`。
- 不得 commit 到 `main`／`claude/intergration`／`dev`；不得 force push；本計畫不 push。
- `git add` 只加本任務列出的檔案；工作區既有的 `docker-compose.yml`、`Makefile` 改動與未追蹤檔絕不加入、不 stash、不還原。
- 不新增 Flyway 遷移（本任務不需要）。
- 執行環境：專案在 WSL。指令用 PowerShell 工具：`wsl -d Ubuntu-24.04 bash -c "cd ~/SinkerProject26 && <指令>"`；不要用 Bash 工具呼叫 wsl。複雜指令用 Write 寫到 `\\wsl.localhost\Ubuntu-24.04\home\stadmin\SinkerProject26\.superpowers\sdd\scripts\x.sh`，再 `wsl -d Ubuntu-24.04 bash -c "cd ~/SinkerProject26 && tr -d '\r' < .superpowers/sdd/scripts/x.sh > /tmp/x.sh && bash /tmp/x.sh < /dev/null"`（`< /dev/null` 必要）。
- 測試指令簡寫（`-p sinker_test`；開發環境不可 `down`）：
  - `BE_UNIT "<pattern>"` = `docker compose -p sinker_test -f docker-compose.test.yml build backend_unit && docker compose -p sinker_test -f docker-compose.test.yml run --rm --no-deps backend_unit sh ./gradlew test --tests "<pattern>"`
  - `BE_IT "<pattern>"` = 同上但**不加** `--no-deps`；跑完 `docker compose -p sinker_test -f docker-compose.test.yml down -v`
  - `FE_TEST <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx vitest run <files>`
  - `FE_LINT <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx eslint <files>`
- 測試結果以 `grep " > .* FAILED"` 或 JUnit XML 判斷。
- 既有失敗基線以 F131 完成時的數字為準（開工時先跑一次後端全套記錄類別與數量，寫入報告）；不得增加。前端全套全過；ESLint 改動檔不得新增 error（`git show HEAD:<path>` 比較）。

---

### Task 1: 預估期間解析與選項 API

**Files:**
- Create: `backend/src/main/java/com/sinker/app/service/ForecastPeriodResolver.java`
- Create: `backend/src/main/java/com/sinker/app/dto/forecast/PeriodOptionDTO.java`
- Create: `backend/src/test/java/com/sinker/app/service/ForecastPeriodResolverTest.java`
- Modify: `backend/src/main/java/com/sinker/app/controller/ForecastPeriodController.java`（F131 建立；加 `GET /options`）
- Modify: `backend/src/test/java/com/sinker/app/controller/ForecastPeriodControllerIntegrationTest.java`

**Interfaces:**
- Produces:
  - `ForecastPeriodResolver.Resolved` record：`String ref, String label, List<String> months`。
  - `ForecastPeriodResolver.resolve(String periodRef)` → `Resolved`；`M:` 需該月 config 存在且 `periodId == null`（否則 404 `ResourceNotFoundException`，屬檔期成員時 400 `此月份屬於檔期，請選擇檔期`）；`P:` 需檔期存在（404）。
  - `ForecastPeriodResolver.options()` → `List<PeriodOptionDTO>`（`ref, label, kind ("MONTH"|"PERIOD"), months`），依起始月份由新到舊。
  - `GET /api/sales-forecast/period/options`，`@PreAuthorize("hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own', 'sales_forecast.upload')")`。

- [ ] **Step 1: 寫失敗測試**

`ForecastPeriodResolverTest`（Mockito，mock `SalesForecastConfigRepository`、`SalesForecastPeriodRepository`）：
```java
@Test
void resolve_month() {
    when(configRepository.findByMonth("202703")).thenReturn(Optional.of(config("202703", null)));
    var r = resolver.resolve("M:202703");
    assertEquals(List.of("202703"), r.months());
    assertEquals("2027-03（單月）", r.label());
}

@Test
void resolve_period() {
    when(periodRepository.findById(5)).thenReturn(Optional.of(period(5, "2027 CNY", "202611", "202702")));
    var r = resolver.resolve("P:5");
    assertEquals(List.of("202611", "202612", "202701", "202702"), r.months());
    assertEquals("[檔期] 2027 CNY（2026/11–2027/02）", r.label());
}

@Test
void resolve_memberMonth_rejected() {
    when(configRepository.findByMonth("202612")).thenReturn(Optional.of(config("202612", 5)));
    var ex = assertThrows(IllegalArgumentException.class, () -> resolver.resolve("M:202612"));
    assertEquals("此月份屬於檔期，請選擇檔期", ex.getMessage());
}

@Test
void resolve_badFormat() {
    var ex = assertThrows(IllegalArgumentException.class, () -> resolver.resolve("202703"));
    assertEquals("預估期間格式錯誤", ex.getMessage());
}

@Test
void options_listsSingleMonthsAndPeriods_newestFirst_excludingMembers() {
    when(configRepository.findAllByOrderByMonthDesc()).thenReturn(List.of(
            config("202703", null), config("202612", 5), config("202610", null)));
    when(periodRepository.findAllByOrderByStartMonthDesc()).thenReturn(List.of(period(5, "2027 CNY", "202611", "202702")));
    var labels = resolver.options().stream().map(PeriodOptionDTO::label).toList();
    assertEquals(List.of("2027-03（單月）", "[檔期] 2027 CNY（2026/11–2027/02）", "2026-10（單月）"), labels);
}
```
（`config(month, periodId)`、`period(id, name, start, end)` 為測試內輔助方法，用實體 setter 建立。）

`ForecastPeriodControllerIntegrationTest` 新增 `options_returnsLabels`（建立一個 IT 檔期後 `GET /options` 含其 label；業務角色 token 可取得 200）。

- [ ] **Step 2: 跑測試確認失敗** — `BE_UNIT "com.sinker.app.service.ForecastPeriodResolverTest"` → 編譯失敗。

- [ ] **Step 3: 實作**

`ForecastPeriodResolver`（`@Service`）：
```java
/** 預估期間（v4 R2）：periodRef 單月 M:YYYYMM、檔期 P:{id}，解析成依時間排序的月份清單 */
@Service
public class ForecastPeriodResolver {

    public record Resolved(String ref, String label, List<String> months) {
    }

    private final SalesForecastConfigRepository configRepository;
    private final SalesForecastPeriodRepository periodRepository;

    public ForecastPeriodResolver(SalesForecastConfigRepository configRepository,
                                  SalesForecastPeriodRepository periodRepository) {
        this.configRepository = configRepository;
        this.periodRepository = periodRepository;
    }

    @Transactional(readOnly = true)
    public Resolved resolve(String periodRef) {
        if (periodRef != null && periodRef.matches("M:\\d{6}")) {
            String month = periodRef.substring(2);
            SalesForecastConfig c = configRepository.findByMonth(month)
                    .orElseThrow(() -> new ResourceNotFoundException("Forecast config not found for month: " + month));
            if (c.getPeriodId() != null) {
                throw new IllegalArgumentException("此月份屬於檔期，請選擇檔期");
            }
            return new Resolved(periodRef, monthLabel(month), List.of(month));
        }
        if (periodRef != null && periodRef.matches("P:\\d+")) {
            Integer id = Integer.valueOf(periodRef.substring(2));
            SalesForecastPeriod p = periodRepository.findById(id)
                    .orElseThrow(() -> new ResourceNotFoundException("Forecast period not found with id: " + id));
            return new Resolved(periodRef, periodLabel(p), MonthRangeUtil.listMonthsInRange(p.getStartMonth(), p.getEndMonth()));
        }
        throw new IllegalArgumentException("預估期間格式錯誤");
    }

    @Transactional(readOnly = true)
    public List<PeriodOptionDTO> options() {
        List<PeriodOptionDTO> result = new ArrayList<>();
        for (SalesForecastConfig c : configRepository.findAllByOrderByMonthDesc()) {
            if (c.getPeriodId() == null) {
                result.add(new PeriodOptionDTO("M:" + c.getMonth(), monthLabel(c.getMonth()), "MONTH", List.of(c.getMonth())));
            }
        }
        for (SalesForecastPeriod p : periodRepository.findAllByOrderByStartMonthDesc()) {
            result.add(new PeriodOptionDTO("P:" + p.getId(), periodLabel(p), "PERIOD",
                    MonthRangeUtil.listMonthsInRange(p.getStartMonth(), p.getEndMonth())));
        }
        result.sort(Comparator.comparing((PeriodOptionDTO o) -> o.months().get(0)).reversed());
        return result;
    }

    static String monthLabel(String m) {
        return m.substring(0, 4) + "-" + m.substring(4) + "（單月）";
    }

    static String periodLabel(SalesForecastPeriod p) {
        return "[檔期] " + p.getName() + "（" + slash(p.getStartMonth()) + "–" + slash(p.getEndMonth()) + "）";
    }

    static String slash(String m) {
        return m.substring(0, 4) + "/" + m.substring(4);
    }
}
```
`PeriodOptionDTO`：`public record PeriodOptionDTO(String ref, String label, String kind, List<String> months)`。
Controller 加端點（照 Interfaces）。

- [ ] **Step 4: 跑測試確認通過** — `BE_UNIT "com.sinker.app.service.ForecastPeriodResolverTest"` PASS；`BE_IT "com.sinker.app.controller.ForecastPeriodControllerIntegrationTest"` PASS。

- [ ] **Step 5: Commit**
```bash
git add backend/src/main/java/com/sinker/app/service/ForecastPeriodResolver.java \
  backend/src/main/java/com/sinker/app/dto/forecast/PeriodOptionDTO.java \
  backend/src/main/java/com/sinker/app/controller/ForecastPeriodController.java \
  backend/src/test/java/com/sinker/app/service/ForecastPeriodResolverTest.java \
  backend/src/test/java/com/sinker/app/controller/ForecastPeriodControllerIntegrationTest.java
git commit -m "feat(F132): 預估期間解析與選項 API（單月與檔期）"
```

---

### Task 2: 新範本解析器

**Files:**
- Create: `backend/src/main/java/com/sinker/app/service/ForecastTemplateParser.java`
- Create: `backend/src/test/java/com/sinker/app/service/ForecastTemplateParserTest.java`

**Interfaces:**
- Consumes: 既有 `ExcelParseException`（400，`exception/ExcelParseException.java`）。
- Produces:
  - `ForecastTemplateParser.MonthValue` record：`String month, BigDecimal quantity, String remark`。
  - `ForecastTemplateParser.TemplateRow` record：`int rowNumber, String productCode, String productName, List<MonthValue> values`（`values` 只含期間內月份，依期間順序）。
  - `List<TemplateRow> parse(MultipartFile file, List<String> months)`：支援 `.xlsx`、`.csv`（副檔名判斷；其他 → `ExcelParseException("僅支援 .xlsx 或 .csv 檔案")`）。所有錯誤丟 `ExcelParseException`，訊息照 Global Constraints。

- [ ] **Step 1: 寫失敗測試**

`ForecastTemplateParserTest`：以 POI 在記憶體產生 xlsx（`XSSFWorkbook` → `MockMultipartFile`）與字串 CSV 測：
1. `parse_periodFourMonths`：表頭 4 組 2026/11–2027/02，一列 `121AR002, 蒟蒻椰果-荔枝, 400, , 500, 12月替換新品, 900, 年貨大街加碼, 200, , 2000` → 1 列，4 個 MonthValue，第 2 個 remark「12月替換新品」，第 1 個 remark 為 null 或空白。
2. `parse_singleMonth_ignoresNotApplicableGroups`：months=["202703"]，表頭第 2–4 組為「（不適用）」；資料列不適用欄位有值也忽略 → values 只有 202703。
3. `parse_headerAfterTitleRows`：前兩列為「通路：全聯」「預估期間：…」，第 3 列表頭 → 正常解析（以 A 欄「品號」定位表頭）。
4. `parse_oldSevenColumnTemplate_rejected`：表頭「中類名稱、貨品規格、品號…」→ `請使用新版範本（可從「下載上傳範本」取得）`。
5. `parse_monthMismatch_rejected`：months=["202611","202612"] 但表頭第 1 組為 2026/12 → `範本月份與所選預估期間不符`。
6. `parse_blankQuantityIsZero_blankProductSkipped`。
7. `parse_negative_rejectedWithRowNumber`：第 4 列 2026/12 箱數 -1 → `第 4 列 2026/12 箱數不可為負數`。
8. `parse_csv_sameRules`：CSV 只有表頭列與資料列（無說明列）。

- [ ] **Step 2: 跑測試確認失敗** — `BE_UNIT "com.sinker.app.service.ForecastTemplateParserTest"` → 編譯失敗。

- [ ] **Step 3: 實作**

`ForecastTemplateParser`（`@Component`），類別註解「v4 R2 共用範本解析：品號、品名＋4 組（箱數、備註）＋合計；表頭以 A 欄『品號』定位」。重點：
- 讀成「列 → 字串陣列」：xlsx 用 `DataFormatter` 讀第 0 個工作表每列前 11 欄；CSV 依既有 `ExcelParserService` 的 BOM 處理與逗號、雙引號規則（可抽出共用的 CSV 分欄方法或複製最小必要邏輯）。
- 表頭驗證：欄數 ≥ 11；`[0]="品號"`、`[1]="品名"`、`[10]="合計箱數"`；第 i 組（欄 2+2i、3+2i）若 `i < months.size()` 必須為 `slash(month)+" 箱數"`／`" 備註"`，否則為 `（不適用）箱數`／`（不適用）備註`。前兩欄或合計欄不符 → 新版範本訊息；月份組不符 → 月份不符訊息。
- 資料列：品號 trim 後空白略過；每個期間月份讀箱數（空白 → 0；`new BigDecimal(trim)` 失敗 → 格式錯誤訊息；< 0 → 負數訊息）與備註（原字串，交給 RemarkWriter 正規化）。`rowNumber` 為 Excel 列號（1-based）。

- [ ] **Step 4: 跑測試確認通過** — 同上 PASS。

- [ ] **Step 5: Commit**
```bash
git add backend/src/main/java/com/sinker/app/service/ForecastTemplateParser.java \
  backend/src/test/java/com/sinker/app/service/ForecastTemplateParserTest.java
git commit -m "feat(F132): 共用範本解析器（多月份箱數與備註、表頭與月份核對）"
```

---

### Task 3: 檔期資料表格服務與 API（銷售、禮品）

**Files:**
- Create: `backend/src/main/java/com/sinker/app/service/PeriodGridService.java`
- Create: `backend/src/main/java/com/sinker/app/dto/forecast/PeriodGridResponse.java`
- Create: `backend/src/test/java/com/sinker/app/service/PeriodGridServiceTest.java`
- Modify: `backend/src/main/java/com/sinker/app/controller/SalesForecastController.java`（加 `GET /period-grid`）
- Modify: `backend/src/main/java/com/sinker/app/controller/GiftSalesForecastController.java`（加 `GET /period-grid`）

**Interfaces:**
- Consumes: Task 1 `ForecastPeriodResolver.resolve`；既有 `SalesForecastRepository.findDistinctBusinessVersionsByMonthAndChannel(month, channel)`、`findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, version)`、`GiftSalesForecastRepository.findLatestByMonthAndChannel(month, channel)`。
- Produces:
  - `PeriodGridResponse`：`String label, List<String> months, List<Row> rows`；`Row`：`String productCode, String productName, List<Cell> cells, BigDecimal total`；`Cell`：`String month, Integer id, BigDecimal quantity, String remark`（該月無此品號時 `id`/`quantity`/`remark` 皆 null）。JSON 鍵 snake_case 或 camelCase 比照同目錄既有 DTO 慣例。
  - `PeriodGridService.salesGrid(String periodRef, String channel)`、`giftGrid(String periodRef, String channel)` → `PeriodGridResponse`；rows 依品號排序；`total` = 各月 quantity 加總（null 當 0）。
  - `GET /api/sales-forecast/period-grid?periodRef=&channel=`（`hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own')`）；禮品 `GET /api/gift-sales-forecast/period-grid`（權限比照禮品既有查詢端點）。

- [ ] **Step 1: 寫失敗測試** — `PeriodGridServiceTest`：兩個月，P1 兩月都有、P2 只有第 2 月 → rows 2 列；P2 第 1 月 cell 的 id 為 null；total 正確；使用各月最新業務版本（`findDistinctBusinessVersionsByMonthAndChannel` 回傳 `["v3","v2"]` 時只讀 v3）；禮品版本來源為 `findLatestByMonthAndChannel`。

- [ ] **Step 2: 跑測試確認失敗。**

- [ ] **Step 3: 實作**（照 Interfaces；類別註解「檔期畫面與範本預填：品項 × 期間各月最新業務資料」）。

- [ ] **Step 4: 跑測試確認通過** — `BE_UNIT "com.sinker.app.service.PeriodGridServiceTest"` PASS。

- [ ] **Step 5: Commit**
```bash
git add backend/src/main/java/com/sinker/app/service/PeriodGridService.java \
  backend/src/main/java/com/sinker/app/dto/forecast/PeriodGridResponse.java \
  backend/src/test/java/com/sinker/app/service/PeriodGridServiceTest.java \
  backend/src/main/java/com/sinker/app/controller/SalesForecastController.java \
  backend/src/main/java/com/sinker/app/controller/GiftSalesForecastController.java
git commit -m "feat(F132): 檔期資料表格 API（品項 × 各月最新業務資料）"
```

---

### Task 4: 新範本下載（銷售、禮品）

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/service/ExcelTemplateService.java`
- Modify: `backend/src/test/java/com/sinker/app/service/ExcelTemplateServiceTest.java`
- Modify: `backend/src/main/java/com/sinker/app/controller/SalesForecastUploadController.java`（`downloadTemplate :60-79`）
- Modify: `backend/src/main/java/com/sinker/app/controller/GiftSalesForecastUploadController.java`（`:60-65`）

**Interfaces:**
- Consumes: Task 1 `resolve`；Task 3 `salesGrid`／`giftGrid`。
- Produces:
  - `ExcelTemplateService.generateTemplate(String channel, ForecastPeriodResolver.Resolved period, PeriodGridResponse prefill)` → `byte[]`（xlsx）。舊 `generateTemplate(String channel)` 刪除。
  - `GET /api/sales-forecast/template?channel=&periodRef=`、`GET /api/gift-sales-forecast/template?channel=&periodRef=`；檔名 `銷售預估量上傳範本_{channel}_{label 去除符號}.xlsx`（禮品前綴 `禮品銷售預估量上傳範本_`），以既有方式設定 `Content-Disposition`（含 UTF-8 檔名編碼）。

- [ ] **Step 1: 寫失敗測試** — `ExcelTemplateServiceTest` 改寫（原 `testGenerateTemplate_SixColumns` 等舊格式測試刪除，報告列名；此類別原有 1 個既有失敗也隨之消失，記錄於報告）：
  1. 檔期 4 個月：第 1 列 A1 `通路：全聯`、A2 `預估期間：[檔期] 2027 CNY（2026/11–2027/02）`、第 3 列 11 個表頭逐字正確。
  2. 單月：第 2–4 組表頭為「（不適用）」，且這些儲存格填色為灰（`getFillForegroundColorColor` 非 null 或 `FillPatternType.SOLID_FOREGROUND`）。
  3. 預填：prefill 有 P1（第 2 月 500、備註「12月替換新品」）→ 第 4 列品號 P1、對應欄位 500 與備註、合計等於各月加總。

- [ ] **Step 2: 跑測試確認失敗。**

- [ ] **Step 3: 實作**（POI；灰底用 `IndexedColors.GREY_25_PERCENT` + `SOLID_FOREGROUND`；欄寬適中；controller 先 `resolve(periodRef)`、再取 grid、再產生）。

- [ ] **Step 4: 跑測試確認通過** — `BE_UNIT "com.sinker.app.service.ExcelTemplateServiceTest"` PASS。

- [ ] **Step 5: Commit**
```bash
git add backend/src/main/java/com/sinker/app/service/ExcelTemplateService.java \
  backend/src/test/java/com/sinker/app/service/ExcelTemplateServiceTest.java \
  backend/src/main/java/com/sinker/app/controller/SalesForecastUploadController.java \
  backend/src/main/java/com/sinker/app/controller/GiftSalesForecastUploadController.java
git commit -m "feat(F132): 下載共用範本（依預估期間帶入月份並預填既有資料）"
```

---

### Task 5: 上傳改用新範本、期間內逐月寫入（銷售、禮品）

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/service/SalesForecastUploadService.java`（`upload :66-179`）
- Modify: `backend/src/main/java/com/sinker/app/service/GiftSalesForecastUploadService.java`（`upload :66-166`）
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/UploadResponse.java`
- Modify: `backend/src/main/java/com/sinker/app/controller/SalesForecastUploadController.java`、`GiftSalesForecastUploadController.java`（`upload` 參數 `month` → `periodRef`）
- Delete: `backend/src/main/java/com/sinker/app/service/ExcelParserService.java` 及其測試（確認無其他使用者後）
- Modify（測試）：`SalesForecastUploadServiceTest`、`GiftSalesForecastUploadServiceTest`、`SalesForecastUploadControllerIntegrationTest`（既有 18 個失敗；只調整本任務造成的編譯與參數變更）
- Modify: `scripts/generate_upload_excels.py`、`scripts/gen-test-excels.sh`

**Interfaces:**
- Consumes: Task 1 `resolve`；Task 2 `ForecastTemplateParser.parse(file, months)`；既有 `ForecastEditGuard.assertBusinessEditable(config, channel)`、通路歸屬檢查、`ErpProductService.validateProduct`、`RemarkWriter.onCreate`、`deleteBusinessRowsByMonthAndChannel`（禮品 `deleteByMonthAndChannel`）。
- Produces:
  - `UploadResponse upload(MultipartFile file, String periodRef, String channel, Long userId, String roleCode)`（銷售、禮品）。
  - `UploadResponse` 新增 `List<String> months`；`rowsProcessed` 為各月合計；`month` 欄位保留填第一個月（相容既有前端）。
  - 端點：`POST /api/sales-forecast/upload`（multipart：`file`、`periodRef`、`channel`）；禮品同。

- [ ] **Step 1: 寫失敗測試** — `SalesForecastUploadServiceTest`（禮品對應同理）新增：
  1. `upload_period_writesEachMonthWithNewVersion`：periodRef `P:5`（resolver mock 回 2 個月）、parser mock 回 1 列兩月 → 兩個月各 `deleteBusinessRowsByMonthAndChannel` 一次、各存一列（月份、數量、版本字串相同時間戳、`remarkWriter.onCreate` 被呼叫）。
  2. `upload_oneMonthLocked_throwsAndWritesNothing`：第 2 個月 `assertBusinessEditable` 拋 `AccessDeniedException` → 例外拋出；（以 `@Transactional` 回滾；單元測試斷言**第 1 個月的寫入在檢查之後才發生**：實作須先對所有月份做檢查，再開始刪除與寫入，因此 `verify(repository, never()).deleteBusinessRowsByMonthAndChannel(...)`）。
  3. `upload_unknownProduct_throwsBeforeWriting`。
  既有以舊 `ExcelParserService` 為基礎的測試改用 parser mock，報告列出改動。

- [ ] **Step 2: 跑測試確認失敗。**

- [ ] **Step 3: 實作**
  - 流程：驗證通路 → `resolve(periodRef)` → 逐月取 config 並 `assertBusinessEditable`、通路歸屬（admin 免檢沿用）→ 副檔名檢查 → `parser.parse(file, months)` → 品號存在檢查（全部列）→ **全部檢查通過後**才逐月：刪除該月該通路業務列 → 以同一版本字串寫入（產品主檔覆蓋品名等，`remarkWriter.onCreate(entity, value.remark(), userId)`）。
  - 刪除 `ExcelParserService`（`grep -rn ExcelParserService backend/src` 確認無其他使用者）。
  - 腳本：`generate_upload_excels.py` 改產新格式（單月 `upload_forecast_single_ok.xlsx`、檔期 4 個月 `upload_forecast_period_ok.xlsx`，以及負數、月份不符各一份錯誤樣本）；`gen-test-excels.sh` 對應輸出清單。

- [ ] **Step 4: 跑測試確認通過** — `BE_UNIT "com.sinker.app.service.*"` 無新增失敗；`BE_IT "com.sinker.app.controller.SalesForecastUploadControllerIntegrationTest"` 失敗數不超過基線（列出前後名單）。

- [ ] **Step 5: Commit**
```bash
git add -A backend/src/main/java/com/sinker/app/service/ExcelParserService.java backend/src/test/java/com/sinker/app/service/ExcelParserServiceTest.java
git add backend/src/main/java/com/sinker/app/service/SalesForecastUploadService.java \
  backend/src/main/java/com/sinker/app/service/GiftSalesForecastUploadService.java \
  backend/src/main/java/com/sinker/app/dto/forecast/UploadResponse.java \
  backend/src/main/java/com/sinker/app/controller/SalesForecastUploadController.java \
  backend/src/main/java/com/sinker/app/controller/GiftSalesForecastUploadController.java \
  backend/src/test/java/com/sinker/app/service/SalesForecastUploadServiceTest.java \
  backend/src/test/java/com/sinker/app/service/GiftSalesForecastUploadServiceTest.java \
  backend/src/test/java/com/sinker/app/controller/SalesForecastUploadControllerIntegrationTest.java \
  scripts/generate_upload_excels.py scripts/gen-test-excels.sh
git commit -m "feat(F132): 上傳改用共用範本，期間內各月同一交易寫入"
```
（`ExcelParserServiceTest` 若不存在則略過該路徑。）

---

### Task 6: 前端預估期間選單、範本與上傳參數（銷售、禮品）

**Files:**
- Create: `frontend/src/components/forecast/PeriodSelect.jsx`
- Create: `frontend/src/components/forecast/__tests__/PeriodSelect.test.jsx`
- Modify: `frontend/src/api/forecastPeriod.js`（F131 建立；加 `listPeriodOptions()`）
- Modify: `frontend/src/api/forecast.js`（`uploadForecast :35-48`、`downloadTemplate :50-82`）、`frontend/src/api/giftForecast.js`（`:3-50`）
- Modify: `frontend/src/pages/sales-forecast/ForecastUploadPage.jsx`（月份下拉 `:497-513`、`downloadDefaultForecastTemplate :53-66` 與按鈕 `:579`、下載 `:290`、上傳 `:308-335`）
- Modify: `frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx`（對應位置）
- Modify: `frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx`、`frontend/src/api/__tests__/forecast.test.js`

**Interfaces:**
- Produces:
  - `listPeriodOptions()` → `[{ ref, label, kind, months }]`。
  - `PeriodSelect({ options, value, onChange, id })`：`<input list>`＋`<datalist>`，輸入文字依 label 包含關鍵字過濾（原生 datalist 行為）；選中某 label 時 `onChange(option)`；輸入不屬於任何 label 時 `onChange(null)`。label 文字「*預估期間（輸入關鍵字查詢）」。
  - `uploadForecast(file, periodRef, channel)`、`downloadTemplate(channel, periodRef)`；禮品同。

- [ ] **Step 1: 寫失敗測試**
  - `PeriodSelect.test.jsx`：輸入「2027-03（單月）」→ `onChange` 收到該 option；輸入不存在文字 → `onChange(null)`；datalist 有全部 label。
  - `ForecastUploadPage.test.jsx`：mock `listPeriodOptions` 回傳一個單月與一個檔期；選單月後查詢 → 既有單月流程照舊（`getForecastList(month, …)` 參數為 YYYYMM）；按「下載上傳範本」呼叫 `downloadTemplate(channel, 'M:202703')`；上傳呼叫 `uploadForecast(file, 'M:202703', channel)`；頁面不再有前端 CSV 範本按鈕。
  - `forecast.test.js`：`uploadForecast` 送出 FormData 含 `periodRef`；`downloadTemplate` query 含 `periodRef`。

- [ ] **Step 2: 跑測試確認失敗。**

- [ ] **Step 3: 實作**
  - 兩個上傳頁：以 `PeriodSelect` 取代月份下拉；state 改存選中的 option（`selectedPeriod`）；單月時 `selectedMonth = option.months[0]`，沿用所有既有單月邏輯；選檔期時單月區塊不顯示（檔期畫面在 Task 7）。
  - 移除 `downloadDefaultForecastTemplate` 與其按鈕（兩頁）。
  - 下載、上傳改傳 `periodRef`。

- [ ] **Step 4: 跑測試確認通過** — `FE_TEST`（全套）全過；改動檔 ESLint 無新增 error。

- [ ] **Step 5: Commit**
```bash
git add frontend/src/components/forecast/PeriodSelect.jsx frontend/src/components/forecast/__tests__/PeriodSelect.test.jsx \
  frontend/src/api/forecastPeriod.js frontend/src/api/forecast.js frontend/src/api/giftForecast.js \
  frontend/src/pages/sales-forecast/ForecastUploadPage.jsx frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx frontend/src/api/__tests__/forecast.test.js
git commit -m "feat(F132): 預估期間關鍵字選單，範本下載與上傳改用預估期間"
```

---

### Task 7: 前端檔期表格與編輯／新增視窗（銷售、禮品）

**Files:**
- Create: `frontend/src/components/forecast/PeriodForecastGrid.jsx`
- Create: `frontend/src/components/forecast/PeriodItemDialog.jsx`
- Create: `frontend/src/components/forecast/__tests__/PeriodForecastGrid.test.jsx`
- Create: `frontend/src/components/forecast/__tests__/PeriodItemDialog.test.jsx`
- Modify: `frontend/src/api/forecast.js`、`frontend/src/api/giftForecast.js`（加 `getPeriodGrid(periodRef, channel)`／`getGiftPeriodGrid`）
- Modify: `frontend/src/pages/sales-forecast/ForecastUploadPage.jsx`、`GiftForecastUploadPage.jsx`

**Interfaces:**
- Consumes: Task 3 API；既有 `createForecastItem(data)`、`updateForecastItem(id, { quantity, remark })`（禮品對應函式）；F129 `getEditStatus(month, channel)`；F128 `RemarkCell` 不需要（此處是業務自己的備註，直接顯示文字）。
- Produces:
  - `PeriodForecastGrid({ grid, canEdit, onEdit })`：表頭 品號、品名、各月「YYYY/MM 箱數」「YYYY/MM 備註」、檔期合計、編輯；空資料顯示「尚無資料」。
  - `PeriodItemDialog({ open, months, row, onClose, onSave })`：`row` 為 null 時是新增（需輸入品號）；各月一組數量（≥0 數字）與備註（maxLength 200）輸入；`onSave(values)` 回傳 `[{ month, id, quantity, remark }]`。
  - 頁面儲存邏輯：對每個月：有 `id` → `updateForecastItem(id, { quantity, remark })`；無 `id` 且（數量 ≠ 0 或備註非空）→ `createForecastItem({ month, channel, productCode, quantity, remark })`（欄位依既有 `AddItemDialog` 送出格式）；其餘略過。任一失敗以 Toast 顯示後端訊息，完成後重新載入表格。

- [ ] **Step 1: 寫失敗測試**
  - `PeriodForecastGrid.test.jsx`：兩月兩品項渲染、合計、無 id 的格顯示空白；按「編輯」呼叫 `onEdit(row)`；`canEdit=false` 時按鈕 disabled。
  - `PeriodItemDialog.test.jsx`：編輯模式帶入各月值；修改第 2 個月數量與備註 → `onSave` 收到正確陣列；新增模式品號必填；負數擋下。
  - `ForecastUploadPage.test.jsx` 新增：選檔期 → 呼叫 `getPeriodGrid('P:5', channel)` 並顯示表格；編輯其中一列修改兩個月（一月有 id、一月無 id）→ `updateForecastItem` 一次、`createForecastItem` 一次；截止時（`getEditStatus` 回 CLOSED）上傳、新增、編輯按鈕 disabled 且顯示既有截止提示。

- [ ] **Step 2: 跑測試確認失敗。**

- [ ] **Step 3: 實作**（兩頁選檔期時顯示 `PeriodForecastGrid`＋「新增項目」按鈕＋上傳區；edit-status 以 `option.months[0]` 查詢；沿用 F129 的 `ForecastEditStatusBanner`；生管最新版數量欄在檔期表格不顯示，於報告註明）。

- [ ] **Step 4: 跑測試確認通過** — `FE_TEST`（全套）全過；改動檔 ESLint 無新增 error。

- [ ] **Step 5: Commit**
```bash
git add frontend/src/components/forecast/PeriodForecastGrid.jsx frontend/src/components/forecast/PeriodItemDialog.jsx \
  frontend/src/components/forecast/__tests__/PeriodForecastGrid.test.jsx frontend/src/components/forecast/__tests__/PeriodItemDialog.test.jsx \
  frontend/src/api/forecast.js frontend/src/api/giftForecast.js \
  frontend/src/pages/sales-forecast/ForecastUploadPage.jsx frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx
git commit -m "feat(F132): 檔期表格與編輯、新增視窗（逐月更新）"
```

---

### Task 8: 全套驗證、開發環境實測與規格狀態（主控執行）

- [ ] **Step 1: 後端全套**：失敗類別與數量不超過開工基線（`ExcelTemplateServiceTest` 舊失敗應隨改寫消失）；F132 新測試全過。
- [ ] **Step 2: 前端全套與 lint**：全過；改動目錄與 `dev` 比對無新增 error。
- [ ] **Step 3: 開發環境實測**（`docker compose up -d --build`）：
  - 建立檔期 209901–209902（開放中）；以 sales 帳號 `GET /period/options` 含該檔期。
  - `GET /api/sales-forecast/template?channel=全聯&periodRef=P:{id}` 下載 xlsx，以 Python／POI 讀表頭確認 2 組月份與 2 組不適用。
  - 用 `scripts` 產生的檔期樣本改成對應月份後上傳 → 兩個月 `sales_forecast` 各有新版本列、備註帶 `remark_by`；生管表單 API 讀得到。
  - 上傳舊 7 欄檔 → 400 新版範本訊息。
  - 清除測試資料（2099 月份的 sales_forecast、config、period）。
- [ ] **Step 4: 規格狀態與 Commit**
```bash
git mv spec/feat/F132-shared-template-upload/status.todo spec/feat/F132-shared-template-upload/status.done
git commit -m "docs(F132): 任務完成"
```
