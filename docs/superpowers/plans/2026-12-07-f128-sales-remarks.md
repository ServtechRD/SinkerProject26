# F128 業務備註與生管備註（R1）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 業務備註可在新增／編輯填寫並記錄填寫人與日期；生管表單、生產表單、庫存銷量整合表單以唯讀方式顯示業務備註（2 則＋「＋N 則」，彈窗含填寫人與日期）；生管表單另有每列生管備註。

**Architecture:** V39 為業務列加 `remark_by`／`remark_at` 並新增 `sales_forecast_planner_remark`；新 `BusinessRemarkService` 即時收集某月各通路最新業務版本（含禮品）的備註供三個畫面共用；生管版本列不再承載業務備註；前端以共用 `RemarkCell`＋`RemarkListModal`（移至 `components/remark/`）顯示。

**Tech Stack:** Spring Boot 3.2 / JUnit 5 + Mockito 5 + TestContainers；React 19 / Vitest + RTL；MariaDB + Flyway。

**設計文件:** `docs/superpowers/specs/2026-12-07-r1-sales-remarks-design.md`；任務規格 `spec/feat/F128-sales-remark-input/`。

## Global Constraints

- 備註上限 200 字（新增／編輯 API 與生管備註）；訊息逐字：`remark must be at most 200 characters`、`planner_remark must be at most 200 characters`。Excel 上傳不加上限。
- `remark_by` 存 user id（BIGINT）；顯示姓名 = `users.full_name`，空則 `username`，查無使用者顯示 `-`。`remark_at` 用注入的 `java.time.Clock`（`Asia/Taipei`，`ClockConfig` 已提供 bean）取得 `LocalDateTime.now(clock)`。
- 更新備註語意：`remark == null` 不變更；trim 後為空 → 清除（remark、remark_by、remark_at 皆 null）；trim 後與原值不同 → 更新三者；相同 → 不動。
- 業務備註排序：依 `ChannelProperties.channels()` 順序，同通路銷售在前、禮品在後；跨月時先月份再通路。
- 顯示格式沿用 `remarkLabel`：`[通路/M月] 內容`；彈窗每則附 `填寫人 MM/DD`。
- 回覆、程式註解一律繁體中文；commit 訊息不加任何 Claude 署名或 `Co-Authored-By`。
- 分支 `feat/F128-sales-remarks`（自 `dev`）。不得 commit 到 `main`／`claude/intergration`／`dev`；不得 force push；本計畫不 push。
- `git add` 只加本任務列出的檔案；工作區既有的 `docker-compose.yml`、`Makefile` 改動與未追蹤檔絕不加入、不 stash、不還原。
- 不得修改既有 Flyway 遷移檔（V1–V38）；本計畫只新增 V39。
- 每個端點維持 `@PreAuthorize`；不得停用 JWT。
- 執行環境：專案在 WSL。指令用 PowerShell 工具：`wsl -d Ubuntu-24.04 bash -c "cd ~/SinkerProject26 && <指令>"`；不要用 Bash 工具呼叫 wsl。含 `$`、管線、多層引號的指令先寫成 `.sh` 到 scratchpad（`C:\Users\tzeha\AppData\Local\Temp\claude\83f86d35a11c9706\ec689810-bde4-440b-8290-2dde43d4a690\scratchpad\`），再用 `wsl -d Ubuntu-24.04 bash -c "tr -d '\r' < /mnt/c/Users/tzeha/AppData/Local/Temp/claude/83f86d35a11c9706/ec689810-bde4-440b-8290-2dde43d4a690/scratchpad/x.sh > ~/.sdd-scripts/x.sh && bash ~/.sdd-scripts/x.sh < /dev/null"` 執行（`< /dev/null` 必要：docker 會吃 stdin）。
- 測試指令簡寫（測試 compose 一律 `-p sinker_test`；開發環境 `sinkerproject26-*` 正在跑，不可對它下 `down`）：
  - `BE_UNIT "<pattern>"` = `docker compose -p sinker_test -f docker-compose.test.yml build backend_unit && docker compose -p sinker_test -f docker-compose.test.yml run --rm --no-deps backend_unit sh ./gradlew test --tests "<pattern>"`
  - `BE_IT "<pattern>"` = 同上但**不加** `--no-deps`；跑完 `docker compose -p sinker_test -f docker-compose.test.yml down -v`
  - `FE_TEST <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx vitest run <files>`
  - `FE_LINT <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx eslint <files>`
- 既有失敗基線（不必修，但不得增加）：後端 696 tests / 57 failed（ExcelTemplateServiceTest 1、FlywayMigrationTest 6、ForecastIntegrationControllerIntegrationTest 9、MaterialDemandControllerIntegrationTest 3、MaterialPurchaseControllerIntegrationTest 1、SalesForecastControllerIntegrationTest 19、SalesForecastUploadControllerIntegrationTest 18）；前端全套全過；ESLint 比對方式：改動檔與 `git show HEAD:<path>` 版本比較，不得新增 error（含測試檔）。
- Gradle 輸出精簡、不列每個測試：以 `BUILD SUCCESSFUL` 且 `grep " > .* FAILED"` 無本任務測試類別為通過證據。
- 長輸出存檔後只 grep `FAILED|tests completed|BUILD|Test Files|Tests `。

---

### Task 1: V39 遷移與 entity 欄位

**Files:**
- Create: `backend/src/main/resources/db/migration/V39__remark_author_and_planner_remark.sql`
- Create: `backend/src/main/java/com/sinker/app/entity/SalesForecastPlannerRemark.java`
- Create: `backend/src/main/java/com/sinker/app/repository/SalesForecastPlannerRemarkRepository.java`
- Create: `backend/src/test/java/com/sinker/app/migration/RemarkV39MigrationTest.java`
- Modify: `backend/src/main/java/com/sinker/app/entity/SalesForecast.java`（`remark` 欄位 `:39-40` 之後）
- Modify: `backend/src/main/java/com/sinker/app/entity/GiftSalesForecast.java`（`remark` 欄位 `:39-40` 之後）

**Interfaces:**
- Produces:
  - `SalesForecast`／`GiftSalesForecast`：`Long getRemarkBy()`、`setRemarkBy(Long)`、`LocalDateTime getRemarkAt()`、`setRemarkAt(LocalDateTime)`。
  - `SalesForecastPlannerRemark`（欄位 `Integer id, String month, Integer versionNo, String productCode, String remark, LocalDateTime createdAt`，標準 getter/setter）。
  - `SalesForecastPlannerRemarkRepository extends JpaRepository<SalesForecastPlannerRemark, Integer>`：
    - `List<SalesForecastPlannerRemark> findByMonthAndVersionNo(String month, Integer versionNo)`

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/migration/RemarkV39MigrationTest.java`：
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
class RemarkV39MigrationTest {

    @Autowired private JdbcTemplate jdbc;

    private int columnCount(String table, String column) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() " +
                "AND TABLE_NAME = ? AND COLUMN_NAME = ?", Integer.class, table, column);
    }

    @Test
    void remarkAuthorColumnsExist() {
        assertEquals(1, columnCount("sales_forecast", "remark_by"));
        assertEquals(1, columnCount("sales_forecast", "remark_at"));
        assertEquals(1, columnCount("gift_sales_forecast", "remark_by"));
        assertEquals(1, columnCount("gift_sales_forecast", "remark_at"));
    }

    @Test
    void plannerRemarkTableUniquePerMonthVersionProduct() {
        jdbc.update("DELETE FROM sales_forecast_planner_remark WHERE month = '209912'");
        jdbc.update("INSERT INTO sales_forecast_planner_remark (month, version_no, product_code, remark, created_at) " +
                "VALUES ('209912', 2, 'P1', '加量 50 箱', NOW())");
        org.junit.jupiter.api.Assertions.assertThrows(Exception.class, () -> jdbc.update(
                "INSERT INTO sales_forecast_planner_remark (month, version_no, product_code, remark, created_at) " +
                "VALUES ('209912', 2, 'P1', '重複', NOW())"));
        jdbc.update("DELETE FROM sales_forecast_planner_remark WHERE month = '209912'");
    }
}
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_IT "com.sinker.app.migration.RemarkV39MigrationTest"` → FAIL（欄位與表不存在）。

- [ ] **Step 3: 實作**

`V39__remark_author_and_planner_remark.sql`：
```sql
-- V39: R1 業務備註記錄填寫人與時間；生管每列備註另存（v4 第 7 頁）
ALTER TABLE sales_forecast
    ADD COLUMN remark_by BIGINT NULL AFTER remark,
    ADD COLUMN remark_at DATETIME NULL AFTER remark_by;

ALTER TABLE gift_sales_forecast
    ADD COLUMN remark_by BIGINT NULL AFTER remark,
    ADD COLUMN remark_at DATETIME NULL AFTER remark_by;

CREATE TABLE sales_forecast_planner_remark (
    id           INT          NOT NULL AUTO_INCREMENT,
    month        VARCHAR(7)   NOT NULL,
    version_no   INT          NOT NULL,
    product_code VARCHAR(50)  NOT NULL,
    remark       VARCHAR(200) NOT NULL,
    created_at   DATETIME     NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_planner_remark (month, version_no, product_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

`SalesForecast.java` 與 `GiftSalesForecast.java`（`remark` 欄位之後）：
```java
    /** 備註填寫人（users.id）；備註空白時為 null */
    @Column(name = "remark_by")
    private Long remarkBy;

    /** 備註填寫時間（台灣時間）；備註空白時為 null */
    @Column(name = "remark_at")
    private LocalDateTime remarkAt;
```
並補 getter/setter（風格比照同檔既有 getter/setter）。

`SalesForecastPlannerRemark.java`：
```java
package com.sinker.app.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/** 生管每列備註：某月某生管版本某品號一則（v4 R1「生管備註（修改原因）」） */
@Entity
@Table(name = "sales_forecast_planner_remark")
public class SalesForecastPlannerRemark {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(nullable = false, length = 7)
    private String month;

    @Column(name = "version_no", nullable = false)
    private Integer versionNo;

    @Column(name = "product_code", nullable = false, length = 50)
    private String productCode;

    @Column(nullable = false, length = 200)
    private String remark;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    public Integer getId() { return id; }
    public String getMonth() { return month; }
    public void setMonth(String month) { this.month = month; }
    public Integer getVersionNo() { return versionNo; }
    public void setVersionNo(Integer versionNo) { this.versionNo = versionNo; }
    public String getProductCode() { return productCode; }
    public void setProductCode(String productCode) { this.productCode = productCode; }
    public String getRemark() { return remark; }
    public void setRemark(String remark) { this.remark = remark; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
}
```

`SalesForecastPlannerRemarkRepository.java`：
```java
package com.sinker.app.repository;

import com.sinker.app.entity.SalesForecastPlannerRemark;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SalesForecastPlannerRemarkRepository extends JpaRepository<SalesForecastPlannerRemark, Integer> {

    List<SalesForecastPlannerRemark> findByMonthAndVersionNo(String month, Integer versionNo);
}
```

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_IT "com.sinker.app.migration.*"` → `RemarkV39MigrationTest` 2 個 PASS；`FlywayMigrationTest` 失敗不超過 6；`ChannelsV4MigrationTest` 全過。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/resources/db/migration/V39__remark_author_and_planner_remark.sql \
  backend/src/main/java/com/sinker/app/entity/SalesForecastPlannerRemark.java \
  backend/src/main/java/com/sinker/app/repository/SalesForecastPlannerRemarkRepository.java \
  backend/src/main/java/com/sinker/app/entity/SalesForecast.java \
  backend/src/main/java/com/sinker/app/entity/GiftSalesForecast.java \
  backend/src/test/java/com/sinker/app/migration/RemarkV39MigrationTest.java
git commit -m "feat(F128): V39 業務備註填寫人與時間欄位、生管每列備註表"
```

---

### Task 2: 業務備註寫入（上傳、新增、編輯；銷售與禮品）

**Files:**
- Create: `backend/src/main/java/com/sinker/app/service/RemarkWriter.java`
- Create: `backend/src/test/java/com/sinker/app/service/RemarkWriterTest.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/CreateForecastRequest.java`、`UpdateForecastRequest.java`
- Modify: `backend/src/main/java/com/sinker/app/service/SalesForecastService.java`（`createForecast :67-118`、`updateForecast :121-146`、建構子）
- Modify: `backend/src/main/java/com/sinker/app/service/GiftSalesForecastService.java`（`createForecast :62`、`updateForecast :109`、建構子）
- Modify: `backend/src/main/java/com/sinker/app/service/SalesForecastUploadService.java`（寫 remark `:158`、建構子）
- Modify: `backend/src/main/java/com/sinker/app/service/GiftSalesForecastUploadService.java`（寫 remark `:145`、建構子）
- Modify（測試）：`SalesForecastServiceTest`、`GiftSalesForecastServiceTest`、`SalesForecastUploadServiceTest`、`GiftSalesForecastUploadServiceTest`（建構方式＋新案例）；`backend/src/test/java/com/sinker/app/controller/SalesForecastControllerIntegrationTest.java`（201 字回 400）

**Interfaces:**
- Consumes: Task 1 的 `setRemarkBy`／`setRemarkAt`。
- Produces:
  - `CreateForecastRequest.remark`、`UpdateForecastRequest.remark`（`String`，`@Size(max = 200, message = "remark must be at most 200 characters")`，JSON 鍵 `remark`）。
  - `RemarkWriter`（`@Component`）：
    - `void onCreate(RemarkTarget target, String remark, Long userId)`
    - `void onUpdate(RemarkTarget target, String remark, Long userId)`
    - 介面 `com.sinker.app.entity.RemarkTarget { String getRemark(); void setRemark(String); void setRemarkBy(Long); void setRemarkAt(LocalDateTime); }`（放 entity 套件，避免 entity 依賴 service），由 `SalesForecast`、`GiftSalesForecast` `implements RemarkTarget`（兩者已有對應 getter/setter，加 `implements` 即可）。

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/service/RemarkWriterTest.java`：
```java
package com.sinker.app.service;

import com.sinker.app.entity.SalesForecast;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.*;

class RemarkWriterTest {

    // 2026-12-10 08:00 台灣時間
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-10T00:00:00Z"), ZoneId.of("Asia/Taipei"));
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 10, 8, 0);
    private final RemarkWriter writer = new RemarkWriter(CLOCK);

    private static SalesForecast withRemark(String remark, Long by, LocalDateTime at) {
        SalesForecast sf = new SalesForecast();
        sf.setRemark(remark);
        sf.setRemarkBy(by);
        sf.setRemarkAt(at);
        return sf;
    }

    @Test
    void onCreate_nonBlank_setsAuthorAndTime_trimmed() {
        SalesForecast sf = new SalesForecast();
        writer.onCreate(sf, "  9/30前需生產完成 ", 7L);
        assertEquals("9/30前需生產完成", sf.getRemark());
        assertEquals(7L, sf.getRemarkBy());
        assertEquals(NOW, sf.getRemarkAt());
    }

    @Test
    void onCreate_blankOrNull_leavesAllNull() {
        SalesForecast a = new SalesForecast();
        writer.onCreate(a, "   ", 7L);
        SalesForecast b = new SalesForecast();
        writer.onCreate(b, null, 7L);
        for (SalesForecast sf : new SalesForecast[]{a, b}) {
            assertNull(sf.getRemark());
            assertNull(sf.getRemarkBy());
            assertNull(sf.getRemarkAt());
        }
    }

    @Test
    void onUpdate_null_keepsEverything() {
        LocalDateTime old = LocalDateTime.of(2026, 12, 1, 9, 0);
        SalesForecast sf = withRemark("舊", 3L, old);
        writer.onUpdate(sf, null, 7L);
        assertEquals("舊", sf.getRemark());
        assertEquals(3L, sf.getRemarkBy());
        assertEquals(old, sf.getRemarkAt());
    }

    @Test
    void onUpdate_blank_clearsAll() {
        SalesForecast sf = withRemark("舊", 3L, LocalDateTime.of(2026, 12, 1, 9, 0));
        writer.onUpdate(sf, "  ", 7L);
        assertNull(sf.getRemark());
        assertNull(sf.getRemarkBy());
        assertNull(sf.getRemarkAt());
    }

    @Test
    void onUpdate_sameText_keepsAuthorAndTime() {
        LocalDateTime old = LocalDateTime.of(2026, 12, 1, 9, 0);
        SalesForecast sf = withRemark("舊", 3L, old);
        writer.onUpdate(sf, " 舊 ", 7L);
        assertEquals(3L, sf.getRemarkBy());
        assertEquals(old, sf.getRemarkAt());
    }

    @Test
    void onUpdate_changedText_updatesAll() {
        SalesForecast sf = withRemark("舊", 3L, LocalDateTime.of(2026, 12, 1, 9, 0));
        writer.onUpdate(sf, "新", 7L);
        assertEquals("新", sf.getRemark());
        assertEquals(7L, sf.getRemarkBy());
        assertEquals(NOW, sf.getRemarkAt());
    }
}
```

另新增（既有測試檔內）：
- `SalesForecastServiceTest`、`GiftSalesForecastServiceTest`：`createForecast` 帶 `remark` 後存入實體的 remark 為該值、`remarkBy` 為呼叫者 userId；`updateForecast` 帶 `remark = null` 時儲存的實體 remark 不變（用 `ArgumentCaptor` 取 `save` 的參數斷言）。
- `SalesForecastUploadServiceTest`、`GiftSalesForecastUploadServiceTest`：上傳一列有備註、一列空白，存檔實體前者 `remarkBy` = 上傳者 userId 且 `remarkAt` 非 null、後者兩者 null。
- `SalesForecastControllerIntegrationTest`：新增測試 `createForecast_remarkTooLong_badRequest`：以現有測試的 token 與月份設定方式，`POST /api/sales-forecast` 送 201 字 `remark`（`"字".repeat(201)`），期望 400 且 `$.message` 為 `remark must be at most 200 characters`。（此類別有 19 個既有失敗；若新測試因既有 setUp 問題無法執行，在報告說明並改在 `SalesForecastServiceTest` 以 Bean Validation `Validator` 驗證 `CreateForecastRequest` 的 201 字違規訊息。）

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.RemarkWriterTest"` → 編譯失敗（`RemarkWriter` 不存在）。

- [ ] **Step 3: 實作**

`backend/src/main/java/com/sinker/app/service/RemarkWriter.java`：
```java
package com.sinker.app.service;

import com.sinker.app.entity.RemarkTarget;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.Objects;

/**
 * 業務備註寫入規則（v4 R1）：記錄填寫人與時間。
 * 更新時 null 不變更、空白清除、文字相同不動填寫人與時間。
 */
@Component
public class RemarkWriter {

    private final Clock clock;

    public RemarkWriter(Clock clock) {
        this.clock = clock;
    }

    public void onCreate(RemarkTarget target, String remark, Long userId) {
        String text = normalize(remark);
        target.setRemark(text);
        target.setRemarkBy(text == null ? null : userId);
        target.setRemarkAt(text == null ? null : LocalDateTime.now(clock));
    }

    public void onUpdate(RemarkTarget target, String remark, Long userId) {
        if (remark == null) {
            return;
        }
        String text = normalize(remark);
        if (Objects.equals(text, normalize(target.getRemark()))) {
            return;
        }
        onCreate(target, text, userId);
    }

    private static String normalize(String remark) {
        if (remark == null) return null;
        String t = remark.trim();
        return t.isEmpty() ? null : t;
    }
}
```

新增 `backend/src/main/java/com/sinker/app/entity/RemarkTarget.java`：
```java
package com.sinker.app.entity;

import java.time.LocalDateTime;

/** 可寫入業務備註的實體（SalesForecast、GiftSalesForecast），供 RemarkWriter 套用填寫人與時間規則 */
public interface RemarkTarget {
    String getRemark();
    void setRemark(String remark);
    void setRemarkBy(Long remarkBy);
    void setRemarkAt(LocalDateTime remarkAt);
}
```
`SalesForecast.java`、`GiftSalesForecast.java`：類別宣告加 `implements RemarkTarget`（同套件，不需 import）。

`CreateForecastRequest.java`、`UpdateForecastRequest.java` 各加：
```java
    @Size(max = 200, message = "remark must be at most 200 characters")
    private String remark;

    public String getRemark() { return remark; }
    public void setRemark(String remark) { this.remark = remark; }
```
（若該 DTO 用 `@JsonProperty` 標欄位，比照加 `@JsonProperty("remark")`；補 `jakarta.validation.constraints.Size` import。）確認 controller 對這兩個 request 已有 `@Valid`（F129 已修正 @Valid 失敗回 400）；若沒有，加上。

`SalesForecastService`／`GiftSalesForecastService`：
- 建構子最後加 `RemarkWriter remarkWriter` 存成欄位。
- `createForecast`：建立實體後、`save` 前呼叫 `remarkWriter.onCreate(entity, request.getRemark(), userId);`（`userId` 為方法既有參數）。
- `updateForecast`：改數量後、`save` 前呼叫 `remarkWriter.onUpdate(entity, request.getRemark(), userId);`。

`SalesForecastUploadService`／`GiftSalesForecastUploadService`：
- 建構子最後加 `RemarkWriter remarkWriter`。
- 原 `entity.setRemark(...)`（`:158`／`:145`）改為 `remarkWriter.onCreate(entity, <原本傳給 setRemark 的值>, userId);`（`userId` 為上傳方法既有參數，見 `:64-65`）。

測試建構方式：上述 4 個 service 測試若用 `@InjectMocks`，加 `@Spy private RemarkWriter remarkWriter = new RemarkWriter(Clock.fixed(Instant.parse("2026-12-10T00:00:00Z"), ZoneId.of("Asia/Taipei")));`；若用 `new Xxx(...)`，最後補同樣的實例。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.*"` → 全過（`ExcelTemplateServiceTest` 既有 1 失敗除外）。
Run: `BE_IT "com.sinker.app.controller.SalesForecast*"` → 失敗數不超過基線（SalesForecastControllerIntegrationTest 19、SalesForecastUploadControllerIntegrationTest 18），新測試的結果另外列出。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/service/RemarkWriter.java \
  backend/src/main/java/com/sinker/app/entity/RemarkTarget.java \
  backend/src/main/java/com/sinker/app/entity/SalesForecast.java \
  backend/src/main/java/com/sinker/app/entity/GiftSalesForecast.java \
  backend/src/main/java/com/sinker/app/dto/forecast/CreateForecastRequest.java \
  backend/src/main/java/com/sinker/app/dto/forecast/UpdateForecastRequest.java \
  backend/src/main/java/com/sinker/app/service/SalesForecastService.java \
  backend/src/main/java/com/sinker/app/service/GiftSalesForecastService.java \
  backend/src/main/java/com/sinker/app/service/SalesForecastUploadService.java \
  backend/src/main/java/com/sinker/app/service/GiftSalesForecastUploadService.java \
  backend/src/test/java/com/sinker/app/service/RemarkWriterTest.java \
  backend/src/test/java/com/sinker/app/service/SalesForecastServiceTest.java \
  backend/src/test/java/com/sinker/app/service/GiftSalesForecastServiceTest.java \
  backend/src/test/java/com/sinker/app/service/SalesForecastUploadServiceTest.java \
  backend/src/test/java/com/sinker/app/service/GiftSalesForecastUploadServiceTest.java \
  backend/src/test/java/com/sinker/app/controller/SalesForecastControllerIntegrationTest.java
git commit -m "feat(F128): 業務備註可於新增與編輯填寫，並記錄填寫人與時間"
```
（若 controller 補了 `@Valid`，一併加入 commit。）

---

### Task 3: BusinessRemarkService（業務備註即時收集）

**Files:**
- Create: `backend/src/main/java/com/sinker/app/service/BusinessRemarkService.java`
- Create: `backend/src/test/java/com/sinker/app/service/BusinessRemarkServiceTest.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/ChannelRemarkDTO.java`

**Interfaces:**
- Consumes: Task 1 `getRemarkBy()`／`getRemarkAt()`；`ChannelProperties.channels()`；既有 `SalesForecastRepository.findDistinctBusinessVersionsByMonthAndChannel(month, channel)`、`findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, version)`、`GiftSalesForecastRepository.findLatestByMonthAndChannel(month, channel)`、`UserRepository.findAllById(Iterable<Long>)`。
- Produces:
  - `ChannelRemarkDTO` 新增 `author`（String，JSON `author`）、`at`（`LocalDateTime`，JSON `at`）及 5 參數建構子 `ChannelRemarkDTO(String channel, String month, String text, String author, LocalDateTime at)`；原 3 參數建構子保留。
  - `BusinessRemarkService.collect(String month)` → `Map<String, List<ChannelRemarkDTO>>`，鍵為品號（`product_code`），只含有備註的品號；`LinkedHashMap`。

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/service/BusinessRemarkServiceTest.java`：
```java
package com.sinker.app.service;

import com.sinker.app.config.TestChannels;
import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.User;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class BusinessRemarkServiceTest {

    private static final String M = "202612";
    @Mock private SalesForecastRepository forecastRepository;
    @Mock private GiftSalesForecastRepository giftRepository;
    @Mock private UserRepository userRepository;
    private BusinessRemarkService service;

    @BeforeEach
    void setUp() {
        service = new BusinessRemarkService(forecastRepository, giftRepository, userRepository, TestChannels.PROPS);
        when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(eq(M), anyString())).thenReturn(List.of());
        when(giftRepository.findLatestByMonthAndChannel(eq(M), anyString())).thenReturn(List.of());
    }

    private static SalesForecast sf(String channel, String code, String remark, Long by) {
        SalesForecast s = new SalesForecast();
        s.setMonth(M); s.setChannel(channel); s.setProductCode(code); s.setRemark(remark);
        s.setRemarkBy(by); s.setRemarkAt(by == null ? null : LocalDateTime.of(2026, 12, 8, 17, 40));
        return s;
    }

    private static GiftSalesForecast gift(String channel, String code, String remark, Long by) {
        GiftSalesForecast g = new GiftSalesForecast();
        g.setMonth(M); g.setChannel(channel); g.setProductCode(code); g.setRemark(remark);
        g.setRemarkBy(by); g.setRemarkAt(by == null ? null : LocalDateTime.of(2026, 12, 9, 11, 2));
        return g;
    }

    private void business(String channel, String version, SalesForecast... rows) {
        when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(M, channel)).thenReturn(List.of(version));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(M, channel, version))
                .thenReturn(List.of(rows));
    }

    private static User user(long id, String fullName, String username) {
        User u = new User();
        u.setId(id); u.setFullName(fullName); u.setUsername(username);
        return u;
    }

    @Test
    void collect_ordersByChannelSalesBeforeGift_withAuthorAndDate() {
        business("全聯", "v2", sf("全聯", "P1", "12月替換新品", 7L));
        business("康達盛通", "v1", sf("康達盛通", "P1", "門市改裝", 8L), sf("康達盛通", "P2", "  ", null));
        when(giftRepository.findLatestByMonthAndChannel(M, "全聯")).thenReturn(List.of(gift("全聯", "P1", "禮盒另計", 7L)));
        when(userRepository.findAllById(any())).thenReturn(List.of(user(7L, "王小明", "sales"), user(8L, null, "lin")));

        Map<String, List<ChannelRemarkDTO>> result = service.collect(M);

        assertEquals(List.of("P1"), List.copyOf(result.keySet()));
        List<ChannelRemarkDTO> p1 = result.get("P1");
        // 通路順序：康達盛通(2) 在 全聯(7) 之前；同通路銷售在前、禮品在後
        assertEquals(List.of("康達盛通", "全聯", "全聯"), p1.stream().map(ChannelRemarkDTO::getChannel).toList());
        assertEquals(List.of("門市改裝", "12月替換新品", "禮盒另計"), p1.stream().map(ChannelRemarkDTO::getText).toList());
        assertEquals("lin", p1.get(0).getAuthor());
        assertEquals("王小明", p1.get(1).getAuthor());
        assertEquals(M, p1.get(1).getMonth());
        assertEquals(LocalDateTime.of(2026, 12, 8, 17, 40), p1.get(1).getAt());
    }

    @Test
    void collect_usesLatestBusinessVersionOnly() {
        when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(M, "全聯")).thenReturn(List.of("v3", "v2"));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(M, "全聯", "v3"))
                .thenReturn(List.of(sf("全聯", "P1", "最新", 7L)));
        when(userRepository.findAllById(any())).thenReturn(List.of(user(7L, "王小明", "sales")));

        Map<String, List<ChannelRemarkDTO>> result = service.collect(M);

        assertEquals("最新", result.get("P1").get(0).getText());
        verify(forecastRepository, never()).findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(M, "全聯", "v2");
    }

    @Test
    void collect_missingUserOrNullAuthor_showsDash() {
        business("全聯", "v1", sf("全聯", "P1", "無填寫人", null), sf("全聯", "P2", "使用者已刪", 99L));
        when(userRepository.findAllById(any())).thenReturn(List.of());

        Map<String, List<ChannelRemarkDTO>> result = service.collect(M);

        assertEquals("-", result.get("P1").get(0).getAuthor());
        assertEquals("-", result.get("P2").get(0).getAuthor());
    }
}
```
（`User` 的 setter 名稱以實體為準；若 `id` 沒有 setter，以反射或 Mockito `mock(User.class)` 回傳 `getId()`、`getFullName()`、`getUsername()`。）

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.BusinessRemarkServiceTest"` → 編譯失敗。

- [ ] **Step 3: 實作**

`ChannelRemarkDTO.java` 加欄位、建構子、getter/setter：
```java
    @JsonProperty("author")
    private String author;
    @JsonProperty("at")
    private LocalDateTime at;

    public ChannelRemarkDTO(String channel, String month, String text, String author, LocalDateTime at) {
        this(channel, month, text);
        this.author = author;
        this.at = at;
    }

    public String getAuthor() { return author; }
    public void setAuthor(String author) { this.author = author; }
    public LocalDateTime getAt() { return at; }
    public void setAt(LocalDateTime at) { this.at = at; }
```
（類別註解補「author／at 為業務備註的填寫人姓名與時間」；補 `java.time.LocalDateTime` import。）

`backend/src/main/java/com/sinker/app/service/BusinessRemarkService.java`：
```java
package com.sinker.app.service;

import com.sinker.app.config.ChannelProperties;
import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.User;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;

/**
 * 業務備註即時收集（v4 R1）：某月各通路最新業務版本（排除生管版本 form_v*）＋禮品最新版中有備註的列。
 * 供生管表單、生產表單、庫存銷量預估量整合表單共用；結果依通路清單排序，同通路銷售在前、禮品在後。
 */
@Service
public class BusinessRemarkService {

    private final SalesForecastRepository forecastRepository;
    private final GiftSalesForecastRepository giftRepository;
    private final UserRepository userRepository;
    private final ChannelProperties channelProperties;

    public BusinessRemarkService(SalesForecastRepository forecastRepository,
                                 GiftSalesForecastRepository giftRepository,
                                 UserRepository userRepository,
                                 ChannelProperties channelProperties) {
        this.forecastRepository = forecastRepository;
        this.giftRepository = giftRepository;
        this.userRepository = userRepository;
        this.channelProperties = channelProperties;
    }

    private record Raw(String productCode, String channel, String text, Long by, LocalDateTime at) {
    }

    /** 回傳 品號 → 該品號的業務備註（只含有備註的品號） */
    @Transactional(readOnly = true)
    public Map<String, List<ChannelRemarkDTO>> collect(String month) {
        List<Raw> raws = new ArrayList<>();
        for (String channel : channelProperties.channels()) {
            List<String> versions = forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(month, channel);
            if (!versions.isEmpty()) {
                for (SalesForecast r : forecastRepository
                        .findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, versions.get(0))) {
                    add(raws, r.getProductCode(), channel, r.getRemark(), r.getRemarkBy(), r.getRemarkAt());
                }
            }
            for (GiftSalesForecast g : giftRepository.findLatestByMonthAndChannel(month, channel)) {
                add(raws, g.getProductCode(), channel, g.getRemark(), g.getRemarkBy(), g.getRemarkAt());
            }
        }
        Map<Long, String> names = names(raws);
        Map<String, List<ChannelRemarkDTO>> result = new LinkedHashMap<>();
        for (Raw r : raws) {
            String author = r.by() == null ? "-" : names.getOrDefault(r.by(), "-");
            result.computeIfAbsent(r.productCode(), k -> new ArrayList<>())
                    .add(new ChannelRemarkDTO(r.channel(), month, r.text(), author, r.at()));
        }
        return result;
    }

    private static void add(List<Raw> raws, String productCode, String channel, String remark, Long by, LocalDateTime at) {
        if (productCode == null || remark == null || remark.isBlank()) return;
        raws.add(new Raw(productCode, channel, remark.trim(), by, at));
    }

    private Map<Long, String> names(List<Raw> raws) {
        Set<Long> ids = new HashSet<>();
        for (Raw r : raws) if (r.by() != null) ids.add(r.by());
        Map<Long, String> names = new HashMap<>();
        if (ids.isEmpty()) return names;
        for (User u : userRepository.findAllById(ids)) {
            String full = u.getFullName();
            names.put(u.getId(), full != null && !full.isBlank() ? full : u.getUsername());
        }
        return names;
    }
}
```
（`UserRepository` 的 ID 型別以實體為準；若 `User.id` 是 `Long` 以外的型別，調整 `names` 的鍵型別與轉換，並在報告說明。）

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.BusinessRemarkServiceTest"` → PASS；`BE_UNIT "com.sinker.app.service.FormSummaryServiceTest"` 仍全過（`ChannelRemarkDTO` 只新增欄位）。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/service/BusinessRemarkService.java \
  backend/src/main/java/com/sinker/app/dto/forecast/ChannelRemarkDTO.java \
  backend/src/test/java/com/sinker/app/service/BusinessRemarkServiceTest.java
git commit -m "feat(F128): 新增業務備註即時收集服務（含填寫人與日期）"
```

---

### Task 4: 生管表單後端（業務備註來源、生管每列備註）

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/FormSummaryRowDTO.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/SaveFormSummaryVersionRequest.java`（`FormSummaryRowEditDTO`）
- Modify: `backend/src/main/java/com/sinker/app/service/FormSummaryService.java`（建構子 `:53-58`、`getFormSummaryByVersion :111-229`、`createFormVersion1Snapshot :242-290`、`writeFormVersionRows :293-324`、`saveFormSummaryVersion :327-396`、`mergeReopenedChannels :414-453`、`getFormSummaryLegacy :483-580`）
- Modify: `backend/src/test/java/com/sinker/app/service/FormSummaryServiceTest.java`

**Interfaces:**
- Consumes: Task 1 `SalesForecastPlannerRemarkRepository`、`SalesForecastPlannerRemark`；Task 3 `BusinessRemarkService.collect(month)`。
- Produces:
  - `FormSummaryRowDTO.remarks`（`List<ChannelRemarkDTO>`，JSON `remarks`）＝業務備註；新增 `plannerRemark`（String，JSON `planner_remark`）。
  - `SaveFormSummaryVersionRequest.FormSummaryRowEditDTO`：移除 `remarks`，新增 `plannerRemark`（String，JSON `planner_remark`，`@Size(max = 200, message = "planner_remark must be at most 200 characters")`）；外層 `rows` 加 `@Valid` 讓巢狀驗證生效。

- [ ] **Step 1: 改測試（先表達新行為）**

`FormSummaryServiceTest.java`：
- 新增 `@Mock private BusinessRemarkService businessRemarkService;`、`@Mock private SalesForecastPlannerRemarkRepository plannerRemarkRepository;`（`@InjectMocks` 會注入）。
- 移除或改寫 F126 的「各通路備註寫回」「備註依通路收集」相關測試（例：`saveFormSummaryVersion_writesEachChannelRemarkToItsOwnRow`、`getFormSummaryByVersion_returnsRemarksPerChannelInChannelOrder`、第 1 版快照帶備註的斷言），改為以下新案例：
  1. `getFormSummaryByVersion_remarksFromBusinessService`：`when(businessRemarkService.collect(MONTH)).thenReturn(Map.of("P001", List.of(new ChannelRemarkDTO("全聯", MONTH, "業務原文", "王小明", null))))`，生管版本列的 remark 設成「生管版本列舊備註」；斷言回傳列 `getRemarks()` 只有「業務原文」。
  2. `getFormSummaryByVersion_returnsPlannerRemarkOfThatVersion`：`plannerRemarkRepository.findByMonthAndVersionNo(MONTH, 2)` 回傳 P001 的「加量 50 箱」；斷言該列 `getPlannerRemark()` 為「加量 50 箱」，其他品號為 null。
  3. `createFormVersion1Snapshot_doesNotCopyBusinessRemark`：業務列有 remark；`verify(forecastRepository, atLeastOnce()).save(argThat(sf -> sf.getVersion().startsWith("form_v") && sf.getRemark() == null))`，且沒有任何 form_v 列的 remark 非 null。
  4. `saveFormSummaryVersion_savesNonBlankPlannerRemarksForNewVersion`：兩列，一列 `planner_remark = " 加量 "`、一列空白；斷言 `plannerRemarkRepository.save` 只被呼叫 1 次，參數 month/versionNo/productCode/remark = MONTH/3/P001/「加量」；form_v 列 remark 皆 null。
  5. `mergeReopenedChannels_copiesPreviousPlannerRemarks`：上一版（N）有 P001「加量」；合併後 `plannerRemarkRepository.save` 收到 versionNo = N+1、P001「加量」。
- 依新的 DTO 調整其他測試中建立 `FormSummaryRowEditDTO` 的程式（`setRemarks(...)` 改 `setPlannerRemark(...)`）。

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.FormSummaryServiceTest"` → 編譯失敗或新案例 FAIL。

- [ ] **Step 3: 實作**

1. `FormSummaryRowDTO`：保留 `remarks`（註解改為「業務備註（自動帶入），來源 BusinessRemarkService」），新增：
   ```java
       /** 生管備註（修改原因）：此版本此品號的生管每列備註 */
       @JsonProperty("planner_remark")
       private String plannerRemark;
   ```
   與 getter/setter。
2. `SaveFormSummaryVersionRequest.FormSummaryRowEditDTO`：刪 `remarks` 欄位與 getter/setter，新增：
   ```java
           @Size(max = 200, message = "planner_remark must be at most 200 characters")
           @JsonProperty("planner_remark")
           private String plannerRemark;
   ```
   外層 `rows` 欄位加 `@Valid`（`jakarta.validation.Valid`）。
3. `FormSummaryService` 建構子最後加 `BusinessRemarkService businessRemarkService, SalesForecastPlannerRemarkRepository plannerRemarkRepository`。
4. 讀取（`getFormSummaryByVersion`、`getFormSummaryLegacy`）：組好 rows 後，
   - `Map<String, List<ChannelRemarkDTO>> business = businessRemarkService.collect(month);`，每列 `row.setRemarks(business.getOrDefault(row.getProductCode(), List.of()))`，取代原本由 `remarksByKey`／`collectRemark`／`toRemarkList` 組 remarks 的邏輯。
   - `getFormSummaryByVersion` 另外：`Map<String, String> planner = plannerRemarkRepository.findByMonthAndVersionNo(month, versionNo).stream().collect(toMap(SalesForecastPlannerRemark::getProductCode, SalesForecastPlannerRemark::getRemark))`，每列 `row.setPlannerRemark(planner.get(row.getProductCode()))`。
5. 寫入版本列（`writeFormVersionRows`、`saveFormSummaryVersion`）：生管版本列 `sf.setRemark(null)`；移除 `remarksByKey`／`remarksByRow` 傳遞。之後若 `collectRemark`、`toRemarkList`、`remarksByKey` 參數已無使用者，一併刪除（`grep -n "collectRemark\|toRemarkList\|remarksByKey\|remarksByRow" FormSummaryService.java` 應無輸出）。
6. `saveFormSummaryVersion`：存完新版本列後，對每列 `plannerRemark` trim 後非空者 `plannerRemarkRepository.save(new SalesForecastPlannerRemark(...))`（month、versionNo = nextNo、productCode、remark、createdAt = `LocalDateTime.now()`，與同方法其他時間取法一致）。
7. `mergeReopenedChannels`：建立新版本（nextNo）後，把 `plannerRemarkRepository.findByMonthAndVersionNo(month, 上一版號)` 每筆複製成 versionNo = nextNo 存入。
8. `collectBusinessLatest` 內原本收集 remark 的呼叫移除（數量邏輯不變）。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.*"` → 全過（`ExcelTemplateServiceTest` 既有 1 失敗除外）。
Run: `BE_IT "com.sinker.app.controller.ReopenFlowIntegrationTest"` → 全過。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/dto/forecast/FormSummaryRowDTO.java \
  backend/src/main/java/com/sinker/app/dto/forecast/SaveFormSummaryVersionRequest.java \
  backend/src/main/java/com/sinker/app/service/FormSummaryService.java \
  backend/src/test/java/com/sinker/app/service/FormSummaryServiceTest.java
git commit -m "feat(F128): 生管表單業務備註改即時讀業務資料，新增生管每列備註"
```

---

### Task 5: 前端共用備註元件與業務端輸入

**Files:**
- Create: `frontend/src/components/remark/RemarkCell.jsx`
- Create: `frontend/src/components/remark/Remark.css`
- Create: `frontend/src/components/remark/__tests__/RemarkCell.test.jsx`
- Move: `frontend/src/pages/sales-forecast/RemarkListModal.jsx` → `frontend/src/components/remark/RemarkListModal.jsx`
- Move: `frontend/src/pages/sales-forecast/remarkUtils.js` → `frontend/src/components/remark/remarkUtils.js`
- Modify: `frontend/src/pages/sales-forecast/ForecastList.css`（搬出 `.forecast-remark-modal*`、`.forecast-remark-line`、`.forecast-remark-label`、`.forecast-remark-input` 規則到 `Remark.css`）
- Modify: `frontend/src/pages/sales-forecast/ForecastListPage.jsx`（只改 import 路徑；欄位改動在 Task 6）
- Modify: `frontend/src/components/forecast/AddItemDialog.jsx`、`frontend/src/components/forecast/__tests__/AddItemDialog.test.jsx`
- Modify: `frontend/src/pages/sales-forecast/ForecastUploadPage.jsx`（`startEditing :335-340`、`saveEdit :347-364`、編輯格 `:693-712`、備註格 `:717`）、`frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx`
- Modify: `frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx`（同上對應位置）

**Interfaces:**
- Produces:
  - `RemarkCell({ remarks, title })`：預設匯出；`remarks` 為 `{channel, month, text, author, at}` 陣列。
  - `RemarkListModal({ title, remarks, onClose })`（移除 `onChangeText`，唯讀）。
  - `remarkUtils.js` 匯出不變：`remarkLabel`、`remarksToText`、`csvCell`、`downloadCsv`；新增 `remarkMeta(r)` → `'王小明 12/08'`（`at` 為空時只回 author，author 為空回 `''`）。

- [ ] **Step 1: 寫失敗測試**

`frontend/src/components/remark/__tests__/RemarkCell.test.jsx`：
```jsx
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RemarkCell from '../RemarkCell'

const r = (channel, text, author = '王小明', at = '2026-12-08T17:40:00') => ({ channel, month: '202612', text, author, at })

describe('RemarkCell', () => {
  it('無備註顯示 -', () => {
    render(<RemarkCell remarks={[]} title="品名" />)
    expect(screen.getByText('-')).toBeInTheDocument()
  })

  it('2 則直接顯示、不出現 ＋N 則', () => {
    render(<RemarkCell remarks={[r('全聯', '12月替換新品'), r('愛買', '門市改裝')]} title="品名" />)
    expect(screen.getByText('[全聯/12月]')).toBeInTheDocument()
    expect(screen.getByText('[愛買/12月]')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /則/ })).not.toBeInTheDocument()
  })

  it('3 則顯示前 2 則與 ＋1 則，點開列出全部含填寫人與日期', async () => {
    render(<RemarkCell remarks={[r('全聯', 'A'), r('愛買', 'B', '林志豪', '2026-12-09T10:00:00'), r('7-11', 'C', '張雅婷')]} title="蒟蒻椰果-荔枝" />)
    expect(screen.queryByText('[7-11/12月]')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '＋1 則' }))
    const dialog = screen.getByRole('dialog', { name: '備註' })
    expect(dialog).toHaveTextContent('[7-11/12月]')
    expect(dialog).toHaveTextContent('林志豪 12/09')
    expect(dialog).toHaveTextContent('張雅婷 12/08')
    expect(dialog).toHaveTextContent('蒟蒻椰果-荔枝')
  })
})
```

`AddItemDialog.test.jsx` 新增：填入「備註」輸入框（label 含「備註」）後送出，`createForecastItem`（或該測試 mock 的送出函式）收到的 payload 含 `remark: '9/30前需生產完成'`；輸入框 `maxLength` 為 200。

`ForecastUploadPage.test.jsx` 新增：進入某列編輯，備註格出現輸入框並帶入原備註；修改數量與備註後按「儲存」，`updateForecastItem` 收到 `(id, { quantity: <數字>, remark: '<新備註>' })`（第二參數形狀以現有呼叫為準）。

- [ ] **Step 2: 跑測試確認失敗**

Run: `FE_TEST src/components/remark/__tests__/RemarkCell.test.jsx src/components/forecast/__tests__/AddItemDialog.test.jsx src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx` → FAIL。

- [ ] **Step 3: 實作**

1. `git mv` 兩個檔到 `frontend/src/components/remark/`，更新所有 import（`grep -rn "RemarkListModal\|remarkUtils" frontend/src` 逐一修正，含測試）。
2. `remarkUtils.js` 新增：
   ```js
   /** 備註填寫人與日期，如「王小明 12/08」；at 為 ISO 字串 */
   export function remarkMeta(r) {
     const author = r.author ?? ''
     if (!r.at) return author
     const d = String(r.at).slice(5, 10).replace('-', '/')
     return author ? `${author} ${d}` : d
   }
   ```
3. `RemarkListModal.jsx` 改為唯讀並顯示填寫人與日期：
   ```jsx
   import { remarkLabel, remarkMeta } from './remarkUtils'
   import './Remark.css'

   /** 備註彈窗（唯讀）：逐行列出 [通路/M月] 內容 與 填寫人、日期 */
   export default function RemarkListModal({ title, remarks, onClose }) {
     return (
       <div className="forecast-remark-modal-overlay" onClick={onClose} role="presentation">
         <div className="forecast-remark-modal" role="dialog" aria-label="備註" onClick={(e) => e.stopPropagation()}>
           <div className="forecast-remark-modal-header">
             <h3>{title}</h3>
             <button type="button" className="forecast-remark-modal-close" onClick={onClose} aria-label="關閉">×</button>
           </div>
           <ul className="forecast-remark-modal-list">
             {remarks.map((r, i) => (
               <li key={`${r.month}-${r.channel}-${i}`} className="forecast-remark-line">
                 <span className="forecast-remark-label">{remarkLabel(r)}</span>
                 <span>{r.text}</span>
                 {remarkMeta(r) && <span className="forecast-remark-meta">{remarkMeta(r)}</span>}
               </li>
             ))}
           </ul>
         </div>
       </div>
     )
   }
   ```
4. `RemarkCell.jsx`：
   ```jsx
   import { useState } from 'react'
   import RemarkListModal from './RemarkListModal'
   import { remarkLabel } from './remarkUtils'
   import './Remark.css'

   const VISIBLE = 2

   /** 業務備註儲存格：最多直接顯示 2 則，其餘收合為「＋N 則」，點開看全部（含填寫人與日期） */
   export default function RemarkCell({ remarks, title }) {
     const [open, setOpen] = useState(false)
     const list = remarks ?? []
     if (list.length === 0) return <span>-</span>
     const hidden = list.length - VISIBLE
     return (
       <div className="remark-cell">
         {list.slice(0, VISIBLE).map((r, i) => (
           <div key={`${r.month}-${r.channel}-${i}`} className="remark-cell-line">
             <span className="forecast-remark-label">{remarkLabel(r)}</span> {r.text}
           </div>
         ))}
         {hidden > 0 && (
           <button type="button" className="btn btn--small btn--outline" onClick={() => setOpen(true)}>
             {`＋${hidden} 則`}
           </button>
         )}
         {open && <RemarkListModal title={title} remarks={list} onClose={() => setOpen(false)} />}
       </div>
     )
   }
   ```
5. `Remark.css`：搬入 `ForecastList.css` 中 `.forecast-remark-modal-overlay`、`.forecast-remark-modal`、`.forecast-remark-modal-header`、`.forecast-remark-modal-close`、`.forecast-remark-modal-list`、`.forecast-remark-line`、`.forecast-remark-label` 規則（從 `ForecastList.css` 刪除；`.forecast-remark-input` 已無使用者則刪除），並新增：
   ```css
   .forecast-remark-meta { margin-left: 8px; color: #888; font-size: 12px; }
   .remark-cell-line { white-space: normal; font-size: 13px; line-height: 1.5; }
   .remark-cell .btn { margin-top: 2px; }
   ```
6. `ForecastListPage.jsx`：只改 import 路徑為 `../../components/remark/...`；若仍傳 `onChangeText` 給 `RemarkListModal`，暫時保留呼叫但該 prop 已無作用（Task 6 會改寫此頁備註欄）。
7. `AddItemDialog.jsx`：表單狀態加 `remark: ''`；在數量欄之後加：
   ```jsx
   <div className="form-group">
     <label htmlFor="add-item-remark">備註（選填，200 字內）</label>
     <textarea id="add-item-remark" className="form-input" rows={2} maxLength={200}
       value={form.remark} onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))} />
     <div className="form-hint">{form.remark.length} / 200</div>
   </div>
   ```
   payload 加 `remark: form.remark`（實際 state 變數名以檔案為準）。
8. `ForecastUploadPage.jsx`、`GiftForecastUploadPage.jsx`：
   - 編輯狀態除數量外加 `editRemark`；`startEditing` 帶入 `item.remark ?? ''`。
   - 編輯中的列，備註格（原 `:717` 唯讀）改為 `<input className="form-input" maxLength={200} aria-label="備註" value={editRemark} onChange=... onKeyDown={Enter 儲存} />`。
   - `saveEdit` 送出 `{ quantity: numValue, remark: editRemark }`。
   - 非編輯中仍顯示 `item.remark || '-'`。

- [ ] **Step 4: 跑測試確認通過**

Run: `FE_TEST`（全套）→ 全過。
Run: `FE_LINT src/components/remark src/components/forecast/AddItemDialog.jsx src/pages/sales-forecast/ForecastUploadPage.jsx src/pages/sales-forecast/GiftForecastUploadPage.jsx src/pages/sales-forecast/ForecastListPage.jsx` → 與 HEAD 版相比無新增 error（含測試檔）。

- [ ] **Step 5: Commit**

```bash
git add -A frontend/src/components/remark frontend/src/pages/sales-forecast/RemarkListModal.jsx frontend/src/pages/sales-forecast/remarkUtils.js
git add frontend/src/pages/sales-forecast/ForecastList.css frontend/src/pages/sales-forecast/ForecastListPage.jsx \
  frontend/src/components/forecast/AddItemDialog.jsx frontend/src/components/forecast/__tests__/AddItemDialog.test.jsx \
  frontend/src/pages/sales-forecast/ForecastUploadPage.jsx frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx \
  frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx
git commit -m "feat(F128): 共用業務備註元件（2 則收合、填寫人與日期），業務新增與編輯可填備註"
```
（若有其他因 import 路徑變更而修改的測試檔，一併加入並在報告列出。）

---

### Task 6: 生管表單前端（兩個備註欄）

**Files:**
- Modify: `frontend/src/pages/sales-forecast/ForecastListPage.jsx`（表頭 `:678`、備註按鈕 `:739-751`、`RemarkListModal` `:822-828`、`handleEditStart :356-370`、`setEditRemarkText :386-392`、`getRowRemarks :394-395`、送出 payload `:416`、匯出）
- Modify: `frontend/src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx`

**Interfaces:**
- Consumes: Task 4 API：列 `remarks`（業務備註）、`planner_remark`；儲存 payload 列 `planner_remark`。Task 5 `RemarkCell`、`remarksToText`。

- [ ] **Step 1: 改測試**

`ForecastListPage.test.jsx`：
- 移除 F126 的「編輯模式逐則編輯通路備註」測試（`edits a single channel remark ...`）與「備註按鈕開彈窗」測試，改為：
  1. 表頭有「業務備註（自動帶入）」與「生管備註（修改原因）」。
  2. 列的 `remarks` 有 3 則時，顯示 2 則與「＋1 則」按鈕；點開彈窗含填寫人。
  3. 列的 `planner_remark` 為「康達盛通加量 50 箱」時唯讀模式顯示該文字；為 null 時顯示 `-`。
  4. 編輯模式：生管備註欄為輸入框（`aria-label` 含「生管備註」），輸入後儲存，`saveFormSummaryVersion` payload 列含 `planner_remark: '加量'`，且不含 `remarks`；業務備註欄在編輯模式仍為唯讀（無輸入框）。
- 其餘既有測試的 mock 資料若有 `remarks`，補上 `author`／`at`（可選）。

- [ ] **Step 2: 跑測試確認失敗**

Run: `FE_TEST src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx` → 新案例 FAIL。

- [ ] **Step 3: 實作**

- 表頭：原「備註」改為兩欄「業務備註（自動帶入）」「生管備註（修改原因）」。
- 業務備註格：`<RemarkCell remarks={row.remarks ?? []} title={`${productCode} ${productName}｜業務備註`} />`（以列資料欄位名為準）。
- 生管備註格：唯讀模式顯示 `row.planner_remark ?? row.plannerRemark ?? '-'`；編輯模式 `<input className="form-input" maxLength={200} aria-label={`${productCode} 生管備註`} value=... />`，值存在新的 state `editPlannerRemarks`（以列索引為鍵，`handleEditStart` 時以現值初始化）。
- 刪除 `setEditRemarkText`、`getRowRemarks`、編輯用 `RemarkListModal`、`rowRemarkModalIdx` 等只為 F126 編輯業務備註存在的 state 與函式（以 grep 確認無其他使用者）。
- 儲存 payload 每列：移除 `remarks`，加 `planner_remark: (editPlannerRemarks[idx] ?? '').trim()`。
- 匯出（CSV／Excel）：備註欄改兩欄「業務備註」（`remarksToText(row.remarks)`）與「生管備註」。

- [ ] **Step 4: 跑測試確認通過**

Run: `FE_TEST src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx` → 全過；`FE_TEST`（全套）→ 全過。
Run: `FE_LINT src/pages/sales-forecast/ForecastListPage.jsx src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx` → 無新增 error。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/sales-forecast/ForecastListPage.jsx frontend/src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx
git commit -m "feat(F128): 生管表單分為業務備註（唯讀）與生管備註（可編輯）兩欄"
```

---

### Task 7: 生產表單與庫存銷量整合表單帶入業務備註

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/dto/productionplan/ProductionFormRowDTO.java`
- Modify: `backend/src/main/java/com/sinker/app/service/ProductionFormService.java`（建構子、`getProductionFormByMonthRange :166-281`、javadoc）
- Modify: `backend/src/test/java/com/sinker/app/service/ProductionFormServiceTest.java`
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/InventoryIntegrationDTO.java`
- Modify: `backend/src/main/java/com/sinker/app/service/InventoryIntegrationService.java`（`queryInventoryIntegration :60-77` 回傳前）
- Modify: `backend/src/test/java/com/sinker/app/service/InventoryIntegrationServiceTest.java`（若不存在則 Create）
- Modify: `frontend/src/pages/production/ProductionPlanPage.jsx`（表頭 `:329`、儲存格 `:383`、CSV `:125-183`）、`frontend/src/pages/production/__tests__/ProductionPlanPage.test.jsx`
- Modify: `frontend/src/pages/inventory/InventoryIntegrationPage.jsx`（表頭 `:477-530`、表身對應處）及其測試檔（路徑以 `pages/inventory/__tests__/` 為準）

**Interfaces:**
- Consumes: Task 3 `BusinessRemarkService.collect(month)`；Task 5 `RemarkCell`、`remarksToText`。
- Produces:
  - `ProductionFormRowDTO.salesRemarks`（`List<ChannelRemarkDTO>`，JSON `sales_remarks`）。
  - `InventoryIntegrationDTO.salesRemarks`（`List<ChannelRemarkDTO>`，JSON `sales_remarks`）。

- [ ] **Step 1: 寫失敗測試**

- `ProductionFormServiceTest`：加 `@Mock BusinessRemarkService businessRemarkService`；`collect("202611")` 回傳 P001 `[全聯/11月]`、`collect("202612")` 回傳 P001 `[康達盛通/12月]`、`[全聯/12月]`；查 202611～202612，斷言 P001 `getSalesRemarks()` 的 (month, channel) 依序為 (202611 全聯)、(202612 康達盛通)、(202612 全聯)；`getRemarks()`（生管修改原因）不變。
- `InventoryIntegrationServiceTest`：`collect(month)` 回傳 P1 一則；查詢結果 P1 的 `getSalesRemarks()` 有該則，其他品號為空清單。（若此 service 尚無單元測試，新建一個，只 mock 本案例需要的 repository，用 `lenient()`。）
- `ProductionPlanPage.test.jsx`：表頭有「業務備註」「生管備註」（原「備註」不再出現為獨立表頭）；`sales_remarks` 3 則時出現「＋1 則」；CSV 匯出內容含「業務備註」表頭。
- `InventoryIntegrationPage` 測試：表頭有「業務備註」，有 `sales_remarks` 的列顯示 `[全聯/12月]`。

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.ProductionFormServiceTest"`、`BE_UNIT "com.sinker.app.service.InventoryIntegrationServiceTest"` → 編譯失敗。
Run: `FE_TEST src/pages/production/__tests__/ProductionPlanPage.test.jsx <InventoryIntegrationPage 測試檔>` → FAIL。

- [ ] **Step 3: 實作**

1. `ProductionFormRowDTO` 新增：
   ```java
       /** 業務備註（自動帶入）：查詢區間各月業務備註，先月份再通路 */
       @JsonProperty("sales_remarks")
       private List<ChannelRemarkDTO> salesRemarks = new ArrayList<>();
   ```
   與 getter/setter。
2. `ProductionFormService` 建構子最後加 `BusinessRemarkService businessRemarkService`；`getProductionFormByMonthRange` 的逐月迴圈（月份依時間順序）中：
   ```java
               Map<String, List<ChannelRemarkDTO>> monthRemarks = businessRemarkService.collect(month);
   ```
   組列時 `row.getSalesRemarks().addAll(monthRemarks.getOrDefault(productCode, List.of()))`（依月份先後累加，即「先月份、再通路」）。javadoc「各通路」不動。
3. `InventoryIntegrationDTO` 新增同樣的 `salesRemarks`（JSON `sales_remarks`）。`InventoryIntegrationService.queryInventoryIntegration` 回傳前：
   ```java
           Map<String, List<ChannelRemarkDTO>> remarks = businessRemarkService.collect(month);
           for (InventoryIntegrationDTO dto : result) {
               dto.setSalesRemarks(remarks.getOrDefault(dto.getProductCode(), List.of()));
           }
   ```
   （`month` 格式以該方法參數為準；若為 `YYYY-MM` 而業務資料用 `YYYYMM`，先轉換並在報告說明。建構子最後加 `BusinessRemarkService businessRemarkService`。）
4. `ProductionPlanPage.jsx`：原「備註」表頭改「生管備註」；在它之前新增「業務備註」欄，儲存格 `<RemarkCell remarks={row.sales_remarks ?? []} title={...} />`；CSV 在「生管備註」前加「業務備註」欄，值 `remarksToText(row.sales_remarks)`；import 由 `../../components/remark/...`。
5. `InventoryIntegrationPage.jsx`：表頭最後加「業務備註」，儲存格 `<RemarkCell remarks={row.sales_remarks ?? []} title={...} />`。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.*"` → 全過（既有 1 除外）。
Run: `FE_TEST`（全套）→ 全過。
Run: `FE_LINT src/pages/production src/pages/inventory` → 與 HEAD 版相比無新增 error。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/dto/productionplan/ProductionFormRowDTO.java \
  backend/src/main/java/com/sinker/app/service/ProductionFormService.java \
  backend/src/test/java/com/sinker/app/service/ProductionFormServiceTest.java \
  backend/src/main/java/com/sinker/app/dto/forecast/InventoryIntegrationDTO.java \
  backend/src/main/java/com/sinker/app/service/InventoryIntegrationService.java \
  backend/src/test/java/com/sinker/app/service/InventoryIntegrationServiceTest.java \
  frontend/src/pages/production/ProductionPlanPage.jsx frontend/src/pages/production/__tests__/ProductionPlanPage.test.jsx \
  frontend/src/pages/inventory/InventoryIntegrationPage.jsx
git add <InventoryIntegrationPage 測試檔路徑>
git commit -m "feat(F128): 生產表單與庫存銷量整合表單帶入業務備註"
```

---

### Task 8: 全套驗證、開發環境實測與規格狀態（主控執行）

**Files:**
- Rename: `spec/feat/F128-sales-remark-input/status.todo` → `status.done`

- [ ] **Step 1: 後端全套**：`gradlew test --continue`（`-p sinker_test`，跑完 `down -v`）；失敗類別與數量不超過基線，新測試類別（`RemarkV39MigrationTest`、`RemarkWriterTest`、`BusinessRemarkServiceTest`、`InventoryIntegrationServiceTest`）全過。
- [ ] **Step 2: 前端全套與 lint**：`vitest run` 全過；`src/components/remark src/components/forecast src/pages/sales-forecast src/pages/production src/pages/inventory` 與 `dev` 分支逐檔逐規則比對，無新增 error。
- [ ] **Step 3: 開發環境實測**：`docker compose up -d --build`；確認 Flyway 套用 V39；以 `sales` 帳號：
  - `POST /api/sales-forecast` 新增一筆帶備註（需先有開放中的月份設定；若無，用 API 建立 209901 測試月份，測完刪除），再查詢確認 `remark` 存在；DB 中該列 `remark_by` 為 sales 的 id、`remark_at` 有值。
  - 以 admin／生管帳號 `GET` 生管表單：該品號 `remarks` 含該則，`author` 為 sales 的姓名。
- [ ] **Step 4: 規格狀態與 Commit**
```bash
git mv spec/feat/F128-sales-remark-input/status.todo spec/feat/F128-sales-remark-input/status.done
git commit -m "docs(F128): 任務完成"
```
