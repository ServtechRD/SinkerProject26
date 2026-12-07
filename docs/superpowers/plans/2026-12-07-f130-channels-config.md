# F130 通路改為 14 個（設定檔＋API）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 通路改為 v4 指定的 14 個並依序排列，清單只由 `application.yml` 的 `app.channels` 提供，後端與前端都從這一處取得。

**Architecture:** 新增 `ChannelProperties`（`@ConfigurationProperties` record，啟動驗證）與 `GET /api/channels`；7 個後端 service 的寫死清單改注入 `ChannelProperties`；整合頁 DTO 改為 `channelQuantities` 動態欄位；前端以 `api/channels.js`（快取）取得清單；Flyway V37 清空測試用預估資料並轉換業務通路歸屬。

**Tech Stack:** Spring Boot 3.2 / JUnit 5 + Mockito 5 + TestContainers；React 19 / Vitest + RTL；MariaDB + Flyway。

**設計文件:** `docs/superpowers/specs/2026-12-07-r3-channels-config-design.md`；任務規格 `spec/feat/F130-channels-config/`。

## Global Constraints

- 14 個通路與順序（逐字）：`經銷`、`康達盛通`、`愛買`、`楓康`、`美廉社`、`康是美`、`全聯`、`大全聯`、`電商`、`7-11`、`全家`、`萊爾富`、`OK便利`、`好市多`。
- 舊名稱 → 新名稱（測試資料改名用）：`家樂福`→`康達盛通`、`PX + 大全聯`→`全聯`、`Ok+萊爾富`→`萊爾富`、`美聯社`→`美廉社`、`市面經銷`→`經銷`。
- 回覆、程式註解一律繁體中文；commit 訊息不加任何 Claude 署名或 `Co-Authored-By`。
- 分支 `feat/F130-channels-config`（自 `dev`）。不得 commit 到 `main`／`claude/intergration`／`dev`；不得 force push；本計畫不 push。
- `git add` 只加本任務列出的檔案；工作區既有的 `docker-compose.yml`、`Makefile` 改動與未追蹤檔絕不加入、不 stash、不還原。
- **不得修改既有 Flyway 遷移檔**（V1–V36，含 `V26__seed_sales_user_channels.sql` 的舊名稱註解）；只能新增 V37。
- 每個端點標 `@PreAuthorize`；不得停用 JWT。
- 執行環境：專案在 WSL。指令用 PowerShell 工具：`wsl -d Ubuntu-24.04 bash -c "cd ~/SinkerProject26 && <指令>"`；不要用 Bash 工具呼叫 wsl。含 `$`、管線、多層引號的指令先寫成 `.sh` 到 scratchpad，再用 `wsl -d Ubuntu-24.04 bash -c "tr -d '\r' < /mnt/c/<scratchpad 路徑>/x.sh > ~/.sdd-scripts/x.sh && bash ~/.sdd-scripts/x.sh < /dev/null"` 執行（`< /dev/null` 必要：`docker run`／`docker compose run` 會吃掉 stdin）。
- 測試指令簡寫（測試 compose 一律 `-p sinker_test`；開發環境 `sinkerproject26-*` 正在跑，不可對它下 `down`）：
  - `BE_UNIT "<pattern>"` = `docker compose -p sinker_test -f docker-compose.test.yml build backend_unit && docker compose -p sinker_test -f docker-compose.test.yml run --rm --no-deps backend_unit sh ./gradlew test --tests "<pattern>"`
  - `BE_IT "<pattern>"` = 同上但**不加** `--no-deps`；跑完 `docker compose -p sinker_test -f docker-compose.test.yml down -v`
  - `FE_TEST <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx vitest run <files>`
  - `FE_LINT <files>` = `docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx eslint <files>`
- 既有失敗基線（不必修，但不得增加）：後端 686 tests / 57 failed（ExcelTemplateServiceTest 1、FlywayMigrationTest 6、ForecastIntegrationControllerIntegrationTest 9、MaterialDemandControllerIntegrationTest 3、MaterialPurchaseControllerIntegrationTest 1、SalesForecastControllerIntegrationTest 19、SalesForecastUploadControllerIntegrationTest 18）；前端 340/340 全過；`src/pages/sales-forecast` + `src/api/forecast.js` ESLint 既有 49 error。
- 長輸出存檔後只 grep `FAILED|tests completed|BUILD|Test Files|Tests `。

---

### Task 1: ChannelProperties、設定檔與 `GET /api/channels`

**Files:**
- Create: `backend/src/main/java/com/sinker/app/config/ChannelProperties.java`
- Create: `backend/src/main/java/com/sinker/app/controller/ChannelController.java`
- Create: `backend/src/test/java/com/sinker/app/config/TestChannels.java`
- Create: `backend/src/test/java/com/sinker/app/config/ChannelPropertiesTest.java`
- Create: `backend/src/test/java/com/sinker/app/controller/ChannelControllerIntegrationTest.java`
- Modify: `backend/src/main/resources/application.yml`（`app:` 區塊，約 `:15`）
- Modify: `backend/src/main/java/com/sinker/app/Application.java:11`

**Interfaces:**
- Produces:
  - `public record ChannelProperties(List<String> channels)`，`@ConfigurationProperties(prefix = "app")`；`channels()` 回傳不可變清單；`boolean isValid(String channel)`。
  - 測試共用常數 `com.sinker.app.config.TestChannels.PROPS`（`ChannelProperties`，14 個）與 `TestChannels.NAMES`（`List<String>`）。
  - `GET /api/channels` → `200 ["經銷", ...]`；未登入 401。

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/config/TestChannels.java`：
```java
package com.sinker.app.config;

import java.util.List;

/** 測試共用的 14 個通路（與 application.yml 的 app.channels 一致） */
public final class TestChannels {

    public static final List<String> NAMES = List.of(
            "經銷", "康達盛通", "愛買", "楓康", "美廉社", "康是美", "全聯",
            "大全聯", "電商", "7-11", "全家", "萊爾富", "OK便利", "好市多");

    public static final ChannelProperties PROPS = new ChannelProperties(NAMES);

    private TestChannels() {
    }
}
```

`backend/src/test/java/com/sinker/app/config/ChannelPropertiesTest.java`：
```java
package com.sinker.app.config;

import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ChannelPropertiesTest {

    @Test
    void validList_keepsOrderAndIsImmutable() {
        ChannelProperties p = new ChannelProperties(List.of("經銷", "康達盛通"));
        assertEquals(List.of("經銷", "康達盛通"), p.channels());
        assertThrows(UnsupportedOperationException.class, () -> p.channels().add("x"));
        assertTrue(p.isValid("經銷"));
        assertFalse(p.isValid("家樂福"));
        assertFalse(p.isValid(null));
    }

    @Test
    void emptyOrNull_throws() {
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(List.of()));
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(null));
    }

    @Test
    void duplicate_throws() {
        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> new ChannelProperties(List.of("經銷", "經銷")));
        assertTrue(ex.getMessage().contains("經銷"));
    }

    @Test
    void blankName_throws() {
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(List.of("經銷", " ")));
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(Arrays.asList("經銷", null)));
    }
}
```

`backend/src/test/java/com/sinker/app/controller/ChannelControllerIntegrationTest.java`：
```java
package com.sinker.app.controller;

import com.sinker.app.security.JwtTokenProvider;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ChannelControllerIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtTokenProvider tokenProvider;

    @Test
    void listChannels_returnsFourteenInOrder() throws Exception {
        String token = tokenProvider.generateToken(999999L, "test_channel_user", "sales");
        mockMvc.perform(get("/api/channels").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", contains(
                        "經銷", "康達盛通", "愛買", "楓康", "美廉社", "康是美", "全聯",
                        "大全聯", "電商", "7-11", "全家", "萊爾富", "OK便利", "好市多")));
    }

    @Test
    void listChannels_unauthenticated_401() throws Exception {
        mockMvc.perform(get("/api/channels")).andExpect(status().isUnauthorized());
    }
}
```
（`JwtTokenProvider` 的實際套件以 `VendorControllerIntegrationTest` 的 import 為準。）

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.config.ChannelPropertiesTest"`
Expected: 編譯失敗（`ChannelProperties` 不存在）。

- [ ] **Step 3: 實作**

`backend/src/main/java/com/sinker/app/config/ChannelProperties.java`：
```java
package com.sinker.app.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 通路清單（v4 R3）：唯一來源為 application.yml 的 app.channels，順序即顯示順序。
 * 清單為空、重複或有空白名稱時啟動失敗，避免設定寫錯仍上線。
 */
@ConfigurationProperties(prefix = "app")
public record ChannelProperties(List<String> channels) {

    public ChannelProperties {
        if (channels == null || channels.isEmpty()) {
            throw new IllegalStateException("app.channels 不可為空");
        }
        Set<String> seen = new HashSet<>();
        for (String c : channels) {
            if (c == null || c.isBlank()) {
                throw new IllegalStateException("app.channels 不可有空白名稱");
            }
            if (!seen.add(c)) {
                throw new IllegalStateException("app.channels 名稱重複：" + c);
            }
        }
        channels = List.copyOf(channels);
    }

    public boolean isValid(String channel) {
        return channel != null && channels.contains(channel);
    }
}
```

`Application.java:11` 改為：
```java
@EnableConfigurationProperties({IntegrationProperties.class, ChannelProperties.class})
```
並補 `import com.sinker.app.config.ChannelProperties;`。

`application.yml` 的 `app:` 區塊（與 `jwt:`、`integrations:` 同層）新增：
```yaml
  # 通路清單（v4 R3）：順序即各表單顯示順序；新增或更名需另配 Flyway 遷移轉換既有資料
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

`backend/src/main/java/com/sinker/app/controller/ChannelController.java`：
```java
package com.sinker.app.controller;

import com.sinker.app.config.ChannelProperties;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/channels")
public class ChannelController {

    private final ChannelProperties channelProperties;

    public ChannelController(ChannelProperties channelProperties) {
        this.channelProperties = channelProperties;
    }

    @GetMapping
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<List<String>> listChannels() {
        return ResponseEntity.ok(channelProperties.channels());
    }
}
```

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.config.ChannelPropertiesTest"` → PASS。
Run: `BE_IT "com.sinker.app.controller.ChannelControllerIntegrationTest"` → PASS（跑完 `down -v`）。
若未登入回 403 而非 401，停下回報 NEEDS_CONTEXT（附 SecurityConfig 的 authenticationEntryPoint 設定），不要改測試期望值。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/config/ChannelProperties.java \
  backend/src/main/java/com/sinker/app/controller/ChannelController.java \
  backend/src/main/java/com/sinker/app/Application.java \
  backend/src/main/resources/application.yml \
  backend/src/test/java/com/sinker/app/config/TestChannels.java \
  backend/src/test/java/com/sinker/app/config/ChannelPropertiesTest.java \
  backend/src/test/java/com/sinker/app/controller/ChannelControllerIntegrationTest.java
git commit -m "feat(F130): 通路清單改由設定檔提供並新增 GET /api/channels"
```

---

### Task 2: Flyway V37 清空預估測試資料並轉換通路歸屬

**Files:**
- Create: `backend/src/main/resources/db/migration/V37__channels_v4.sql`
- Create: `backend/src/test/java/com/sinker/app/migration/ChannelsV4MigrationTest.java`

**Interfaces:**
- Consumes: 無
- Produces: 遷移後 `sales_channels_users` 只有 14 個新名稱；`sales` 帳號擁有 14 個通路。

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/migration/ChannelsV4MigrationTest.java`：
```java
package com.sinker.app.migration;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.test.context.ActiveProfiles;

import javax.sql.DataSource;
import java.sql.Connection;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("test")
class ChannelsV4MigrationTest {

    private static final List<String> OLD = List.of("PX + 大全聯", "Ok+萊爾富", "家樂福", "市面經銷", "美聯社");

    @Autowired private JdbcTemplate jdbc;
    @Autowired private DataSource dataSource;

    @Test
    void v37Applied_salesUserHasFourteenNewChannels() {
        Integer ok = jdbc.queryForObject(
                "SELECT COUNT(*) FROM flyway_schema_history WHERE version = '37' AND success = 1", Integer.class);
        assertEquals(1, ok);
        List<String> chs = jdbc.queryForList(
                "SELECT c.channel FROM sales_channels_users c JOIN users u ON u.id = c.user_id WHERE u.username = 'sales'",
                String.class);
        assertEquals(Set.of("經銷", "康達盛通", "愛買", "楓康", "美廉社", "康是美", "全聯",
                "大全聯", "電商", "7-11", "全家", "萊爾富", "OK便利", "好市多"), Set.copyOf(chs));
        assertEquals(14, chs.size());
    }

    // 重新執行 V37 腳本：驗證舊名稱轉換規則與預估資料清空（腳本可重複執行）
    @Test
    void rerunScript_convertsOldChannelsAndClearsForecasts() throws Exception {
        Long uid = jdbc.queryForObject("SELECT id FROM users WHERE username = 'admin'", Long.class);
        jdbc.update("DELETE FROM sales_channels_users WHERE user_id = ?", uid);
        for (String ch : OLD) {
            jdbc.update("INSERT INTO sales_channels_users (user_id, channel) VALUES (?, ?)", uid, ch);
        }
        jdbc.update("INSERT INTO sales_channels_users (user_id, channel) VALUES (?, '全聯')", uid); // 與拆分結果重複，驗證 INSERT IGNORE
        jdbc.update("INSERT INTO sales_forecast (month, channel, product_code, quantity, version) " +
                "VALUES ('209912', '家樂福', 'V37TEST', 1, 'v37')");

        try (Connection conn = dataSource.getConnection()) {
            ScriptUtils.executeSqlScript(conn, new ClassPathResource("db/migration/V37__channels_v4.sql"));
        }

        List<String> chs = jdbc.queryForList(
                "SELECT channel FROM sales_channels_users WHERE user_id = ?", String.class, uid);
        assertEquals(Set.of("全聯", "大全聯", "萊爾富", "OK便利", "康達盛通", "經銷", "美廉社"), Set.copyOf(chs));
        assertEquals(7, chs.size());
        assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM sales_channels_users WHERE channel IN ('PX + 大全聯','Ok+萊爾富','家樂福','市面經銷','美聯社')",
                Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM sales_forecast", Integer.class));

        jdbc.update("DELETE FROM sales_channels_users WHERE user_id = ?", uid);
    }
}
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_IT "com.sinker.app.migration.ChannelsV4MigrationTest"`
Expected: FAIL（V37 不存在：第一個測試 count 為 0；第二個找不到腳本）。

- [ ] **Step 3: 實作遷移**

`backend/src/main/resources/db/migration/V37__channels_v4.sql`：
```sql
-- V37: v4 通路調整為 14 個（R3）
-- 系統未上線，既有預估資料皆為測試資料（使用者 2026-12-07 確認），清空後以新通路名稱重新上傳。
DELETE FROM sales_forecast_reopen_window;
DELETE FROM sales_forecast_form_log;
DELETE FROM sales_forecast_form_version;
DELETE FROM sales_forecast_version_reason;
DELETE FROM sales_forecast;
DELETE FROM gift_sales_forecast_version_reason;
DELETE FROM gift_sales_forecast;
DELETE FROM production_plan;

-- 業務通路歸屬：拆分的通路兩個都給、更名照新名稱，最後刪除舊名稱
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '全聯' FROM sales_channels_users WHERE channel = 'PX + 大全聯';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '大全聯' FROM sales_channels_users WHERE channel = 'PX + 大全聯';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '萊爾富' FROM sales_channels_users WHERE channel = 'Ok+萊爾富';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, 'OK便利' FROM sales_channels_users WHERE channel = 'Ok+萊爾富';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '康達盛通' FROM sales_channels_users WHERE channel = '家樂福';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '經銷' FROM sales_channels_users WHERE channel = '市面經銷';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '美廉社' FROM sales_channels_users WHERE channel = '美聯社';

DELETE FROM sales_channels_users
WHERE channel IN ('PX + 大全聯', 'Ok+萊爾富', '家樂福', '市面經銷', '美聯社');
```
若 MariaDB 拒絕「INSERT … SELECT 同一張表」，改為先 `CREATE TEMPORARY TABLE tmp_scu AS SELECT user_id, channel FROM sales_channels_users;`，SELECT 改讀 `tmp_scu`，最後 `DROP TEMPORARY TABLE tmp_scu;`。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_IT "com.sinker.app.migration.*"`（跑完 `down -v`）
Expected: `ChannelsV4MigrationTest` 2 個 PASS；`FlywayMigrationTest` 失敗數不超過基線 6；`SalesForecastMigrationTest`、`SemiProductMigrationTest` 無新增失敗。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/resources/db/migration/V37__channels_v4.sql \
  backend/src/test/java/com/sinker/app/migration/ChannelsV4MigrationTest.java
git commit -m "feat(F130): V37 清空預估測試資料並將業務通路歸屬轉為 14 通路"
```

---

### Task 3: 後端 service 改讀 ChannelProperties，後端測試改用新名稱

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/service/FormSummaryService.java`（`:42-44` 常數、`:53-58` 建構子、`CHANNEL_ORDER` 全部使用點）
- Modify: `backend/src/main/java/com/sinker/app/service/ProductionFormService.java`（`:32-34`、`:43-47`、`:111`、`:213`、`:238`、`:240`、`:276`）
- Modify: `backend/src/main/java/com/sinker/app/service/SalesForecastService.java:45-47`（刪除未使用常數）
- Modify: `backend/src/main/java/com/sinker/app/service/SalesForecastUploadService.java`（`:35-38`、`:50-55`、`:71`）
- Modify: `backend/src/main/java/com/sinker/app/service/GiftSalesForecastUploadService.java`（`:35-38`、`:50-55`、`:70`）
- Modify: `backend/src/main/java/com/sinker/app/service/UserService.java`（`:32-35`、`:42-45`、`:201`、`:222`）
- Modify: `backend/src/main/java/com/sinker/app/service/ReopenService.java`（建構子、`:65`）
- Modify: `backend/src/main/java/com/sinker/app/service/ForecastFormDetailService.java`（建構子、`:61-62`）
- Modify（測試）：`backend/src/test/java/com/sinker/app/` 下所有含舊名稱的檔案（清單見 Step 1），以及上述 service 的測試建構方式。

**Interfaces:**
- Consumes: `ChannelProperties`（`channels()`、`isValid(String)`）、`TestChannels.PROPS`／`TestChannels.NAMES`（Task 1）。
- Produces: `FormSummaryService.CHANNEL_ORDER` 移除；各 service 建構子最後一個參數新增 `ChannelProperties channelProperties`（`ReopenService`、`ForecastFormDetailService` 同樣加在最後）。

- [ ] **Step 1: 測試改用新名稱與新建構方式（先讓測試表達新行為）**

1. 對以下測試檔做字串替換（只換字串常值與註解中的通路名稱，依 Global Constraints 的對照表）：
   `migration/SalesForecastMigrationTest.java`、`migration/FlywayMigrationTest.java`、`controller/SalesForecastUploadControllerIntegrationTest.java`、`controller/UserControllerIntegrationTest.java`、`controller/ReopenFlowIntegrationTest.java`、`controller/SalesForecastControllerIntegrationTest.java`、`controller/InventoryIntegrationControllerIntegrationTest.java`、`controller/ForecastIntegrationControllerIntegrationTest.java`、`service/GiftSalesForecastServiceTest.java`、`service/SalesForecastUploadServiceTest.java`、`service/FormLogServiceTest.java`、`service/ProductionFormServiceTest.java`、`service/ReopenServiceTest.java`、`service/UserServiceTest.java`、`service/GiftSalesForecastUploadServiceTest.java`、`service/ForecastFormDetailServiceTest.java`、`service/FormSummaryServiceTest.java`、`service/ForecastEditGuardTest.java`、`service/ExcelTemplateServiceTest.java`。
   可用（在 WSL 內，路徑為上列檔案）：
   ```bash
   sed -i -e 's/PX + 大全聯/全聯/g' -e 's/Ok+萊爾富/萊爾富/g' -e 's/家樂福/康達盛通/g' -e 's/市面經銷/經銷/g' -e 's/美聯社/美廉社/g' <files>
   ```
   **不要**套用到 `migration/ChannelsV4MigrationTest.java`（它刻意使用舊名稱）。
2. `FormSummaryServiceTest`（`@Spy @InjectMocks`）與 `ProductionFormServiceTest`（`@InjectMocks`）：新增欄位
   ```java
   @Spy
   private ChannelProperties channelProperties = TestChannels.PROPS;
   ```
   讓 Mockito 建構子注入取得通路清單。若 Mockito 無法 spy record，改為移除 `@InjectMocks`，在 `@BeforeEach` 以 `new XxxService(..., TestChannels.PROPS)` 明確建構（`FormSummaryService` 需再包 `spy(...)`）。
3. `SalesForecastUploadServiceTest`、`GiftSalesForecastUploadServiceTest`、`UserServiceTest`、`ReopenServiceTest`、`ForecastFormDetailServiceTest` 的 `new Xxx(...)` 最後補 `TestChannels.PROPS`。
4. 測試中所有 `FormSummaryService.CHANNEL_ORDER` 改為 `TestChannels.NAMES`（`ForecastFormDetailServiceTest.java:88,89,94`、`FormSummaryServiceTest.java:100`）。
5. 依通路數量或順序寫死的斷言（例如 12、`times(12)`、索引 0 為某通路）改為 14 個與新順序；`FormSummaryServiceTest` 的 `verify(forecastRepository, times(12))` 等改為 `times(TestChannels.NAMES.size())`。

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.*"`
Expected: 編譯失敗（建構子參數不符、`TestChannels`／`CHANNEL_ORDER` 引用）。這就是 RED。

- [ ] **Step 3: 實作**

1. `FormSummaryService`：刪除 `public static final List<String> CHANNEL_ORDER`，新增欄位與建構子參數：
   ```java
       private final List<String> channelOrder;
   ```
   建構子最後加 `ChannelProperties channelProperties`，內容加 `this.channelOrder = channelProperties.channels();`。檔內所有 `CHANNEL_ORDER` 改為 `channelOrder`（`sed -i 's/\bCHANNEL_ORDER\b/channelOrder/g'` 後檢查宣告行）。
2. `ProductionFormService`：刪除 `CHANNEL_ORDER` 常數，同樣以建構子注入 `ChannelProperties`、欄位 `private final List<String> channelOrder;`，`CHANNEL_ORDER` 全改 `channelOrder`。
3. `SalesForecastService`：刪除未使用的 `FORM_SUMMARY_CHANNEL_ORDER`（`:45-47`）；建構子不變。
4. `SalesForecastUploadService`、`GiftSalesForecastUploadService`：刪除 `VALID_CHANNELS`，建構子最後加 `ChannelProperties channelProperties` 存成欄位，`!VALID_CHANNELS.contains(channel)` 改 `!channelProperties.isValid(channel)`。
5. `UserService`：刪除 `ALLOWED_CHANNELS`，建構子最後加 `ChannelProperties channelProperties`；`:201` 改 `if (channelProperties.isValid(ch)) {`、`:222` 改 `if (!channelProperties.isValid(ch)) {`。
6. `ReopenService`：建構子最後加 `ChannelProperties channelProperties`；`:65` 改為
   ```java
           List<String> invalid = channels.stream().filter(ch -> !channelProperties.isValid(ch)).toList();
   ```
7. `ForecastFormDetailService`：建構子最後加 `ChannelProperties channelProperties`；刪除 `:61` 的 ponytail 註解，`:62` 改為 `channelProperties.channels().stream()`。
8. 確認：
   ```bash
   grep -rnE "CHANNEL_ORDER|VALID_CHANNELS|ALLOWED_CHANNELS|FORM_SUMMARY_CHANNEL_ORDER" backend/src
   grep -rnE "家樂福|PX \+ 大全聯|Ok\+萊爾富|美聯社|市面經銷" backend/src/main/java backend/src/test | grep -v ChannelsV4MigrationTest
   ```
   Expected: 第一行無輸出；第二行只剩 `backend/src/main/java/com/sinker/app/service/ForecastIntegrationService.java` 的 `CHANNEL_MAPPING` 各行（由 Task 4 移除），沒有其他檔案。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.*"` → 全部 PASS（`ExcelTemplateServiceTest` 既有 1 個失敗除外）。
Run: `BE_IT "com.sinker.app.controller.*"` → 失敗類別與數量不超過基線（SalesForecastControllerIntegrationTest 19、SalesForecastUploadControllerIntegrationTest 18、MaterialDemand 3、MaterialPurchase 1），`ReopenFlowIntegrationTest`、`UserControllerIntegrationTest`、`InventoryIntegrationControllerIntegrationTest` 全過。若失敗數變化，逐一列出測試名並判斷是否本任務造成。
**例外**：`ForecastIntegrationControllerIntegrationTest` 此時測試資料已是新名稱，但 `ForecastIntegrationService` 仍用舊名稱對照表（Task 4 才改），失敗數可能暫時超過基線 9；只需在報告列出數字，不要在本任務修，Task 4 會驗收。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/service/FormSummaryService.java \
  backend/src/main/java/com/sinker/app/service/ProductionFormService.java \
  backend/src/main/java/com/sinker/app/service/SalesForecastService.java \
  backend/src/main/java/com/sinker/app/service/SalesForecastUploadService.java \
  backend/src/main/java/com/sinker/app/service/GiftSalesForecastUploadService.java \
  backend/src/main/java/com/sinker/app/service/UserService.java \
  backend/src/main/java/com/sinker/app/service/ReopenService.java \
  backend/src/main/java/com/sinker/app/service/ForecastFormDetailService.java \
  backend/src/test/java/com/sinker/app
git commit -m "refactor(F130): 後端通路清單改讀 ChannelProperties，測試改用 v4 通路名稱"
```
（`backend/src/test/java/com/sinker/app` 只會包含本任務改的測試檔；commit 前用 `git status -s backend/src/test` 確認沒有混入其他檔。）

---

### Task 4: 銷售預估量整合頁改為動態通路欄位

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/dto/forecast/IntegrationRowDTO.java`（`:14-25` 欄位、`:31-47` 建構子、`:64-98` getter/setter）
- Modify: `backend/src/main/java/com/sinker/app/service/ForecastIntegrationService.java`（`:22-40`、`:44-46`、`:74-92`、`:150-162`、`:187-216`）
- Create: `backend/src/test/java/com/sinker/app/service/ForecastIntegrationServiceTest.java`
- Modify: `frontend/src/pages/sales-forecast/ForecastIntegrationPage.jsx`（import、state、`:295-306` 表頭、`:320-331` 表身）
- Modify: `frontend/src/pages/sales-forecast/__tests__/ForecastIntegrationPage.test.jsx`
- Create: `frontend/src/api/channels.js`
- Create: `frontend/src/api/__tests__/channels.test.js`

**Interfaces:**
- Consumes: `ChannelProperties`（Task 1）。
- Produces:
  - `IntegrationRowDTO.getChannelQuantities()` → `Map<String, BigDecimal>`（JSON 鍵 `channelQuantities`）。
  - 前端 `getChannels(): Promise<string[]>`（`frontend/src/api/channels.js`），Task 5 也會使用。

- [ ] **Step 1: 寫失敗測試**

`backend/src/test/java/com/sinker/app/service/ForecastIntegrationServiceTest.java`：
```java
package com.sinker.app.service;

import com.sinker.app.config.TestChannels;
import com.sinker.app.dto.forecast.IntegrationRowDTO;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.repository.SalesForecastRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ForecastIntegrationServiceTest {

    @Mock private SalesForecastRepository forecastRepository;
    private ForecastIntegrationService service;

    @BeforeEach
    void setUp() {
        service = new ForecastIntegrationService(forecastRepository, TestChannels.PROPS);
    }

    private static SalesForecast row(String channel, String code, String qty) {
        SalesForecast f = new SalesForecast();
        f.setMonth("202612");
        f.setChannel(channel);
        f.setProductCode(code);
        f.setProductName("品名" + code);
        f.setQuantity(new BigDecimal(qty));
        f.setVersion("v1");
        return f;
    }

    @Test
    void channelQuantities_haveAllChannelsInOrder_andSubtotalSums() {
        when(forecastRepository.findByMonthAndVersion("202612", "v1")).thenReturn(List.of(
                row("康達盛通", "P1", "10"), row("全聯", "P1", "5"), row("好市多", "P1", "2")));

        List<IntegrationRowDTO> result = service.queryIntegration("202612", "v1");

        IntegrationRowDTO r = result.get(0);
        assertEquals(TestChannels.NAMES, new ArrayList<>(r.getChannelQuantities().keySet()));
        assertEquals(0, new BigDecimal("10").compareTo(r.getChannelQuantities().get("康達盛通")));
        assertEquals(0, BigDecimal.ZERO.compareTo(r.getChannelQuantities().get("經銷")));
        assertEquals(0, new BigDecimal("17").compareTo(r.getOriginalSubtotal()));
    }

    @Test
    void unknownChannel_isIgnored() {
        when(forecastRepository.findByMonthAndVersion("202612", "v1")).thenReturn(List.of(
                row("家樂福", "P1", "10"), row("全聯", "P1", "5")));

        IntegrationRowDTO r = service.queryIntegration("202612", "v1").get(0);

        assertFalse(r.getChannelQuantities().containsKey("家樂福"));
        assertEquals(0, new BigDecimal("5").compareTo(r.getOriginalSubtotal()));
    }
}
```
（`queryIntegration` 的實際方法名、版本參數與「前一版」查詢所需的 repository 方法以 `ForecastIntegrationService` 現況為準；若會呼叫其他 repository 方法，用 `lenient().when(...)` 讓它回空清單／null。實體 setter 名稱以 `SalesForecast` 為準。）

`frontend/src/api/__tests__/channels.test.js`：
```js
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../axios', () => ({ default: { get: vi.fn() } }))

import api from '../axios'

describe('getChannels', () => {
  beforeEach(() => {
    vi.resetModules()
    api.get.mockReset()
  })

  it('呼叫 /api/channels 並快取結果', async () => {
    api.get.mockResolvedValue({ data: ['經銷', '康達盛通'] })
    const { getChannels } = await import('../channels')
    expect(await getChannels()).toEqual(['經銷', '康達盛通'])
    expect(await getChannels()).toEqual(['經銷', '康達盛通'])
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.get).toHaveBeenCalledWith('/api/channels')
  })

  it('失敗時清除快取，下次重新呼叫', async () => {
    api.get.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ data: ['經銷'] })
    const { getChannels } = await import('../channels')
    await expect(getChannels()).rejects.toThrow('network')
    expect(await getChannels()).toEqual(['經銷'])
    expect(api.get).toHaveBeenCalledTimes(2)
  })
})
```

`ForecastIntegrationPage.test.jsx`：
- 新增 mock：
  ```js
  vi.mock('../../../api/channels', () => ({
    getChannels: vi.fn().mockResolvedValue(['經銷', '康達盛通', '全聯']),
  }))
  ```
- 測試資料的每列改用 `channelQuantities: { '經銷': 0, '康達盛通': 120, '全聯': 30 }` 取代 `pxDaQuanLian` 等拼音欄位。
- 新增斷言：表頭依序出現「經銷」「康達盛通」「全聯」；該列「康達盛通」欄顯示 `120.00`。

- [ ] **Step 2: 跑測試確認失敗**

Run: `BE_UNIT "com.sinker.app.service.ForecastIntegrationServiceTest"` → 編譯失敗（建構子、`getChannelQuantities` 不存在）。
Run: `FE_TEST src/api/__tests__/channels.test.js src/pages/sales-forecast/__tests__/ForecastIntegrationPage.test.jsx` → FAIL（`../channels` 不存在、表頭仍是舊名稱）。

- [ ] **Step 3: 實作**

`IntegrationRowDTO`：刪除 12 個 `qty*` 欄位、建構子中的初始化與其 getter/setter，新增：
```java
    /** 各通路數量，鍵依設定檔 app.channels 順序 */
    private Map<String, BigDecimal> channelQuantities = new LinkedHashMap<>();

    public Map<String, BigDecimal> getChannelQuantities() { return channelQuantities; }
    public void setChannelQuantities(Map<String, BigDecimal> channelQuantities) { this.channelQuantities = channelQuantities; }
```
（補 `java.util.Map`、`java.util.LinkedHashMap` import；建構子若只剩空內容就刪除。）

`ForecastIntegrationService`：
- 刪除 `CHANNEL_MAPPING`、`setChannelQuantity`；建構子改為：
  ```java
      private final SalesForecastRepository forecastRepository;
      private final ChannelProperties channelProperties;

      public ForecastIntegrationService(SalesForecastRepository forecastRepository,
                                        ChannelProperties channelProperties) {
          this.forecastRepository = forecastRepository;
          this.channelProperties = channelProperties;
      }
  ```
- 新增：
  ```java
      /** 建立新列，所有通路數量預設 0（鍵依設定檔順序） */
      private IntegrationRowDTO newRow(String productCode) {
          IntegrationRowDTO row = new IntegrationRowDTO();
          row.setProductCode(productCode);
          for (String ch : channelProperties.channels()) {
              row.getChannelQuantities().put(ch, BigDecimal.ZERO);
          }
          return row;
      }
  ```
- 主查詢的 `computeIfAbsent` 改用 `newRow(productCode)` 再設定品名等欄位；`:85-92` 改為：
  ```java
              String channel = forecast.getChannel();
              if (channelProperties.isValid(channel)) {
                  row.getChannelQuantities().put(channel, forecast.getQuantity());
              } else {
                  log.warn("Unknown channel: {} for product: {}", channel, productCode);
              }
  ```
- 前一版的 `computeIfAbsent` 改用 `newRow(productCode)`；`:158-161` 改為：
  ```java
              if (channelProperties.isValid(forecast.getChannel())) {
                  prevRow.getChannelQuantities().put(forecast.getChannel(), forecast.getQuantity());
              }
  ```
- `calculateSubtotal` 改為：
  ```java
      private BigDecimal calculateSubtotal(IntegrationRowDTO row) {
          return row.getChannelQuantities().values().stream()
                  .filter(Objects::nonNull)
                  .reduce(BigDecimal.ZERO, BigDecimal::add);
      }
  ```
  （補 `java.util.Objects`、`com.sinker.app.config.ChannelProperties` import。）
- 確認 `grep -n "qty\|CHANNEL_MAPPING" ForecastIntegrationService.java IntegrationRowDTO.java` 無輸出。

`frontend/src/api/channels.js`：
```js
import api from './axios'

// 通路清單（後端設定檔 app.channels）；同一分頁只呼叫一次，失敗時清除快取以便重試
let cached = null

export function getChannels() {
  if (!cached) {
    cached = api.get('/api/channels').then((r) => r.data).catch((err) => {
      cached = null
      throw err
    })
  }
  return cached
}
```

`ForecastIntegrationPage.jsx`：
- import 加 `import { getChannels } from '../../api/channels'`。
- state 加 `const [channels, setChannels] = useState([])`，並新增：
  ```jsx
  useEffect(() => {
    getChannels()
      .then(setChannels)
      .catch((err) => toast.error(err.response?.data?.message || '無法載入通路清單'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  ```
- 表頭 `:295-306` 的 12 個 `<th>` 改為：
  ```jsx
                      {channels.map((ch) => (
                        <th key={ch} className="align-right">{ch}</th>
                      ))}
  ```
- 表身 `:320-331` 的 12 個 `<td>` 改為：
  ```jsx
                        {channels.map((ch) => (
                          <td key={ch} className="align-right">{formatNumber(item.channelQuantities?.[ch])}</td>
                        ))}
  ```
- 若此頁有依欄位數計算的 `colSpan`，改為 `5 + channels.length + 3`。

- [ ] **Step 4: 跑測試確認通過**

Run: `BE_UNIT "com.sinker.app.service.ForecastIntegrationServiceTest"` → PASS。
Run: `BE_IT "com.sinker.app.controller.ForecastIntegrationControllerIntegrationTest"` → 失敗數不超過基線 9；若有斷言舊欄位 `qtyPx` 等的測試，改為 `channelQuantities` 鍵（JSON path 例：`$[0].channelQuantities['康達盛通']`）並列入報告。
Run: `FE_TEST src/api/__tests__/channels.test.js src/pages/sales-forecast/__tests__/ForecastIntegrationPage.test.jsx` → PASS。
Run: `FE_LINT src/api/channels.js src/pages/sales-forecast/ForecastIntegrationPage.jsx` → 無新增 error（與 HEAD 版比較數量）。

- [ ] **Step 5: Commit**

```bash
git add backend/src/main/java/com/sinker/app/dto/forecast/IntegrationRowDTO.java \
  backend/src/main/java/com/sinker/app/service/ForecastIntegrationService.java \
  backend/src/test/java/com/sinker/app/service/ForecastIntegrationServiceTest.java \
  backend/src/test/java/com/sinker/app/controller/ForecastIntegrationControllerIntegrationTest.java \
  frontend/src/api/channels.js frontend/src/api/__tests__/channels.test.js \
  frontend/src/pages/sales-forecast/ForecastIntegrationPage.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastIntegrationPage.test.jsx
git commit -m "feat(F130): 銷售預估量整合頁改為依通路清單動態產生欄位"
```

---

### Task 5: 前端上傳頁與使用者頁改用 getChannels，前端測試改用新名稱

**Files:**
- Modify: `frontend/src/pages/sales-forecast/ForecastUploadPage.jsx`（`:25-38` 常數、`:155-159`）
- Modify: `frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx`（`:25-38`、`:155-159`）
- Modify: `frontend/src/pages/users/UserCreatePage.jsx`（`:7-10`、`:30-40`、`:69`、`:231`）
- Modify: `frontend/src/pages/users/UserEditPage.jsx`（`:7-10`、`:51-60`、`:79`、`:206`）
- Modify（測試）：`frontend/src/pages/__tests__/UserEditPage.test.jsx`、`frontend/src/pages/__tests__/UserCreatePage.test.jsx`、`frontend/src/api/__tests__/forecastConfig.test.js`、`frontend/src/api/__tests__/forecast.test.js`、`frontend/src/components/forecast/__tests__/AddItemDialog.test.jsx`、`frontend/src/pages/production/__tests__/ProductionPlanPage.test.jsx`、`frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx`、`frontend/src/pages/sales-forecast/__tests__/ForecastConfigDetailPage.test.jsx`、`frontend/src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx`、`frontend/src/pages/sales-forecast/__tests__/ReopenDialog.test.jsx`

**Interfaces:**
- Consumes: `getChannels(): Promise<string[]>`（Task 4 的 `frontend/src/api/channels.js`）。
- Produces: 無。

- [ ] **Step 1: 改測試**

1. 上列 10 個測試檔做字串替換（依 Global Constraints 對照表）：
   ```bash
   sed -i -e 's/PX + 大全聯/全聯/g' -e 's/Ok+萊爾富/萊爾富/g' -e 's/家樂福/康達盛通/g' -e 's/市面經銷/經銷/g' -e 's/美聯社/美廉社/g' <files>
   ```
2. `ForecastUploadPage.test.jsx`、`UserCreatePage.test.jsx`、`UserEditPage.test.jsx` 新增 mock（路徑依檔案位置：sales-forecast 測試用 `'../../../api/channels'`，`pages/__tests__` 用 `'../../api/channels'`）：
   ```js
   vi.mock('../../../api/channels', () => ({
     getChannels: vi.fn().mockResolvedValue([
       '經銷', '康達盛通', '愛買', '楓康', '美廉社', '康是美', '全聯',
       '大全聯', '電商', '7-11', '全家', '萊爾富', 'OK便利', '好市多',
     ]),
   }))
   ```
3. `UserCreatePage.test.jsx` 新增斷言：選 sales 角色後，通路勾選框共 14 個，依上列順序，且預設全勾。
4. `ForecastUploadPage.test.jsx` 新增斷言：通路下拉有 14 個選項且第一個為「經銷」（等 `getChannels` resolve 後，用 `findByRole`／`waitFor`）。
5. 依通路數量（12）寫死的斷言改為 14。

- [ ] **Step 2: 跑測試確認失敗**

Run: `FE_TEST src/pages/__tests__/UserCreatePage.test.jsx src/pages/__tests__/UserEditPage.test.jsx src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx`
Expected: 新斷言 FAIL（頁面仍用寫死的 12 個舊名稱）。

- [ ] **Step 3: 實作**

`ForecastUploadPage.jsx` 與 `GiftForecastUploadPage.jsx`（兩檔同樣修改）：
- 刪除 `const VALID_CHANNELS = [...]`（`:25-38`）。
- import 加 `import { getChannels } from '../../api/channels'`。
- 元件內（`const toast = useToast()` 之後）加：
  ```jsx
  const [channelList, setChannelList] = useState([])
  useEffect(() => {
    getChannels()
      .then(setChannelList)
      .catch((err) => toast.error(err.response?.data?.message || '無法載入通路清單'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  ```
- `:157-159` 改為：
  ```jsx
  const availableChannels = canViewAllChannels
    ? channelList
    : channelList.filter((ch) => userChannels.includes(ch))
  ```

`UserCreatePage.jsx` 與 `UserEditPage.jsx`（兩檔同樣修改）：
- 刪除 `const CHANNELS = [...]`（`:7-10`）；import 加 `import { getChannels } from '../../api/channels'`。
- 元件內加：
  ```jsx
  const [channelList, setChannelList] = useState([])
  useEffect(() => {
    getChannels()
      .then(setChannelList)
      .catch((err) => toast.error(err.response?.data?.message || '無法載入通路清單'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  ```
- 「sales 角色預設勾選所有通路」的 effect：`[...CHANNELS]` 改 `[...channelList]`，依賴改為 `[isSales, channelList]`，並在 `channelList.length === 0` 時 `return prev`（清單尚未載入前不動表單）：
  ```jsx
  useEffect(() => {
    setForm((prev) => {
      if (isSales) {
        if (channelList.length === 0) return prev
        if (prev.channels && prev.channels.length > 0) return prev
        return { ...prev, channels: [...channelList] }
      }
      return { ...prev, channels: [] }
    })
  }, [isSales, channelList])
  ```
- `handleChannelsSelectAll` 的 `[...CHANNELS]` 改 `[...channelList]`；勾選框渲染 `CHANNELS.map` 改 `channelList.map`。
- 確認：
  ```bash
  grep -rnE "VALID_CHANNELS|\bCHANNELS\b|家樂福|PX \+ 大全聯|Ok\+萊爾富|美聯社|市面經銷" frontend/src
  ```
  Expected: 無輸出。

- [ ] **Step 4: 跑測試確認通過**

Run: `FE_TEST`（不帶檔名，全套）→ 全部 PASS（基線 340 全過，新增測試也要過）。
Run: `FE_LINT src/pages/sales-forecast/ForecastUploadPage.jsx src/pages/sales-forecast/GiftForecastUploadPage.jsx src/pages/users/UserCreatePage.jsx src/pages/users/UserEditPage.jsx` → 與 HEAD 版相比無新增 error。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/sales-forecast/ForecastUploadPage.jsx \
  frontend/src/pages/sales-forecast/GiftForecastUploadPage.jsx \
  frontend/src/pages/users/UserCreatePage.jsx frontend/src/pages/users/UserEditPage.jsx \
  frontend/src/pages/__tests__/UserEditPage.test.jsx frontend/src/pages/__tests__/UserCreatePage.test.jsx \
  frontend/src/api/__tests__/forecastConfig.test.js frontend/src/api/__tests__/forecast.test.js \
  frontend/src/components/forecast/__tests__/AddItemDialog.test.jsx \
  frontend/src/pages/production/__tests__/ProductionPlanPage.test.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastUploadPage.test.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastConfigDetailPage.test.jsx \
  frontend/src/pages/sales-forecast/__tests__/ForecastListPage.test.jsx \
  frontend/src/pages/sales-forecast/__tests__/ReopenDialog.test.jsx
git commit -m "feat(F130): 前端上傳頁與使用者頁改由 API 取得 14 通路"
```

---

### Task 6: 全套驗證與規格狀態

**Files:**
- Rename: `spec/feat/F130-channels-config/status.todo` → `status.done`

**Interfaces:**
- Consumes: Task 1–5 全部改動。

- [ ] **Step 1: 全專案殘留檢查**

```bash
grep -rnE "家樂福|PX \+ 大全聯|Ok\+萊爾富|美聯社|市面經銷" backend/src frontend/src frontend/e2e scripts \
  | grep -v "db/migration/V[0-9]*__" | grep -v ChannelsV4MigrationTest
```
Expected: 無輸出（既有遷移檔與 V37 測試刻意保留舊名稱）。

- [ ] **Step 2: 後端全套**

腳本（寫成 `.sh` 後以 `< /dev/null` 執行）：
```bash
cd ~/SinkerProject26
C="docker compose -p sinker_test -f docker-compose.test.yml"
$C build backend_unit > /tmp/f130-be-build.log 2>&1
$C run --rm backend_unit sh ./gradlew test --continue > /tmp/f130-be.log 2>&1
$C down -v > /dev/null 2>&1
grep -aE "tests completed|BUILD (SUCCESSFUL|FAILED)" /tmp/f130-be.log
grep -aE " > .* FAILED" /tmp/f130-be.log | sed -E 's/ > .*//' | sort | uniq -c
docker compose ps --format '{{.Name}} {{.Status}}'
```
Expected: 失敗類別與數量和 Global Constraints 的基線相同或更少（新增的 4 個測試類全過）；開發容器仍為 Up。

- [ ] **Step 3: 前端全套與 lint**

```bash
docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx vitest run > /tmp/f130-fe.log 2>&1
grep -E "Test Files|Tests " /tmp/f130-fe.log | tail -2
docker run --rm -v /home/stadmin/SinkerProject26/frontend:/app -w /app node:20 npx eslint src/api/channels.js src/pages/sales-forecast src/pages/users src/api/forecast.js 2>&1 | tail -3
```
Expected: 測試全過；eslint 不超過基線 49 個 error（`src/pages/users` 為新增範圍，若有 error 需確認是否本次新增）。

- [ ] **Step 4: 開發環境實測（主控執行，非子代理）**

重建並啟動開發環境（`docker compose up -d --build`，不加 `-p`），確認後端 log 有 `Successfully applied` 包含 V37 或 `Current version of schema: 37`，並以 `sales` 帳號：
- `GET /api/channels` 回 14 個。
- 上傳頁通路下拉 14 個且順序正確。

- [ ] **Step 5: 規格狀態與 Commit**

```bash
git mv spec/feat/F130-channels-config/status.todo spec/feat/F130-channels-config/status.done
git commit -m "docs(F130): 任務完成"
```
