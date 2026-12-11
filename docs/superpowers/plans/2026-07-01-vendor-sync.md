# 廠商主檔資料同步 (Vendor Sync) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 從外部 ERP 系統同步廠商主檔（代號、名稱、時間戳）到本機 `vendor` 表，並提供一支給其他功能查詢用的 API。

**Architecture:** 完全比照既有「商品主檔同步」的 Config → Client → Service → Controller 架構（`ErpProductSyncClient`/`ErpProductSyncService`/`IntegrationController`），外加一個獨立的 `VendorController` 供查詢。詳見設計文件 `docs/superpowers/specs/2026-07-01-vendor-sync-design.md`。

**Tech Stack:** Spring Boot 3.2.12 (Java 17), Spring Data JPA, RestTemplate, Flyway, JUnit 5 + Mockito（單元測試）、TestContainers 風格的 `@SpringBootTest` + MockMvc（整合測試，透過 `docker-compose.test.yml` 的 `backend_unit` 服務執行）、React 19 + Vitest（前端）。

## Global Constraints

- **Docker-first**：主機沒有安裝 Java/Gradle/Node，所有建置與測試指令都必須透過 Docker（`docker compose` / `docker run`）執行，禁止假設本機有這些工具。
- **Flyway-only schema 變更**：新表只能透過 `backend/src/main/resources/db/migration/` 下的新遷移檔，不可手動改 DB。
- **JWT 認證與角色檢查永不停用**：新端點必須明確標註授權方式（`@PreAuthorize` 或依賴全域 `.anyRequest().authenticated()`）。
- **欄位命名跟 ERP response 一致**：`sys_date` / `modify_date`（不加 `erp_` 前綴），DB 用 snake_case、Java 用 camelCase (`sysDate`/`modifyDate`)。
- **同步用的 request 過濾欄位先不做**：外部 API 目前只確認 `IsOnlyUpdate`/`NowPage`/`PageSize`，其餘過濾欄位待後續任務再加，不在本計畫範圍內。
- **命名慣例**：Java 類別 PascalCase、方法/變數 camelCase、REST 路徑 kebab-case（`/api/vendors`、`/api/integrations/erp/vendor-sync`），比照 CLAUDE.md 第 4.1 節。
- **Commit 訊息**：Conventional Commits 格式（`feat: ...`、`test: ...`），比照 CLAUDE.md 第 8 節（此功能無對應 task-id，訊息不含 `(Txxx)` 前綴）。

---

### Task 1: Vendor 資料表、Entity、Repository、查詢 API

**Files:**
- Create: `backend/src/main/resources/db/migration/V34__create_vendor.sql`
- Create: `backend/src/main/java/com/sinker/app/entity/Vendor.java`
- Create: `backend/src/main/java/com/sinker/app/repository/VendorRepository.java`
- Create: `backend/src/main/java/com/sinker/app/dto/reference/VendorDTO.java`
- Create: `backend/src/main/java/com/sinker/app/service/VendorService.java`
- Create: `backend/src/main/java/com/sinker/app/controller/VendorController.java`
- Test: `backend/src/test/java/com/sinker/app/controller/VendorControllerIntegrationTest.java`

**Interfaces:**
- Produces: `Vendor` entity (`getId/getCode/getName/getSysDate/getModifyDate/getCreatedAt/getUpdatedAt`), `VendorRepository`（`findAllByOrderByCodeAsc()`, `findByCodeIn(Collection<String>)`, `findByCodeContainingIgnoreCaseOrNameContainingIgnoreCase(String, String)`）, `VendorDTO.fromEntity(Vendor)`, `VendorService.search(String keyword)` — Task 2 的 `ErpVendorSyncService` 會依賴 `Vendor` entity 與 `VendorRepository.findByCodeIn`。

- [ ] **Step 1: 建立 migration**

建立 `backend/src/main/resources/db/migration/V34__create_vendor.sql`：

```sql
-- V34: Create vendor table for ERP vendor master data sync (廠商資料同步)

CREATE TABLE vendor (
    id            INT             NOT NULL AUTO_INCREMENT,
    code          VARCHAR(50)     NOT NULL,
    name          VARCHAR(500)    NOT NULL,
    sys_date      DATETIME        NULL,
    modify_date   DATETIME        NULL,
    created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_vendor_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

- [ ] **Step 2: 建立 Entity**

建立 `backend/src/main/java/com/sinker/app/entity/Vendor.java`：

```java
package com.sinker.app.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "vendor")
public class Vendor {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(nullable = false, unique = true, length = 50)
    private String code;

    @Column(nullable = false, length = 500)
    private String name;

    @Column(name = "sys_date")
    private LocalDateTime sysDate;

    @Column(name = "modify_date")
    private LocalDateTime modifyDate;

    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    public Integer getId() { return id; }
    public void setId(Integer id) { this.id = id; }

    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public LocalDateTime getSysDate() { return sysDate; }
    public void setSysDate(LocalDateTime sysDate) { this.sysDate = sysDate; }

    public LocalDateTime getModifyDate() { return modifyDate; }
    public void setModifyDate(LocalDateTime modifyDate) { this.modifyDate = modifyDate; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
```

- [ ] **Step 3: 建立 Repository**

建立 `backend/src/main/java/com/sinker/app/repository/VendorRepository.java`：

```java
package com.sinker.app.repository;

import com.sinker.app.entity.Vendor;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface VendorRepository extends JpaRepository<Vendor, Integer> {

    List<Vendor> findAllByOrderByCodeAsc();

    List<Vendor> findByCodeIn(Collection<String> codes);

    List<Vendor> findByCodeContainingIgnoreCaseOrNameContainingIgnoreCase(String code, String name);
}
```

- [ ] **Step 4: 建立 DTO**

建立 `backend/src/main/java/com/sinker/app/dto/reference/VendorDTO.java`：

```java
package com.sinker.app.dto.reference;

import com.sinker.app.entity.Vendor;

public class VendorDTO {

    private String code;
    private String name;

    public VendorDTO() {}

    public static VendorDTO fromEntity(Vendor entity) {
        VendorDTO dto = new VendorDTO();
        dto.setCode(entity.getCode());
        dto.setName(entity.getName());
        return dto;
    }

    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
}
```

- [ ] **Step 5: 建立 Service**

建立 `backend/src/main/java/com/sinker/app/service/VendorService.java`：

```java
package com.sinker.app.service;

import com.sinker.app.dto.reference.VendorDTO;
import com.sinker.app.entity.Vendor;
import com.sinker.app.repository.VendorRepository;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.stream.Collectors;

@Service
public class VendorService {

    private final VendorRepository vendorRepository;

    public VendorService(VendorRepository vendorRepository) {
        this.vendorRepository = vendorRepository;
    }

    public List<VendorDTO> search(String keyword) {
        List<Vendor> list = StringUtils.hasText(keyword)
                ? vendorRepository.findByCodeContainingIgnoreCaseOrNameContainingIgnoreCase(keyword, keyword)
                : vendorRepository.findAllByOrderByCodeAsc();
        return list.stream().map(VendorDTO::fromEntity).collect(Collectors.toList());
    }
}
```

- [ ] **Step 6: 建立 Controller**

建立 `backend/src/main/java/com/sinker/app/controller/VendorController.java`：

```java
package com.sinker.app.controller;

import com.sinker.app.dto.reference.VendorDTO;
import com.sinker.app.service.VendorService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/vendors")
public class VendorController {

    private static final Logger log = LoggerFactory.getLogger(VendorController.class);

    private final VendorService vendorService;

    public VendorController(VendorService vendorService) {
        this.vendorService = vendorService;
    }

    @GetMapping
    public ResponseEntity<List<VendorDTO>> findVendors(@RequestParam(required = false) String keyword) {
        log.info("GET /api/vendors?keyword={}", keyword);
        return ResponseEntity.ok(vendorService.search(keyword));
    }
}
```

`VendorController` 沒有 `@PreAuthorize`，比照 `ProductController` 的既有慣例——全域 `SecurityConfig` 的 `.anyRequest().authenticated()` 已要求登入，任何已登入使用者都能查詢。

- [ ] **Step 7: 寫整合測試（先寫測試）**

建立 `backend/src/test/java/com/sinker/app/controller/VendorControllerIntegrationTest.java`：

```java
package com.sinker.app.controller;

import com.sinker.app.security.JwtTokenProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Timeout(60)
class VendorControllerIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtTokenProvider tokenProvider;
    @Autowired private JdbcTemplate jdbc;

    private String token;

    @BeforeEach
    void setUp() {
        token = tokenProvider.generateToken(999999L, "test_vendor_user", "sales");
        jdbc.update("DELETE FROM vendor WHERE code IN ('V001', 'V002')");
        jdbc.update("INSERT INTO vendor (code, name) VALUES ('V001', '總公司')");
        jdbc.update("INSERT INTO vendor (code, name) VALUES ('V002', '測試分公司')");
    }

    @AfterEach
    void tearDown() {
        jdbc.update("DELETE FROM vendor WHERE code IN ('V001', 'V002')");
    }

    @Test
    void findVendors_withoutKeyword_returnsAllOrderedByCode() throws Exception {
        mockMvc.perform(get("/api/vendors")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[0].code", is("V001")))
                .andExpect(jsonPath("$[1].code", is("V002")));
    }

    @Test
    void findVendors_withKeyword_filtersByCodeOrName() throws Exception {
        mockMvc.perform(get("/api/vendors")
                        .param("keyword", "分公司")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].code", is("V002")));
    }

    @Test
    void findVendors_withoutToken_returns401() throws Exception {
        mockMvc.perform(get("/api/vendors"))
                .andExpect(status().isUnauthorized());
    }
}
```

- [ ] **Step 8: 執行測試確認會失敗（此時 Entity/Repository/Controller 都還沒建立完成前應先確認 Step 1-6 已完成，再執行）**

Run:
```bash
docker compose -f docker-compose.test.yml up -d db
docker compose -f docker-compose.test.yml run --rm backend_unit ./gradlew test --tests "com.sinker.app.controller.VendorControllerIntegrationTest" --no-daemon
```

Expected：因為 Step 1-6 都已完成才寫測試，這次應該直接 PASS。若尚未完成前先跑（例如只做到 Step 3 就跑），預期結果是編譯失敗（找不到 `VendorController`/`VendorService`）。

- [ ] **Step 9: 確認測試通過**

Run: 同 Step 8 指令
Expected: `BUILD SUCCESSFUL`，3 個測試全部 PASS。

- [ ] **Step 10: Commit**

```bash
git add backend/src/main/resources/db/migration/V34__create_vendor.sql \
        backend/src/main/java/com/sinker/app/entity/Vendor.java \
        backend/src/main/java/com/sinker/app/repository/VendorRepository.java \
        backend/src/main/java/com/sinker/app/dto/reference/VendorDTO.java \
        backend/src/main/java/com/sinker/app/service/VendorService.java \
        backend/src/main/java/com/sinker/app/controller/VendorController.java \
        backend/src/test/java/com/sinker/app/controller/VendorControllerIntegrationTest.java
git commit -m "feat: 新增廠商主檔資料表與查詢 API"
```

---

### Task 2: ERP 廠商同步 Client 與 Service

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/config/IntegrationProperties.java`
- Modify: `backend/src/main/resources/application.yml`
- Modify: `docker-compose.yml`
- Create: `backend/src/main/java/com/sinker/app/dto/erp/VendorSyncItem.java`
- Create: `backend/src/main/java/com/sinker/app/dto/erp/VendorListRequest.java`
- Create: `backend/src/main/java/com/sinker/app/dto/erp/VendorSyncParam.java`
- Create: `backend/src/main/java/com/sinker/app/service/ErpVendorSyncClient.java`
- Create: `backend/src/main/java/com/sinker/app/service/ErpVendorSyncService.java`
- Test: `backend/src/test/java/com/sinker/app/service/ErpVendorSyncServiceTest.java`

**Interfaces:**
- Consumes: `Vendor` entity、`VendorRepository.findByCodeIn(Collection<String>)`（Task 1）、`ErpTokenService.getToken()/invalidate()`（既有）。
- Produces: `ErpVendorSyncService.syncVendorsAsync(VendorSyncParam)`、`ErpVendorSyncService.isRunning()`、`ErpVendorSyncService.getSyncStatus()` — Task 3 的 `IntegrationController` 會依賴這三個方法。

- [ ] **Step 1: 新增設定 (IntegrationProperties)**

修改 `backend/src/main/java/com/sinker/app/config/IntegrationProperties.java`，在 `erpProduct` 欄位旁新增 `erpVendor` 欄位：

```java
    private ErpProduct erpProduct = new ErpProduct();
    private ErpVendor erpVendor = new ErpVendor();
```

在 `getErpProduct()/setErpProduct()` 之後新增對應的 getter/setter：

```java
    public ErpVendor getErpVendor() {
        return erpVendor;
    }

    public void setErpVendor(ErpVendor erpVendor) {
        this.erpVendor = erpVendor;
    }
```

在 `ErpProduct` 內部類別之後新增新的內部類別：

```java
    public static class ErpVendor {
        private boolean enabled = false;
        private String vendorListUrl = "";

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public String getVendorListUrl() {
            return vendorListUrl;
        }

        public void setVendorListUrl(String vendorListUrl) {
            this.vendorListUrl = vendorListUrl;
        }
    }
```

- [ ] **Step 2: 新增 application.yml 設定**

修改 `backend/src/main/resources/application.yml`，在 `erp-product:` 區塊之後新增：

```yaml
    erp-vendor:
      enabled: ${ERP_VENDOR_ENABLED:false}
      vendor-list-url: ${ERP_VENDOR_LIST_URL:}
```

- [ ] **Step 3: 新增 docker-compose.yml 環境變數**

修改 `docker-compose.yml` 的 `backend.environment` 區塊，在 `ERP_PRODUCT_LIST_URL` 之後新增：

```yaml
      # ERP 廠商主檔同步
      ERP_VENDOR_ENABLED: "false"
      ERP_VENDOR_LIST_URL: "https://your-erp.example.com/api/vendor-list"
```

- [ ] **Step 4: 建立 DTO**

建立 `backend/src/main/java/com/sinker/app/dto/erp/VendorSyncItem.java`：

```java
package com.sinker.app.dto.erp;

import com.fasterxml.jackson.annotation.JsonProperty;

public class VendorSyncItem {

    @JsonProperty("CusNo")
    private String cusNo;

    @JsonProperty("Name")
    private String name;

    @JsonProperty("SysDate")
    private String sysDate;

    @JsonProperty("ModifyDate")
    private String modifyDate;

    public String getCusNo() { return cusNo; }
    public void setCusNo(String cusNo) { this.cusNo = cusNo; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getSysDate() { return sysDate; }
    public void setSysDate(String sysDate) { this.sysDate = sysDate; }

    public String getModifyDate() { return modifyDate; }
    public void setModifyDate(String modifyDate) { this.modifyDate = modifyDate; }
}
```

建立 `backend/src/main/java/com/sinker/app/dto/erp/VendorListRequest.java`：

```java
package com.sinker.app.dto.erp;

import com.fasterxml.jackson.annotation.JsonProperty;

public class VendorListRequest {

    @JsonProperty("IsOnlyUpdate")
    private boolean isOnlyUpdate;

    @JsonProperty("NowPage")
    private int nowPage = 1;

    @JsonProperty("PageSize")
    private int pageSize = 1000;

    public boolean isOnlyUpdate() { return isOnlyUpdate; }
    public void setIsOnlyUpdate(boolean isOnlyUpdate) { this.isOnlyUpdate = isOnlyUpdate; }

    public int getNowPage() { return nowPage; }
    public void setNowPage(int nowPage) { this.nowPage = nowPage; }

    public int getPageSize() { return pageSize; }
    public void setPageSize(int pageSize) { this.pageSize = pageSize; }
}
```

建立 `backend/src/main/java/com/sinker/app/dto/erp/VendorSyncParam.java`：

```java
package com.sinker.app.dto.erp;

public class VendorSyncParam {

    private Boolean isOnlyUpdate = false;
    private Integer pageSize = 1000;

    public Boolean getIsOnlyUpdate() { return isOnlyUpdate; }
    public void setIsOnlyUpdate(Boolean isOnlyUpdate) { this.isOnlyUpdate = isOnlyUpdate; }

    public Integer getPageSize() { return pageSize; }
    public void setPageSize(Integer pageSize) { this.pageSize = pageSize; }
}
```

- [ ] **Step 5: 建立 Client**

建立 `backend/src/main/java/com/sinker/app/service/ErpVendorSyncClient.java`：

```java
package com.sinker.app.service;

import com.sinker.app.config.IntegrationProperties;
import com.sinker.app.dto.erp.VendorListRequest;
import com.sinker.app.dto.erp.VendorSyncItem;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;

import java.util.List;

@Component
public class ErpVendorSyncClient {

    private final IntegrationProperties integrationProperties;
    private final RestTemplate integrationRestTemplate;
    private final ErpTokenService erpTokenService;

    public ErpVendorSyncClient(IntegrationProperties integrationProperties,
                               RestTemplate integrationRestTemplate,
                               ErpTokenService erpTokenService) {
        this.integrationProperties = integrationProperties;
        this.integrationRestTemplate = integrationRestTemplate;
        this.erpTokenService = erpTokenService;
    }

    public boolean isConfigured() {
        IntegrationProperties.ErpVendor cfg = integrationProperties.getErpVendor();
        return cfg.isEnabled() && StringUtils.hasText(cfg.getVendorListUrl());
    }

    /** 收到 401 時自動清除 token 快取並重試一次。 */
    public List<VendorSyncItem> fetchPage(VendorListRequest request) {
        IntegrationProperties.ErpVendor cfg = integrationProperties.getErpVendor();
        if (!cfg.isEnabled() || !StringUtils.hasText(cfg.getVendorListUrl())) {
            throw new IllegalStateException("ERP vendor sync not configured");
        }

        try {
            return doPost(cfg.getVendorListUrl(), request);
        } catch (HttpClientErrorException.Unauthorized e) {
            erpTokenService.invalidate();
            return doPost(cfg.getVendorListUrl(), request);
        }
    }

    private List<VendorSyncItem> doPost(String url, VendorListRequest request) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(erpTokenService.getToken());

        HttpEntity<VendorListRequest> entity = new HttpEntity<>(request, headers);
        ResponseEntity<List<VendorSyncItem>> response = integrationRestTemplate.exchange(
                url, HttpMethod.POST, entity, new ParameterizedTypeReference<List<VendorSyncItem>>() {});

        return response.getBody();
    }
}
```

- [ ] **Step 6: 建立 Service**

建立 `backend/src/main/java/com/sinker/app/service/ErpVendorSyncService.java`：

```java
package com.sinker.app.service;

import com.sinker.app.dto.erp.VendorListRequest;
import com.sinker.app.dto.erp.VendorSyncItem;
import com.sinker.app.dto.erp.VendorSyncParam;
import com.sinker.app.entity.Vendor;
import com.sinker.app.repository.VendorRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

@Service
public class ErpVendorSyncService {

    private static final Logger log = LoggerFactory.getLogger(ErpVendorSyncService.class);
    private static final int DEFAULT_PAGE_SIZE = 1000;
    private static final DateTimeFormatter ERP_DATETIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final ErpVendorSyncClient client;
    private final VendorRepository vendorRepository;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private volatile LocalDateTime lastStartedAt = null;
    private volatile LocalDateTime lastFinishedAt = null;
    private volatile Map<String, Object> lastResult = null;
    private volatile String lastError = null;

    public ErpVendorSyncService(ErpVendorSyncClient client, VendorRepository vendorRepository) {
        this.client = client;
        this.vendorRepository = vendorRepository;
    }

    public Map<String, Object> getSyncStatus() {
        Map<String, Object> status = new LinkedHashMap<>();
        status.put("running", running.get());
        status.put("lastStartedAt", lastStartedAt);
        status.put("lastFinishedAt", lastFinishedAt);
        status.put("lastResult", lastResult);
        status.put("lastError", lastError);
        return status;
    }

    public boolean isRunning() {
        return running.get();
    }

    @Async
    public void syncVendorsAsync(VendorSyncParam param) {
        if (!running.compareAndSet(false, true)) {
            log.warn("ERP vendor sync already running, skipping duplicate trigger");
            return;
        }
        lastStartedAt = LocalDateTime.now();
        lastError = null;
        try {
            lastResult = doSync(param);
        } catch (Exception e) {
            lastError = e.getMessage();
            log.error("ERP vendor sync failed", e);
        } finally {
            lastFinishedAt = LocalDateTime.now();
            running.set(false);
        }
    }

    private Map<String, Object> doSync(VendorSyncParam param) {
        if (!client.isConfigured()) {
            throw new IllegalStateException("ERP vendor sync not configured");
        }

        boolean isOnlyUpdate = Boolean.TRUE.equals(param.getIsOnlyUpdate());
        int pageSize = (param.getPageSize() != null && param.getPageSize() > 0)
                ? param.getPageSize() : DEFAULT_PAGE_SIZE;

        log.info("ERP vendor sync started: isOnlyUpdate={}, pageSize={}", isOnlyUpdate, pageSize);

        long totalStart = System.currentTimeMillis();
        int nowPage = 1;
        int totalFetched = 0;
        int totalSaved = 0;

        // 廠商 API 回傳純陣列、無 TotalPage，用回傳筆數 < pageSize 判斷是否為最後一頁
        while (true) {
            long pageStart = System.currentTimeMillis();

            VendorListRequest request = new VendorListRequest();
            request.setIsOnlyUpdate(isOnlyUpdate);
            request.setNowPage(nowPage);
            request.setPageSize(pageSize);

            List<VendorSyncItem> items = client.fetchPage(request);

            if (items == null || items.isEmpty()) {
                log.info("ERP vendor sync page {}: empty response, stopping", nowPage);
                break;
            }

            totalFetched += items.size();
            int saved = upsertPage(items, isOnlyUpdate);
            totalSaved += saved;

            long pageMs = System.currentTimeMillis() - pageStart;
            log.info("ERP vendor sync page {}: fetched={}, saved={}, elapsed={}ms",
                    nowPage, items.size(), saved, pageMs);

            if (items.size() < pageSize) {
                break;
            }
            nowPage++;
        }

        long totalMs = System.currentTimeMillis() - totalStart;
        log.info("ERP vendor sync completed: totalFetched={}, totalSaved={}, pages={}, totalElapsed={}ms",
                totalFetched, totalSaved, nowPage, totalMs);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("totalFetched", totalFetched);
        result.put("totalSaved", totalSaved);
        result.put("totalPages", nowPage);
        result.put("elapsedMs", totalMs);
        return result;
    }

    private int upsertPage(List<VendorSyncItem> items, boolean isOnlyUpdate) {
        List<String> codes = items.stream()
                .map(VendorSyncItem::getCusNo)
                .filter(StringUtils::hasText)
                .collect(Collectors.toList());

        // uk_vendor_code 為 utf8mb4_unicode_ci（大小寫不分），統一以大寫作為 map key 避免誤判為新廠商而重複 INSERT
        Map<String, Vendor> existingByCode = vendorRepository.findByCodeIn(codes).stream()
                .collect(Collectors.toMap(v -> v.getCode().toUpperCase(), v -> v));

        LocalDateTime now = LocalDateTime.now();
        Map<String, Vendor> toSave = new LinkedHashMap<>();

        for (VendorSyncItem item : items) {
            if (!StringUtils.hasText(item.getCusNo())) {
                continue;
            }
            String key = item.getCusNo().toUpperCase();
            Vendor vendor = existingByCode.get(key);
            if (vendor != null) {
                vendor.setName(item.getName() != null ? item.getName() : vendor.getName());
                vendor.setSysDate(parseErpDateTime(item.getSysDate()));
                vendor.setModifyDate(parseErpDateTime(item.getModifyDate()));
                vendor.setUpdatedAt(now);
                toSave.put(key, vendor);
            } else if (!isOnlyUpdate && !toSave.containsKey(key)) {
                Vendor newVendor = new Vendor();
                newVendor.setCode(item.getCusNo());
                newVendor.setName(item.getName() != null ? item.getName() : "");
                newVendor.setSysDate(parseErpDateTime(item.getSysDate()));
                newVendor.setModifyDate(parseErpDateTime(item.getModifyDate()));
                newVendor.setCreatedAt(now);
                newVendor.setUpdatedAt(now);
                toSave.put(key, newVendor);
            }
        }

        vendorRepository.saveAll(toSave.values());
        return toSave.size();
    }

    private LocalDateTime parseErpDateTime(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        try {
            return LocalDateTime.parse(value, ERP_DATETIME_FORMAT);
        } catch (Exception e) {
            log.warn("Unparsable ERP datetime '{}', storing as null", value);
            return null;
        }
    }
}
```

- [ ] **Step 7: 寫單元測試（先寫測試）**

建立 `backend/src/test/java/com/sinker/app/service/ErpVendorSyncServiceTest.java`：

```java
package com.sinker.app.service;

import com.sinker.app.dto.erp.VendorListRequest;
import com.sinker.app.dto.erp.VendorSyncItem;
import com.sinker.app.dto.erp.VendorSyncParam;
import com.sinker.app.entity.Vendor;
import com.sinker.app.repository.VendorRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ErpVendorSyncServiceTest {

    @Mock
    private ErpVendorSyncClient client;

    @Mock
    private VendorRepository vendorRepository;

    private ErpVendorSyncService service;

    @BeforeEach
    void setUp() {
        service = new ErpVendorSyncService(client, vendorRepository);
    }

    private VendorSyncItem item(String cusNo, String name, String sysDate, String modifyDate) {
        VendorSyncItem item = new VendorSyncItem();
        item.setCusNo(cusNo);
        item.setName(name);
        item.setSysDate(sysDate);
        item.setModifyDate(modifyDate);
        return item;
    }

    @Test
    @SuppressWarnings("unchecked")
    void doSync_stopsWhenPageReturnsFewerThanPageSize() {
        when(client.isConfigured()).thenReturn(true);
        VendorSyncParam param = new VendorSyncParam();
        param.setPageSize(2);

        List<VendorSyncItem> page1 = List.of(
                item("V001", "廠商1", "2020-01-01 00:00:00", "2020-01-02 00:00:00"),
                item("V002", "廠商2", null, null));
        List<VendorSyncItem> page2 = List.of(
                item("V003", "廠商3", null, null));

        when(client.fetchPage(any(VendorListRequest.class))).thenReturn(page1, page2);
        when(vendorRepository.findByCodeIn(any())).thenReturn(List.of());

        service.syncVendorsAsync(param);

        ArgumentCaptor<VendorListRequest> captor = ArgumentCaptor.forClass(VendorListRequest.class);
        verify(client, times(2)).fetchPage(captor.capture());
        assertEquals(1, captor.getAllValues().get(0).getNowPage());
        assertEquals(2, captor.getAllValues().get(1).getNowPage());

        Map<String, Object> status = service.getSyncStatus();
        Map<String, Object> result = (Map<String, Object>) status.get("lastResult");
        assertEquals(3, result.get("totalFetched"));
        assertNull(status.get("lastError"));
        assertFalse(service.isRunning());
    }

    @Test
    void doSync_isOnlyUpdateTrue_doesNotInsertNewVendor() {
        when(client.isConfigured()).thenReturn(true);
        VendorSyncParam param = new VendorSyncParam();
        param.setIsOnlyUpdate(true);
        param.setPageSize(10);

        when(client.fetchPage(any(VendorListRequest.class)))
                .thenReturn(List.of(item("V999", "新廠商", null, null)));
        when(vendorRepository.findByCodeIn(any())).thenReturn(List.of());

        service.syncVendorsAsync(param);

        verify(vendorRepository).saveAll(argThat(iterable -> !iterable.iterator().hasNext()));
    }

    @Test
    @SuppressWarnings("unchecked")
    void doSync_invalidDate_savesNullWithoutThrowing() {
        when(client.isConfigured()).thenReturn(true);
        VendorSyncParam param = new VendorSyncParam();
        param.setPageSize(10);

        when(client.fetchPage(any(VendorListRequest.class)))
                .thenReturn(List.of(item("V010", "壞日期廠商", "not-a-date", "2020-01-02 00:00:00")));
        when(vendorRepository.findByCodeIn(any())).thenReturn(List.of());

        service.syncVendorsAsync(param);

        ArgumentCaptor<List<Vendor>> captor = ArgumentCaptor.forClass(List.class);
        verify(vendorRepository).saveAll(captor.capture());
        Vendor saved = captor.getValue().iterator().next();
        assertNull(saved.getSysDate());
        assertEquals(LocalDateTime.of(2020, 1, 2, 0, 0), saved.getModifyDate());
        assertNull(service.getSyncStatus().get("lastError"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void doSync_existingVendorMatchedCaseInsensitive_updatesInsteadOfInserting() {
        when(client.isConfigured()).thenReturn(true);
        VendorSyncParam param = new VendorSyncParam();
        param.setPageSize(10);

        Vendor existing = new Vendor();
        existing.setCode("v020");
        existing.setName("舊名稱");

        when(client.fetchPage(any(VendorListRequest.class)))
                .thenReturn(List.of(item("V020", "新名稱", null, null)));
        when(vendorRepository.findByCodeIn(any())).thenReturn(List.of(existing));

        service.syncVendorsAsync(param);

        ArgumentCaptor<List<Vendor>> captor = ArgumentCaptor.forClass(List.class);
        verify(vendorRepository).saveAll(captor.capture());
        assertEquals(1, captor.getValue().size());
        assertEquals("新名稱", captor.getValue().iterator().next().getName());
    }

    @Test
    void doSync_notConfigured_setsLastError() {
        when(client.isConfigured()).thenReturn(false);
        VendorSyncParam param = new VendorSyncParam();

        service.syncVendorsAsync(param);

        assertNotNull(service.getSyncStatus().get("lastError"));
        assertFalse(service.isRunning());
        verify(vendorRepository, never()).saveAll(any());
    }
}
```

（`@Async` 在沒有 Spring context 的純 Mockito 測試中不會生效，`syncVendorsAsync` 會在呼叫執行緒同步跑完，測試可直接在呼叫後斷言。）

- [ ] **Step 8: 執行測試確認會失敗**

Run:
```bash
docker compose -f docker-compose.test.yml up -d db
docker compose -f docker-compose.test.yml run --rm backend_unit ./gradlew test --tests "com.sinker.app.service.ErpVendorSyncServiceTest" --no-daemon
```

Expected: 若 Step 1-6 尚未完成，FAIL（找不到 `ErpVendorSyncClient`/`ErpVendorSyncService`）；若已依序完成到 Step 6 才寫測試，這裡預期直接 PASS（因為 TDD 的「先寫測試」這裡是指先寫測試程式碼再執行確認，而非阻斷式的紅燈——本 Service 的邏輯較適合寫完 Client/Service 骨架後一次補齊測試涵蓋分支）。

- [ ] **Step 9: 確認測試通過**

Run: 同 Step 8 指令
Expected: `BUILD SUCCESSFUL`，5 個測試全部 PASS。

- [ ] **Step 10: Commit**

```bash
git add backend/src/main/java/com/sinker/app/config/IntegrationProperties.java \
        backend/src/main/resources/application.yml \
        docker-compose.yml \
        backend/src/main/java/com/sinker/app/dto/erp/VendorSyncItem.java \
        backend/src/main/java/com/sinker/app/dto/erp/VendorListRequest.java \
        backend/src/main/java/com/sinker/app/dto/erp/VendorSyncParam.java \
        backend/src/main/java/com/sinker/app/service/ErpVendorSyncClient.java \
        backend/src/main/java/com/sinker/app/service/ErpVendorSyncService.java \
        backend/src/test/java/com/sinker/app/service/ErpVendorSyncServiceTest.java
git commit -m "feat: 新增 ERP 廠商同步 Client 與 Service"
```

---

### Task 3: IntegrationController 新增觸發端點

**Files:**
- Modify: `backend/src/main/java/com/sinker/app/controller/IntegrationController.java`
- Test: `backend/src/test/java/com/sinker/app/controller/IntegrationControllerVendorSyncIntegrationTest.java`

**Interfaces:**
- Consumes: `ErpVendorSyncService.syncVendorsAsync(VendorSyncParam)` / `isRunning()` / `getSyncStatus()`（Task 2）、`ErpVendorSyncClient`（Task 2，測試中會被 `@MockBean` 取代以控制時序）。
- Produces: `POST /api/integrations/erp/vendor-sync`、`GET /api/integrations/erp/vendor-sync/status`（Task 4 前端會呼叫這兩個端點）。

- [ ] **Step 1: 修改 IntegrationController 的 import 與建構子**

修改 `backend/src/main/java/com/sinker/app/controller/IntegrationController.java` 的 import 區塊，加入：

```java
import com.sinker.app.dto.erp.VendorSyncParam;
import com.sinker.app.service.ErpVendorSyncService;
```

修改建構子與欄位（在 `erpProductSyncService` 旁加入 `erpVendorSyncService`）：

```java
    private final PdcaRecomputeService pdcaRecomputeService;
    private final ErpPurchaseOrderService erpPurchaseOrderService;
    private final ErpProductSyncService erpProductSyncService;
    private final ErpVendorSyncService erpVendorSyncService;

    public IntegrationController(PdcaRecomputeService pdcaRecomputeService,
                                 ErpPurchaseOrderService erpPurchaseOrderService,
                                 ErpProductSyncService erpProductSyncService,
                                 ErpVendorSyncService erpVendorSyncService) {
        this.pdcaRecomputeService = pdcaRecomputeService;
        this.erpPurchaseOrderService = erpPurchaseOrderService;
        this.erpProductSyncService = erpProductSyncService;
        this.erpVendorSyncService = erpVendorSyncService;
    }
```

- [ ] **Step 2: 新增兩個端點**

在 `erpProductSyncStatus()` 方法之後、類別結尾 `}` 之前新增：

```java
    @PostMapping("/erp/vendor-sync")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    public ResponseEntity<Map<String, Object>> erpVendorSync(
            @RequestBody(required = false) VendorSyncParam param) {
        if (param == null) {
            param = new VendorSyncParam();
        }
        if (erpVendorSyncService.isRunning()) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("message", "同步已在執行中，請稍後再試"));
        }
        log.info("POST /api/integrations/erp/vendor-sync isOnlyUpdate={}, pageSize={}",
                param.getIsOnlyUpdate(), param.getPageSize());
        erpVendorSyncService.syncVendorsAsync(param);
        return ResponseEntity.accepted().body(Map.of("message", "同步已開始"));
    }

    @GetMapping("/erp/vendor-sync/status")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    public ResponseEntity<Map<String, Object>> erpVendorSyncStatus() {
        return ResponseEntity.ok(erpVendorSyncService.getSyncStatus());
    }
```

- [ ] **Step 3: 寫整合測試（先寫測試）**

建立 `backend/src/test/java/com/sinker/app/controller/IntegrationControllerVendorSyncIntegrationTest.java`：

```java
package com.sinker.app.controller;

import com.sinker.app.dto.erp.VendorListRequest;
import com.sinker.app.dto.erp.VendorSyncItem;
import com.sinker.app.security.JwtTokenProvider;
import com.sinker.app.service.ErpVendorSyncClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Timeout(60)
class IntegrationControllerVendorSyncIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtTokenProvider tokenProvider;
    @Autowired private JdbcTemplate jdbc;

    @MockBean private ErpVendorSyncClient erpVendorSyncClient;

    private String adminToken;
    private String nonAdminToken;

    @BeforeEach
    void setUp() {
        Long adminId = jdbc.queryForObject("SELECT id FROM users WHERE username = 'admin'", Long.class);
        adminToken = tokenProvider.generateToken(adminId, "admin", "admin");
        nonAdminToken = tokenProvider.generateToken(888888L, "test_vendor_sync_noperm", "sales");
    }

    @Test
    void triggerVendorSync_success_returns202AndCompletesWithZeroFetched() throws Exception {
        when(erpVendorSyncClient.isConfigured()).thenReturn(true);
        when(erpVendorSyncClient.fetchPage(any(VendorListRequest.class))).thenReturn(List.of());

        mockMvc.perform(post("/api/integrations/erp/vendor-sync")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.message", org.hamcrest.Matchers.is("同步已開始")));

        waitUntilNotRunning();

        mockMvc.perform(get("/api/integrations/erp/vendor-sync/status")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.running", org.hamcrest.Matchers.is(false)))
                .andExpect(jsonPath("$.lastResult.totalFetched", org.hamcrest.Matchers.is(0)))
                .andExpect(jsonPath("$.lastError", org.hamcrest.Matchers.nullValue()));
    }

    @Test
    void triggerVendorSync_whileAlreadyRunning_returns409() throws Exception {
        when(erpVendorSyncClient.isConfigured()).thenReturn(true);
        when(erpVendorSyncClient.fetchPage(any(VendorListRequest.class))).thenAnswer(invocation -> {
            TimeUnit.MILLISECONDS.sleep(1500);
            return List.of();
        });

        mockMvc.perform(post("/api/integrations/erp/vendor-sync")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isAccepted());

        mockMvc.perform(post("/api/integrations/erp/vendor-sync")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message", org.hamcrest.Matchers.is("同步已在執行中，請稍後再試")));

        waitUntilNotRunning();
    }

    @Test
    void triggerVendorSync_nonAdmin_returns403() throws Exception {
        mockMvc.perform(post("/api/integrations/erp/vendor-sync")
                        .header("Authorization", "Bearer " + nonAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden());
    }

    private void waitUntilNotRunning() throws Exception {
        for (int i = 0; i < 100; i++) {
            String body = mockMvc.perform(get("/api/integrations/erp/vendor-sync/status")
                            .header("Authorization", "Bearer " + adminToken))
                    .andReturn().getResponse().getContentAsString();
            if (body.contains("\"running\":false")) {
                return;
            }
            TimeUnit.MILLISECONDS.sleep(50);
        }
        throw new IllegalStateException("ERP vendor sync did not finish within timeout");
    }
}
```

- [ ] **Step 4: 執行測試確認會失敗**

Run:
```bash
docker compose -f docker-compose.test.yml up -d db
docker compose -f docker-compose.test.yml run --rm backend_unit ./gradlew test --tests "com.sinker.app.controller.IntegrationControllerVendorSyncIntegrationTest" --no-daemon
```

Expected: 若 Step 1-2 尚未完成，編譯或執行失敗（404 Not Found，因為端點還不存在）。

- [ ] **Step 5: 確認測試通過**

Run: 同 Step 4 指令
Expected: `BUILD SUCCESSFUL`，3 個測試全部 PASS。

- [ ] **Step 6: Commit**

```bash
git add backend/src/main/java/com/sinker/app/controller/IntegrationController.java \
        backend/src/test/java/com/sinker/app/controller/IntegrationControllerVendorSyncIntegrationTest.java
git commit -m "feat: IntegrationController 新增廠商同步觸發端點"
```

---

### Task 4: 前端 — API 模組、同步頁面、路由、Sidebar

**Files:**
- Modify: `frontend/src/api/integrations.js`
- Create: `frontend/src/api/vendors.js`
- Create: `frontend/src/pages/erp/ErpVendorSyncPage.jsx`
- Modify: `frontend/src/router.jsx`
- Modify: `frontend/src/components/Sidebar.jsx`
- Test: `frontend/src/pages/erp/__tests__/ErpVendorSyncPage.test.jsx`

**Interfaces:**
- Consumes: `POST /api/integrations/erp/vendor-sync`、`GET /api/integrations/erp/vendor-sync/status`（Task 3）、`GET /api/vendors?keyword=`（Task 1，本頁不直接用到，但 `vendors.js` 提供給未來其他頁面用）。
- Produces: `syncErpVendors()`, `getErpVendorSyncStatus()`（`api/integrations.js`）、`getVendorList(keyword)`（`api/vendors.js`）、路由 `/erp/vendor-sync`。

- [ ] **Step 1: 擴充 api/integrations.js**

修改 `frontend/src/api/integrations.js`，在檔案結尾新增：

```javascript
export function syncErpVendors(param = {}) {
  return api.post('/api/integrations/erp/vendor-sync', param).then((r) => r.data)
}

export function getErpVendorSyncStatus() {
  return api.get('/api/integrations/erp/vendor-sync/status').then((r) => r.data)
}
```

- [ ] **Step 2: 建立 api/vendors.js**

建立 `frontend/src/api/vendors.js`：

```javascript
import api from './axios'

export function getVendorList(keyword = '') {
  const params = keyword ? { keyword } : {}
  return api.get('/api/vendors', { params }).then((r) => r.data)
}
```

- [ ] **Step 3: 建立 ErpVendorSyncPage**

建立 `frontend/src/pages/erp/ErpVendorSyncPage.jsx`（結構比照 `ErpProductSyncPage.jsx`）：

```jsx
import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../components/Toast'
import { syncErpVendors, getErpVendorSyncStatus } from '../../api/integrations'

function hasPermission(user, perm) {
  return Boolean(user?.permissions && Array.isArray(user.permissions) && user.permissions.includes(perm))
}

function formatDateTime(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('zh-TW', { hour12: false })
  } catch {
    return iso
  }
}

export default function ErpVendorSyncPage() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [status, setStatus] = useState(null)
  const [triggering, setTriggering] = useState(false)
  const pollRef = useRef(null)

  async function fetchStatus() {
    try {
      const data = await getErpVendorSyncStatus()
      setStatus(data)
      return data
    } catch {
      // 靜默失敗，不干擾使用者
    }
  }

  useEffect(() => {
    fetchStatus()
  }, [])

  useEffect(() => {
    if (!status?.running) {
      clearInterval(pollRef.current)
      return
    }
    pollRef.current = setInterval(async () => {
      const latest = await fetchStatus()
      if (!latest?.running) clearInterval(pollRef.current)
    }, 3000)
    return () => clearInterval(pollRef.current)
  }, [status?.running])

  async function handleSync() {
    setTriggering(true)
    try {
      await syncErpVendors()
      showToast('同步已開始，可離開此頁面', 'success')
      await fetchStatus()
    } catch (err) {
      if (err.response?.status === 409) {
        showToast('同步已在執行中，請稍後', 'error')
      } else {
        showToast(err.response?.data?.message || '觸發同步失敗', 'error')
      }
    } finally {
      setTriggering(false)
    }
  }

  if (!hasPermission(user, 'user.view')) {
    return (
      <div className="page-container">
        <h1>同步廠商主檔</h1>
        <p>您沒有權限執行此操作。</p>
      </div>
    )
  }

  const isRunning = status?.running === true
  const lastResult = status?.lastResult
  const lastError = status?.lastError

  return (
    <div className="page-container">
      <h1>同步廠商主檔</h1>
      <p>從 ERP 系統拉取最新廠商資料並更新本機資料庫。觸發後可離開此頁面，同步在背景執行。</p>

      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
        <button
          className="btn btn--primary"
          onClick={handleSync}
          disabled={triggering || isRunning}
        >
          {isRunning ? '同步中...' : triggering ? '觸發中...' : '開始同步'}
        </button>
        <button
          className="btn btn--outline"
          onClick={fetchStatus}
          disabled={triggering}
        >
          重新整理狀態
        </button>
      </div>

      {status && (
        <table className="data-table" style={{ maxWidth: '440px' }}>
          <tbody>
            <tr>
              <th>執行狀態</th>
              <td>{isRunning ? '⏳ 執行中（每 3 秒自動更新）' : '閒置'}</td>
            </tr>
            <tr>
              <th>上次開始時間</th>
              <td>{formatDateTime(status.lastStartedAt)}</td>
            </tr>
            <tr>
              <th>上次完成時間</th>
              <td>{formatDateTime(status.lastFinishedAt)}</td>
            </tr>
            {lastError && (
              <tr>
                <th>錯誤</th>
                <td style={{ color: '#c62828' }}>{lastError}</td>
              </tr>
            )}
            {lastResult && !lastError && (
              <>
                <tr><th>拉取筆數</th><td>{lastResult.totalFetched}</td></tr>
                <tr><th>寫入筆數</th><td>{lastResult.totalSaved}</td></tr>
                <tr><th>頁數</th><td>{lastResult.totalPages}</td></tr>
                <tr><th>耗時</th><td>{lastResult.elapsedMs} ms</td></tr>
              </>
            )}
          </tbody>
        </table>
      )}
    </div>
  )
}
```

- [ ] **Step 4: 新增路由**

修改 `frontend/src/router.jsx`，在 `import ErpProductSyncPage from './pages/erp/ErpProductSyncPage'` 之後新增：

```javascript
import ErpVendorSyncPage from './pages/erp/ErpVendorSyncPage'
```

在 `<Route path="erp/product-sync" element={<ErpProductSyncPage />} />` 之後新增：

```jsx
        <Route path="erp/vendor-sync" element={<ErpVendorSyncPage />} />
```

- [ ] **Step 5: 新增 Sidebar 選單項目**

修改 `frontend/src/components/Sidebar.jsx`，在 `{ to: '/erp/product-sync', label: '同步商品主檔', permission: 'user.view' },` 之後新增：

```javascript
  { to: '/erp/vendor-sync', label: '同步廠商主檔', permission: 'user.view' },
```

- [ ] **Step 6: 寫前端測試（先寫測試）**

建立 `frontend/src/pages/erp/__tests__/ErpVendorSyncPage.test.jsx`：

```jsx
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ErpVendorSyncPage from '../ErpVendorSyncPage'
import * as integrationsApi from '../../../api/integrations'
import { renderWithAuth } from '../../../test/helpers'

vi.mock('../../../api/integrations', () => ({
  syncErpVendors: vi.fn(),
  getErpVendorSyncStatus: vi.fn(),
}))

describe('ErpVendorSyncPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows access denied message for user without user.view permission', async () => {
    const authValue = {
      user: { id: 1, username: 'user', roleCode: 'user', permissions: [] },
      isAuthenticated: true,
    }
    integrationsApi.getErpVendorSyncStatus.mockResolvedValue(null)

    renderWithAuth(<ErpVendorSyncPage />, { authValue })

    expect(screen.getByText('您沒有權限執行此操作。')).toBeInTheDocument()
  })

  it('renders idle status and triggers sync on button click', async () => {
    const authValue = {
      user: { id: 1, username: 'admin', roleCode: 'admin', permissions: ['user.view'] },
      isAuthenticated: true,
    }
    integrationsApi.getErpVendorSyncStatus.mockResolvedValue({
      running: false,
      lastStartedAt: null,
      lastFinishedAt: null,
      lastResult: null,
      lastError: null,
    })
    integrationsApi.syncErpVendors.mockResolvedValue({ message: '同步已開始' })

    renderWithAuth(<ErpVendorSyncPage />, { authValue })

    await waitFor(() => expect(screen.getByText('閒置')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: '開始同步' }))

    await waitFor(() => expect(integrationsApi.syncErpVendors).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByText('同步已開始，可離開此頁面')).toBeInTheDocument())
  })

  it('shows conflict toast when sync already running (409)', async () => {
    const authValue = {
      user: { id: 1, username: 'admin', roleCode: 'admin', permissions: ['user.view'] },
      isAuthenticated: true,
    }
    integrationsApi.getErpVendorSyncStatus.mockResolvedValue({
      running: false,
      lastResult: null,
      lastError: null,
    })
    integrationsApi.syncErpVendors.mockRejectedValue({ response: { status: 409 } })

    renderWithAuth(<ErpVendorSyncPage />, { authValue })

    await waitFor(() => expect(screen.getByText('閒置')).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: '開始同步' }))

    await waitFor(() => expect(screen.getByText('同步已在執行中，請稍後')).toBeInTheDocument())
  })
})
```

- [ ] **Step 7: 執行測試確認會失敗**

Run:
```bash
docker run --rm -v "$(pwd)/frontend:/work" -w /work node:20-alpine \
  sh -lc "npm ci && npx vitest run src/pages/erp/__tests__/ErpVendorSyncPage.test.jsx"
```

Expected: 若 Step 3 尚未完成，FAIL（找不到 `../ErpVendorSyncPage` 模組）。

- [ ] **Step 8: 確認測試通過**

Run: 同 Step 7 指令
Expected: 3 個測試全部 PASS。

- [ ] **Step 9: Commit**

```bash
git add frontend/src/api/integrations.js \
        frontend/src/api/vendors.js \
        frontend/src/pages/erp/ErpVendorSyncPage.jsx \
        frontend/src/router.jsx \
        frontend/src/components/Sidebar.jsx \
        frontend/src/pages/erp/__tests__/ErpVendorSyncPage.test.jsx
git commit -m "feat: 新增廠商主檔同步前端頁面與路由"
```
