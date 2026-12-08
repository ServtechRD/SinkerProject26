# F131 檔期設定（R2-A）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 生管可開立檔期（名稱、起訖月份可跨年、上限 4 個月、共用截止時間），檔期在設定頁與明細頁當成一張表單：一起截止、一起結束、補登套用各成員月。

**Architecture:** 新表 `sales_forecast_period`；`sales_forecast_config.period_id` 標示成員月。檔期的每個月仍有自己的 config，所以既有單月機制（鎖定、生管版本、補登合併、R1 備註）不改。新 `ForecastPeriodService` 負責建立、編輯、結束、補登與明細，逐月委派既有單月邏輯；前端設定頁組合單月與檔期列，明細頁以 `kind` 區分。

**Tech Stack:** Spring Boot 3.2 / JUnit 5 + Mockito 5 + TestContainers；React 19 / Vitest + RTL；MariaDB + Flyway。

**設計文件:** `docs/superpowers/specs/2026-12-07-r2a-forecast-period-design.md`；任務規格 `spec/feat/F131-forecast-period/`。

**與設計文件的差異（刻意簡化）:** 設計寫「單月自動截止排除檔期成員月」。實際上成員月的 `auto_close_at` 與檔期相同，既有 `autoCloseDue` 到期時本來就會逐月結束（寫 `AUTO_CLOSE`、建第 1 版），只需在同一排程把到期檔期標為結束，不必排除成員月。

## Global Constraints

- 月份格式 `YYYYMM`；檔期最多 4 個月，起 ≤ 迄，可跨年，沿用 `MonthRangeUtil.validateMonthRange(start, end)`／`listMonthsInRange(start, end)`。
- 檔期名稱必填、不可重複、最長 50 字。
- 錯誤訊息逐字（`IllegalArgumentException` → 400）：
  - 名稱重複：`檔期名稱已存在`
  - 月份重疊：`<YYYY/MM、YYYY/MM> 已存在表單，無法建立檔期`
  - 新增單月但該月屬檔期：`<YYYY/MM> 已屬於檔期「<名稱>」，不可另開單月表單`
  - 編輯成員月 config：`此月份屬於檔期，請編輯檔期`
  - 檔期已結束再要求開放：`已結束新增的檔期無法重新開放`
- 權限沿用：建立／編輯 `sales_forecast_config.edit`；查看 `sales_forecast_config.view`；補登 `sales_forecast_config.reopen`。
- 時間：檔期 `created_at`／`updated_at`／`closed_at` 用注入的 `Clock`（`LocalDateTime.now(clock)`）。
- 回覆、程式註解一律繁體中文；commit 訊息不加任何 Claude 署名或 `Co-Authored-By`。
- 分支 `feat/F131-forecast-period`（自 `dev`）。不得 commit 到 `main`／`claude/intergration`／`dev`；不得 force push；本計畫不 push。
- `git add` 只加本任務列出的檔案；工作區既有的 `docker-compose.yml`、`Makefile` 改動與未追蹤檔絕不加入、不 stash、不還原。
- 不得修改既有 Flyway 遷移（V1–V39）；本計畫新增 V40。
- 執行環境：專案在 WSL。指令用 PowerShell 工具：`wsl -d Ubuntu-24.04 bash -c "cd ~/SinkerProject26 && <指令>"`；不要用 Bash 工具呼叫 wsl。複雜指令用 Write 寫到 `\\wsl.localhost\Ubuntu-24.04\home\stadmin\SinkerProject26\.superpowers\sdd\scripts\x.sh`，再 `wsl -d Ubuntu-24.04 bash -c "cd ~/SinkerProject26 && tr -d '\r' < .superpowers/sdd/scripts/x.sh > /tmp/x.sh && bash /tmp/x.sh < /dev/null"`（`< /dev/null` 必要：docker 會吃 stdin）。
- 測試指令簡寫（測試 compose 一律 `-p sinker_test`；開發環境 `sinkerproject26-*` 正在跑，不可對它下 `down`）：
  - `BE_UNIT "<pattern>"` = `docker compose -p sinker_test -f docker-compose.test.yml build backend_unit && docker compose -p sinker_test -f docker-compose.test.yml run --rm --no-deps backend_unit sh ./gradlew test --tests "<pattern>"`
  - `BE_IT "<pattern>"` = 同上但**不加** `--no-deps`；跑完 `docker compose -p sinker_test -f docker-compose.test.yml down -v`
  - `FE_TEST <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx vitest run <files>`
  - `FE_LINT <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx eslint <files>`
- 測試結果判斷：以 `grep " > .* FAILED"` 或 build 目錄 JUnit XML 為準（Gradle 失敗時仍可能印 BUILD SUCCESSFUL）。
- 既有失敗基線（不得增加）：後端 721 tests / 57 failed（ExcelTemplateServiceTest 1、FlywayMigrationTest 6、ForecastIntegrationControllerIntegrationTest 9、MaterialDemandControllerIntegrationTest 3、MaterialPurchaseControllerIntegrationTest 1、SalesForecastControllerIntegrationTest 19、SalesForecastUploadControllerIntegrationTest 18）；前端 354/354 全過；ESLint 改動檔不得新增 error（以 `git show HEAD:<path>` 版本比較，不要 stash）。

---

### Task 1: V40、檔期 entity 與 config.periodId

**Files:**
- Create: `backend/src/main/resources/db/migration/V40__create_sales_forecast_period.sql`
- Create: `backend/src/main/java/com/sinker/app/entity/SalesForecastPeriod.java`
- Create: `backend/src/main/java/com/sinker/app/repository/SalesForecastPeriodRepository.java`
- Create: `backend/src/test/java/com/sinker/app/migration/PeriodV40MigrationTest.java`
- Modify: `backend/src/main/java/com/sinker/app/entity/SalesForecastConfig.java`
- Modify: `backend/src/main/java/com/sinker/app/repository/SalesForecastConfigRepository.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/ConfigResponse.java`
- Modify（若有欄位數斷言）：`backend/src/test/java/com/sinker/app/migration/FlywayMigrationTest.java`（`sales_forecast_config` 欄位數 7 → 8）

**Interfaces:**
- Produces:
  - `SalesForecastPeriod`：`Integer id, String name, String startMonth, String endMonth, LocalDateTime autoCloseAt, Boolean isClosed, LocalDateTime closedAt, LocalDateTime createdAt, LocalDateTime updatedAt`，標準 getter/setter。
  - `SalesForecastPeriodRepository extends JpaRepository<SalesForecastPeriod, Integer>`：`boolean existsByName(String name)`、`List<SalesForecastPeriod> findAllByOrderByStartMonthDesc()`、`List<SalesForecastPeriod> findByIsClosedFalseAndAutoCloseAtLessThanEqual(LocalDateTime now)`。
  - `SalesForecastConfig`：`Integer getPeriodId()`／`setPeriodId(Integer)`（欄位 `period_id`）。
  - `SalesForecastConfigRepository`：`List<SalesForecastConfig> findByPeriodIdOrderByMonthAsc(Integer periodId)`、`List<SalesForecastConfig> findByMonthIn(Collection<String> months)`。
  - `ConfigResponse`：新增 `periodId`（JSON 鍵依該類別既有命名慣例），`fromEntity` 帶入。

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/migration/PeriodV40MigrationTest.java`：
```java
package com.sinker.app.migration;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest
@ActiveProfiles("test")
class PeriodV40MigrationTest {

    @Autowired private JdbcTemplate jdbc;

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    @Test
    void periodTableAndConfigPeriodIdExist() {
        assertEquals(1, count("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_forecast_period'"));
        assertEquals(1, count("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales_forecast_config' AND COLUMN_NAME = 'period_id'"));
    }

    @Test
    void configPeriodIdHasForeignKeyToPeriod() {
        assertEquals(1, count("SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() " +
                "AND TABLE_NAME = 'sales_forecast_config' AND COLUMN_NAME = 'period_id' AND REFERENCED_TABLE_NAME = 'sales_forecast_period'"));
    }
}
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_IT "com.sinker.app.migration.PeriodV40MigrationTest"` → FAIL。

- [ ] **Step 3: 實作**

`V40__create_sales_forecast_period.sql`：
```sql
-- V40: R2 檔期（v4 第 11 頁）：一個檔期涵蓋 1–4 個月、共用截止時間；成員月以 sales_forecast_config.period_id 標示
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

`SalesForecastPeriod.java`（比照 `SalesForecastPlannerRemark` 風格：`@Entity @Table(name = "sales_forecast_period")`，`@Id @GeneratedValue(strategy = GenerationType.IDENTITY)`，各欄 `@Column(name = ...)`，類別註解「檔期（v4 R2）：涵蓋 1–4 個月、共用截止時間」），repository 如 Interfaces。

`SalesForecastConfig.java` 加：
```java
    /** 所屬檔期；單月表單為 null */
    @Column(name = "period_id")
    private Integer periodId;
```
與 getter/setter。`ConfigResponse` 加 `periodId` 欄位與 getter/setter，`fromEntity` 加 `dto.setPeriodId(entity.getPeriodId());`。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_IT "com.sinker.app.migration.*"` → `PeriodV40MigrationTest` 全過；`FlywayMigrationTest` 失敗不超過 6（若因 `sales_forecast_config` 欄位數 7 的斷言新增失敗，改為 8 並加註「V40 加 period_id」，在報告說明）。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/resources/db/migration/V40__create_sales_forecast_period.sql \
  backend/src/main/java/com/sinker/app/entity/SalesForecastPeriod.java \
  backend/src/main/java/com/sinker/app/repository/SalesForecastPeriodRepository.java \
  backend/src/main/java/com/sinker/app/entity/SalesForecastConfig.java \
  backend/src/main/java/com/sinker/app/repository/SalesForecastConfigRepository.java \
  backend/src/main/java/com/sinker/app/dto/forecast/ConfigResponse.java \
  backend/src/test/java/com/sinker/app/migration/PeriodV40MigrationTest.java
git commit -m "feat(F131): V40 檔期表與月份設定所屬檔期欄位"
```
（若修改了 `FlywayMigrationTest.java`，一併加入。）

---

### Task 2: 檔期建立、列表、編輯、結束（後端）

**Files:**
- Create: `backend/src/main/java/com/sinker/app/service/ForecastPeriodService.java`
- Create: `backend/src/main/java/com/sinker/app/dto/forecast/PeriodResponse.java`
- Create: `backend/src/main/java/com/sinker/app/dto/forecast/CreatePeriodRequest.java`
- Create: `backend/src/main/java/com/sinker/app/dto/forecast/UpdatePeriodRequest.java`
- Create: `backend/src/main/java/com/sinker/app/controller/ForecastPeriodController.java`
- Create: `backend/src/test/java/com/sinker/app/service/ForecastPeriodServiceTest.java`
- Create: `backend/src/test/java/com/sinker/app/controller/ForecastPeriodControllerIntegrationTest.java`
- Modify: `backend/src/main/java/com/sinker/app/service/SalesForecastConfigService.java`（`createMonth :47-70`、`updateConfig :83-120`、`autoCloseDue :122-145`）
- Modify: `backend/src/main/java/com/sinker/app/scheduler/AutoCloseScheduler.java`（`:27-53`）
- Modify: `backend/src/test/java/com/sinker/app/service/SalesForecastConfigServiceTest.java`（若存在；新增兩個案例）

**Interfaces:**
- Consumes: Task 1 的 entity／repository；`MonthRangeUtil`；既有 `FormLogService.record(month, channel, action, userId, detail)`、`FormSummaryService.createFormVersion1Snapshot(month, config)`、`SalesForecastReopenWindowRepository.countByMonthAndEndedAtIsNull(month)`。
- Produces:
  - `SalesForecastConfigService.closeMonth(SalesForecastConfig config, FormLogAction action, Long userId, String detail)`（package-private 或 public）：設 `isClosed=true`、`closedAt`、`updatedAt`，存檔，寫 log，建第 1 版快照（失敗只記 warn，與現行一致）。`updateConfig` 的手動結束與 `autoCloseDue` 都改用它。
  - `ForecastPeriodService`：
    - `PeriodResponse create(CreatePeriodRequest req)`
    - `List<PeriodResponse> listAll()`
    - `PeriodResponse update(Integer id, UpdatePeriodRequest req, Long userId)`
    - `int autoCloseDuePeriods()`
    - `SalesForecastPeriod find(Integer id)`（404：`ResourceNotFoundException("Forecast period not found with id: " + id)`）
    - `List<SalesForecastConfig> members(Integer periodId)`
  - `PeriodResponse`：`id, name, startMonth, endMonth, months (List<String>), autoCloseAt, isClosed, closedAt, createdAt, updatedAt, activeReopenCount`（`activeReopenCount` = 第一個成員月的進行中補登數；成員月同步）。JSON 鍵比照 `ConfigResponse` 慣例。
  - `CreatePeriodRequest`：`@NotBlank @Size(max = 50) name`、`@NotBlank startMonth`、`@NotBlank endMonth`、`@NotBlank autoCloseAt`（ISO 字串，沿用 `SalesForecastConfigService.parseDateTime`）。
  - `UpdatePeriodRequest`：`name`（可 null、`@Size(max = 50)`）、`autoCloseAt`（可 null）、`isClosed`（可 null）。
  - 端點（`ForecastPeriodController`，`@RequestMapping("/api/sales-forecast/period")`）：
    - `POST` → 201 `PeriodResponse`（`sales_forecast_config.edit`）
    - `GET` → `List<PeriodResponse>`（`sales_forecast_config.view`）
    - `PUT /{id}` → `PeriodResponse`（`sales_forecast_config.edit`；userId 取 `@AuthenticationPrincipal JwtUserPrincipal` 的 `getUserId()`，比照 `SalesForecastConfigController.updateConfig`）

- [ ] **Step 1: 寫失敗測試**

`ForecastPeriodServiceTest`（Mockito；mock `SalesForecastPeriodRepository`、`SalesForecastConfigRepository`、`SalesForecastConfigService`、`SalesForecastReopenWindowRepository`；`Clock` 固定 `2026-10-01T00:00:00Z` Asia/Taipei）至少涵蓋：
1. `create_success_createsPeriodAndMemberConfigs`：202611–202702、名稱「2027 CNY」；`configRepository.findByMonthIn(4 個月)` 回空；斷言 period 存檔一次、config 存檔 4 次（月份 202611/202612/202701/202702、`periodId` 為存檔後 period 的 id、`autoCloseAt` 相同、`isClosed=false`）。
2. `create_overlap_throwsWithMonths`：`findByMonthIn` 回傳 202612 與 202701 的 config；斷言 `IllegalArgumentException` 訊息為 `2026/12、2027/01 已存在表單，無法建立檔期`，且 period 與 config 都未存檔。
3. `create_duplicateName_throws`：`existsByName` 為 true → 訊息 `檔期名稱已存在`。
4. `create_moreThanFourMonths_throws`、`create_startAfterEnd_throws`（交給 `MonthRangeUtil` 拋出，斷言型別為 `IllegalArgumentException`）。
5. `update_autoCloseAt_syncsAllMembers`：成員 4 個 config 的 `autoCloseAt` 皆更新並存檔。
6. `update_close_closesPeriodAndEachMemberViaCloseMonth`：`isClosed=true` → period 結束；`verify(configService, times(4)).closeMonth(any(), eq(FormLogAction.MANUAL_CLOSE), eq(7L), anyString())`。
7. `update_reopenClosedPeriod_throws`：已結束檔期送 `isClosed=false` → `已結束新增的檔期無法重新開放`。
8. `autoCloseDuePeriods_marksDuePeriodsClosed`：到期檔期被標為結束（成員月由既有 `autoCloseDue` 處理，本方法不呼叫 `closeMonth`）。

`SalesForecastConfigServiceTest`（存在則加，不存在則新建最小測試類別）：
- `createMonth_monthInPeriod_throwsBelongsToPeriod`：`findByMonth("202612")` 回傳 `periodId=5` 的 config、`periodRepository.findById(5)` 回傳名稱「2027 CNY」→ 訊息 `2026/12 已屬於檔期「2027 CNY」，不可另開單月表單`。
- `updateConfig_memberMonth_throws`：`findById` 回傳 `periodId=5` 的 config → 訊息 `此月份屬於檔期，請編輯檔期`。

`ForecastPeriodControllerIntegrationTest`（比照 `VendorControllerIntegrationTest`／`ReopenFlowIntegrationTest` 取得 admin token 的方式；`@BeforeEach` 刪除測試用月份 209901–209904 的 config 與名稱以「IT-」開頭的檔期）：
- `create_thenList_containsPeriodWithMonths`：`POST` 名稱「IT-檔期」、209901–209903 → 201；`GET` 含該檔期且 `months` 為 3 個月；DB 中 3 筆 config 的 `period_id` 相同。
- `create_overlapWithExistingMonth_badRequest`：先 `POST /api/sales-forecast/config` 建 209904，再建檔期 209903–209904 → 400，`$.message` 含 `2099/04`。
- `create_withoutPermission_forbidden`：無權限角色 → 403。

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.ForecastPeriodServiceTest"` → 編譯失敗。

- [ ] **Step 3: 實作**

`SalesForecastConfigService`：
- 建構子最後加 `SalesForecastPeriodRepository periodRepository`。
- 抽出 `closeMonth(config, action, userId, detail)`，`updateConfig` 的手動結束（`MANUAL_CLOSE`，detail「生管手動結束新增設定」）與 `autoCloseDue`（`AUTO_CLOSE`，detail「到達截止時間 …」）改呼叫它；行為與現在相同（`closedAt` 沿用 `LocalDateTime.now()` 的既有寫法）。
- `createMonth`：在 `existsByMonth` 之前，`findByMonth(formattedMonth)` 若存在且 `periodId != null` → 查檔期名稱拋 `IllegalArgumentException(…已屬於檔期「…」，不可另開單月表單)`（月份顯示為 `YYYY/MM`）。
- `updateConfig`：取得 config 後若 `periodId != null` → 拋 `IllegalArgumentException("此月份屬於檔期，請編輯檔期")`。
- `autoCloseDue`：不變（成員月與單月一起處理）。

`ForecastPeriodService`（`@Service`）：
```java
/**
 * 檔期（v4 R2）：建立時為每個月建立月份設定（period_id 標示）；截止時間、結束、補登以檔期為單位套用到成員月。
 * 成員月的截止時間與檔期相同，既有 autoCloseDue 會逐月結束；本服務只負責把檔期本身標為結束。
 */
```
- `create`：`MonthRangeUtil.validateMonthRange(start, end)` → `existsByName` 檢查 → `months = listMonthsInRange` → `configRepository.findByMonthIn(months)` 非空則組訊息（`YYYY/MM` 以「、」連接）拋出 → 存 period（`createdAt/updatedAt = now(clock)`、`isClosed=false`）→ 每月存 config（`month`、`periodId`、`autoCloseAt`、`isClosed=false`、`createdAt/updatedAt = LocalDateTime.now()`，與 `createMonth` 一致）。整個方法 `@Transactional`。
- `listAll`：`findAllByOrderByStartMonthDesc()` 逐一組 `PeriodResponse`（`months` 由 `listMonthsInRange(start,end)`；`activeReopenCount = windowRepository.countByMonthAndEndedAtIsNull(startMonth)`）。
- `update`：
  - `name` 非 null：trim 後非空且與現名不同時檢查 `existsByName`，再更新。
  - `autoCloseAt` 非 null：period 與每個成員 config 的 `autoCloseAt` 都更新。
  - `isClosed`：已結束又要求 false → 拋出；未結束要求 true → period 設結束（`closedAt = now(clock)`），每個成員 config 呼叫 `configService.closeMonth(c, MANUAL_CLOSE, userId, "生管手動結束檔期「" + name + "」")`（已結束的成員月略過）。
  - `updatedAt = now(clock)`；`@Transactional`。
- `autoCloseDuePeriods`：`findByIsClosedFalseAndAutoCloseAtLessThanEqual(now(clock))` 逐一標結束並存檔，回傳數量。

`AutoCloseScheduler`：在既有 `autoCloseDue()` 呼叫之後加 `forecastPeriodService.autoCloseDuePeriods()`（建構子注入；例外處理比照既有寫法）。

`ForecastPeriodController`：照 Interfaces；建立回 `ResponseEntity.status(HttpStatus.CREATED)`；`@Valid` 請求。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.*"` → 全過（`ExcelTemplateServiceTest` 既有 1 除外）。
Run: `BE_IT "com.sinker.app.controller.ForecastPeriodControllerIntegrationTest"`、`BE_IT "com.sinker.app.controller.ReopenFlowIntegrationTest"` → 全過。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/service/ForecastPeriodService.java \
  backend/src/main/java/com/sinker/app/dto/forecast/PeriodResponse.java \
  backend/src/main/java/com/sinker/app/dto/forecast/CreatePeriodRequest.java \
  backend/src/main/java/com/sinker/app/dto/forecast/UpdatePeriodRequest.java \
  backend/src/main/java/com/sinker/app/controller/ForecastPeriodController.java \
  backend/src/main/java/com/sinker/app/service/SalesForecastConfigService.java \
  backend/src/main/java/com/sinker/app/scheduler/AutoCloseScheduler.java \
  backend/src/test/java/com/sinker/app/service/ForecastPeriodServiceTest.java \
  backend/src/test/java/com/sinker/app/service/SalesForecastConfigServiceTest.java \
  backend/src/test/java/com/sinker/app/controller/ForecastPeriodControllerIntegrationTest.java
git commit -m "feat(F131): 檔期建立、編輯、結束與自動截止，成員月不可單獨編輯"
```
（若 `AutoCloseScheduler` 有測試因建構子變更需調整，一併加入並在報告列出。）

---

### Task 3: 檔期補登、明細與異動紀錄（後端）

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/service/ForecastPeriodService.java`
- Modify: `backend/src/main/java/com/sinker/app/controller/ForecastPeriodController.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/FormLogDTO.java`、`backend/src/main/java/com/sinker/app/service/FormLogService.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/FormDetailResponse.java`
- Modify: `backend/src/main/java/com/sinker/app/service/ForecastFormDetailService.java`
- Create: `backend/src/main/java/com/sinker/app/dto/forecast/EndPeriodReopenRequest.java`
- Modify（測試）：`ForecastPeriodServiceTest`、`ForecastFormDetailServiceTest`、`FormLogServiceTest`、`ForecastPeriodControllerIntegrationTest`

**Interfaces:**
- Consumes: Task 2 `ForecastPeriodService.find`／`members`；既有 `ReopenService.open(Integer configId, ReopenRequest request, Long userId)`、`ReopenService.end(Integer configId, Integer windowId, Long userId)`、`ForecastEditGuard.activeWindow(month, channel)`、`ForecastFormDetailService.getFormDetail(Integer configId)`。
- Produces:
  - `FormLogDTO` 新增最後一個欄位 `String month`（record 參數），`FormLogService.list` 帶入紀錄的 month。
  - `FormDetailResponse` 新增最後一個欄位 `PeriodResponse period`（單月為 null）。
  - `ForecastPeriodService`：
    - `void reopen(Integer periodId, ReopenRequest req, Long userId)`：`@Transactional`，對每個成員月呼叫 `reopenService.open(member.getId(), req, userId)`（任一拋例外即整批回滾）。
    - `void endReopen(Integer periodId, String channel, Long userId)`：`@Transactional`，對每個成員月找 `editGuard.activeWindow(month, channel)`，存在則 `reopenService.end(member.getId(), window.getId(), userId)`；全部成員都沒有進行中補登 → `IllegalArgumentException("此通路沒有進行中的補登")`。
    - `FormDetailResponse detail(Integer periodId)`：逐成員呼叫 `formDetailService.getFormDetail(member.getId())` 後合併：每通路 `salesLastUploadAt`／`giftLastUploadAt` 取最晚、`activeWindow` 取第一個成員月的、`correctionCount` 加總；`config` 用第一個成員月的 `ConfigResponse`；`closeType` 取第一個成員月；`period` 填 `PeriodResponse`。
    - `List<FormLogDTO> logs(Integer periodId)`：合併各成員月 `formLogService.list(month)`，依 `createdAt` 由新到舊排序。
  - 端點（`sales_forecast_config.reopen` 用於補登兩支、`view` 用於明細兩支）：
    - `POST /api/sales-forecast/period/{id}/reopen`（body `ReopenRequest`，`@Valid`）→ 204
    - `POST /api/sales-forecast/period/{id}/reopen/end`（body `EndPeriodReopenRequest { @NotBlank String channel }`）→ 204
    - `GET /api/sales-forecast/period/{id}/detail` → `FormDetailResponse`
    - `GET /api/sales-forecast/period/{id}/logs` → `List<FormLogDTO>`

- [ ] **Step 1: 寫失敗測試**

`ForecastPeriodServiceTest` 新增：
1. `reopen_callsReopenServiceForEachMember`：4 個成員 → `verify(reopenService, times(4)).open(anyInt(), same(req), eq(7L))`，且呼叫的 configId 為 4 個成員的 id。
2. `reopen_memberFails_propagates`：第 2 個成員的 `open` 拋 `IllegalArgumentException` → 例外向外拋出（回滾由交易保證）。
3. `endReopen_endsActiveWindowOfEachMember`：每個成員月 `activeWindow(month,"全聯")` 回傳不同 window → `end` 被呼叫 4 次且 windowId 正確。
4. `endReopen_noActiveWindow_throws`。
5. `detail_mergesChannelStatusAcrossMembers`：兩個成員月的 detail 中「全聯」上傳時間分別 12/08、12/09，修正次數 1、2 → 合併結果 12/09、3；`period` 非 null。
6. `logs_mergesMemberLogsNewestFirst_withMonth`。

`ForecastFormDetailServiceTest`、`FormLogServiceTest`：依新的 record 參數補 `month`／`period`（單月 detail 的 `period` 為 null；log 的 `month` 等於紀錄月份）。

`ForecastPeriodControllerIntegrationTest` 新增 `reopen_thenEnd_appliesToAllMonths`：建立檔期 209901–209902（截止設在過去、`PUT isClosed=true` 結束），為兩個月各插入一筆生管版本資料使開放補登有基礎（比照 `ReopenFlowIntegrationTest` 的資料準備方式），`POST /period/{id}/reopen` 全聯 → DB 兩個月各有一筆全聯 window；`POST /period/{id}/reopen/end` → 兩筆 window 都有 `ended_at`。

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.ForecastPeriodServiceTest"` → 編譯失敗或新案例 FAIL。

- [ ] **Step 3: 實作**（照 Interfaces；`ForecastPeriodService` 建構子加 `ReopenService`、`ForecastFormDetailService`、`ForecastEditGuard`、`FormLogService`；若出現循環依賴，改以方法參數或拆出小型 `PeriodReopenService`，並在報告說明。）

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.*"` → 全過（既有 1 除外）。
Run: `BE_IT "com.sinker.app.controller.ForecastPeriodControllerIntegrationTest"`、`BE_IT "com.sinker.app.controller.ReopenFlowIntegrationTest"` → 全過。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/service/ForecastPeriodService.java \
  backend/src/main/java/com/sinker/app/controller/ForecastPeriodController.java \
  backend/src/main/java/com/sinker/app/dto/forecast/FormLogDTO.java \
  backend/src/main/java/com/sinker/app/service/FormLogService.java \
  backend/src/main/java/com/sinker/app/dto/forecast/FormDetailResponse.java \
  backend/src/main/java/com/sinker/app/service/ForecastFormDetailService.java \
  backend/src/main/java/com/sinker/app/dto/forecast/EndPeriodReopenRequest.java \
  backend/src/test/java/com/sinker/app/service/ForecastPeriodServiceTest.java \
  backend/src/test/java/com/sinker/app/service/ForecastFormDetailServiceTest.java \
  backend/src/test/java/com/sinker/app/service/FormLogServiceTest.java \
  backend/src/test/java/com/sinker/app/controller/ForecastPeriodControllerIntegrationTest.java
git commit -m "feat(F131): 檔期開放補登、提前結束、明細與異動紀錄套用到各成員月"
```

---

### Task 4: 設定頁列表與新增／編輯檔期彈窗（前端）

**Files:**
- Create: `frontend/src/api/forecastPeriod.js`
- Create: `frontend/src/pages/sales-forecast/CreatePeriodDialog.jsx`
- Create: `frontend/src/pages/sales-forecast/EditPeriodDialog.jsx`
- Create: `frontend/src/pages/sales-forecast/__tests__/CreatePeriodDialog.test.jsx`
- Modify: `frontend/src/pages/sales-forecast/ForecastConfigPage.jsx`（`listConfigs :36-40`、表頭 `:97-105`、按鈕 `:77-84`、列渲染）
- Modify: `frontend/src/pages/sales-forecast/__tests__/ForecastConfigPage.test.jsx`

**Interfaces:**
- Consumes: Task 2/3 端點。
- Produces（`api/forecastPeriod.js`，風格比照 `api/forecastConfig.js`：`import api from './axios'`、回傳 `r.data`）：
  - `listPeriods()`、`createPeriod({ name, startMonth, endMonth, autoCloseAt })`、`updatePeriod(id, data)`、`getPeriodDetail(id)`、`getPeriodLogs(id)`、`reopenPeriod(id, { channels, expiresAt, reason })`、`endPeriodReopen(id, channel)`。

- [ ] **Step 1: 寫失敗測試**

`CreatePeriodDialog.test.jsx`：
1. 起 202611、迄 202702 → 顯示「涵蓋 4 個月（上限 4 個月）：2026/11、2026/12、2027/01、2027/02」。
2. 起 202611、迄 202703 → 顯示錯誤「最多 4 個月」且「建立」disabled。
3. 起 202702、迄 202611 → 錯誤「起始月份不可晚於結束月份」且 disabled。
4. 適用表單兩個勾選框皆 checked 且 disabled。
5. 填齊後按「建立」→ `createPeriod` 收到 `{ name: '2027 CNY', startMonth: '202611', endMonth: '202702', autoCloseAt: '2026-10-31T00:00' }`（`autoCloseAt` 格式以 `CreateMonthsDialog` 現有送出格式為準）。
6. `createPeriod` reject 且 `response.data.message` 為「2026/12 已存在表單，無法建立檔期」→ Toast 顯示該訊息。

`ForecastConfigPage.test.jsx` 新增：`listConfigs` 回傳單月 202603（`periodId: null`）與成員月 202611（`periodId: 5`），`listPeriods` 回傳檔期 5「2027 CNY」202611–202702 → 表格出現「月份」列 202603 與「檔期」列「2027 CNY」（涵蓋「2026/11 – 2027/02」），且沒有單獨的 202611 列；畫面有說明文字「檔期內的月份不再另開單月表單；同一月份僅能屬於一張表單（單月或檔期）。」；有「新增檔期」按鈕。

- [ ] **Step 2: 跑測試確認失敗**

Run: `FE_TEST src/pages/sales-forecast/__tests__/CreatePeriodDialog.test.jsx src/pages/sales-forecast/__tests__/ForecastConfigPage.test.jsx` → FAIL。

- [ ] **Step 3: 實作**

- `ForecastConfigPage.jsx`：`Promise.all([listConfigs(), listPeriods()])`；組合列 `rows = [...configs.filter(c => c.periodId == null).map(c => ({ kind: 'MONTH', ... })), ...periods.map(p => ({ kind: 'PERIOD', ... }))]`，依起始月份倒序；欄位：類型（badge `月份`／`檔期`）、表單名稱、涵蓋月份、截止時間、結束狀態（含「補登中 N 通路」）、最後編輯時間、編輯。檔期列的「編輯」開 `EditPeriodDialog`，名稱連結到 `/sales-forecast/period/:id`；單月維持原行為。「新增檔期」按鈕與「新增填寫月份」並列。表格下方說明文字（逐字如上）。分頁沿用現有（每頁 10 筆，對組合後的列分頁）。
- `CreatePeriodDialog.jsx`：版面比照 `CreateMonthsDialog.jsx`；欄位：`*檔期名稱`（maxLength 50）、`*起始月份`、`*結束月份`（`type="month"`，送出轉 `YYYYMM`）、即時涵蓋提示、`*自動結束新增設定時間`（`datetime-local`）、適用表單（兩個 checked disabled 的勾選框「銷售預估量」「禮品銷售預估量」）；前端驗證如測試；成功後 `onSuccess()`，錯誤 Toast 後端 `message`。
- `EditPeriodDialog.jsx`：比照 `EditConfigDialog.jsx`：名稱、截止時間、結束新增開關（只能開不能關，ConfirmDialog 確認），涵蓋月份唯讀；呼叫 `updatePeriod`。

- [ ] **Step 4: 跑測試確認通過**

Run: `FE_TEST`（全套）→ 全過。Run: `FE_LINT src/api/forecastPeriod.js src/pages/sales-forecast/CreatePeriodDialog.jsx src/pages/sales-forecast/EditPeriodDialog.jsx src/pages/sales-forecast/ForecastConfigPage.jsx src/pages/sales-forecast/__tests__/CreatePeriodDialog.test.jsx src/pages/sales-forecast/__tests__/ForecastConfigPage.test.jsx` → 無新增 error。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api/forecastPeriod.js \
  frontend/src/pages/sales-forecast/CreatePeriodDialog.jsx frontend/src/pages/sales-forecast/EditPeriodDialog.jsx \
  frontend/src/pages/sales-forecast/ForecastConfigPage.jsx \
  frontend/src/pages/sales-forecast/__tests__/CreatePeriodDialog.test.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastConfigPage.test.jsx
git commit -m "feat(F131): 表單設定頁列出檔期，新增與編輯檔期彈窗"
```

---

### Task 5: 檔期明細頁（前端）

**Files:**
- Modify: `frontend/src/pages/sales-forecast/ForecastConfigDetailPage.jsx`（`useParams :25`、載入 `:41`、提前結束 `:60`、標題 `:77`、ReopenDialog `:183-187`、異動紀錄表）
- Modify: `frontend/src/pages/sales-forecast/ReopenDialog.jsx`（送出函式改由 prop 傳入，預設維持 `reopenChannels`）
- Modify: `frontend/src/router.jsx`（`:49` 附近）
- Modify: `frontend/src/pages/sales-forecast/__tests__/ForecastConfigDetailPage.test.jsx`、`ReopenDialog.test.jsx`

**Interfaces:**
- Consumes: Task 4 `api/forecastPeriod.js`；Task 3 的 `FormDetailResponse.period`、`FormLogDTO.month`。
- Produces: 路由 `sales-forecast/period/:id` → `<ForecastConfigDetailPage kind="period" />`；`ReopenDialog` 新增可選 prop `onSubmit(payload)`（未提供時呼叫原本的 `reopenChannels(configId, payload)`）。

- [ ] **Step 1: 寫失敗測試**

`ForecastConfigDetailPage.test.jsx` 新增（`render` 時傳 `kind="period"`，mock `getPeriodDetail`、`getPeriodLogs`、`endPeriodReopen`、`reopenPeriod`）：
1. 標題顯示檔期名稱「2027 CNY」與涵蓋月份。
2. 異動紀錄多一欄「月份」，顯示 `2026/12`。
3. 某通路補登中時按「提前結束」→ 呼叫 `endPeriodReopen(5, '全聯')`。
4. 開放補登送出 → 呼叫 `reopenPeriod(5, { channels, expiresAt, reason })`。
既有單月測試維持通過（單月不顯示「月份」欄）。

`ReopenDialog.test.jsx` 新增：傳入 `onSubmit` 時送出呼叫 `onSubmit` 而非 `reopenChannels`。

- [ ] **Step 2: 跑測試確認失敗**

Run: `FE_TEST src/pages/sales-forecast/__tests__/ForecastConfigDetailPage.test.jsx src/pages/sales-forecast/__tests__/ReopenDialog.test.jsx` → FAIL。

- [ ] **Step 3: 實作**

- `ForecastConfigDetailPage({ kind = 'month' })`：`kind === 'period'` 時載入改用 `getPeriodDetail(id)`、`getPeriodLogs(id)`；標題用 `detail.period.name` 與 `YYYY/MM – YYYY/MM`；狀態與截止時間取 `detail.period`；提前結束呼叫 `endPeriodReopen(id, channel)`（以列的通路名稱）；`ReopenDialog` 傳 `onSubmit={(p) => reopenPeriod(id, p)}`、`month` 顯示檔期名稱；異動紀錄表加「月份」欄（`log.month` 轉 `YYYY/MM`），只在 period 顯示。單月行為不變。
- `ReopenDialog`：`handleSubmit` 改 `await (onSubmit ? onSubmit(payload) : reopenChannels(configId, payload))`。
- `router.jsx`：新增 `<Route path="sales-forecast/period/:id" element={<ForecastConfigDetailPage kind="period" />} />`（權限包裝比照既有 config 路由）。

- [ ] **Step 4: 跑測試確認通過**

Run: `FE_TEST`（全套）→ 全過。Run: `FE_LINT` 改動檔 → 無新增 error。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/sales-forecast/ForecastConfigDetailPage.jsx frontend/src/pages/sales-forecast/ReopenDialog.jsx \
  frontend/src/router.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastConfigDetailPage.test.jsx \
  frontend/src/pages/sales-forecast/__tests__/ReopenDialog.test.jsx
git commit -m "feat(F131): 檔期明細頁（通路狀態彙總、補登、異動紀錄含月份）"
```

---

### Task 6: 全套驗證、開發環境實測與規格狀態（主控執行）

- [ ] **Step 1: 後端全套**：`gradlew test --continue`（`-p sinker_test`，跑完 `down -v`）；失敗類別與數量不超過基線，F131 新測試類別全過。
- [ ] **Step 2: 前端全套與 lint**：`vitest run` 全過；`src/api src/pages/sales-forecast src/router.jsx` 與 `dev` 比對無新增 error。
- [ ] **Step 3: 開發環境實測**：`docker compose up -d --build`；確認 Flyway 套用 V40；以 admin：
  - `POST /api/sales-forecast/period` 建立「實測檔期」209901–209903 → 201；DB 有 3 筆 config 帶 `period_id`。
  - `POST /api/sales-forecast/config` 建 209902 → 400 含「已屬於檔期」。
  - `PUT /api/sales-forecast/period/{id}` `isClosed=true` → 3 個月 `is_closed=1` 且各有 `MANUAL_CLOSE` 紀錄。
  - 實測完成後刪除測試資料（先刪 `sales_forecast_form_log`／`sales_forecast_form_version`／`sales_forecast` 中 2099 月份資料，再刪 config，最後刪 period）。
- [ ] **Step 4: 規格狀態與 Commit**
```bash
git mv spec/feat/F131-forecast-period/status.todo spec/feat/F131-forecast-period/status.done
git commit -m "docs(F131): 任務完成"
```
