package com.sinker.app.controller;

import com.sinker.app.security.JwtTokenProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ForecastPeriodControllerIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtTokenProvider tokenProvider;
    @Autowired private JdbcTemplate jdbc;

    private String adminToken;
    private String salesToken;

    @BeforeEach
    void setUp() {
        cleanUp();
        Long adminId = jdbc.queryForObject("SELECT id FROM users WHERE username = 'admin'", Long.class);
        adminToken = tokenProvider.generateToken(adminId, "admin", "admin");
        // 業務角色只有 view，沒有 edit
        salesToken = tokenProvider.generateToken(adminId, "admin", "sales");
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM sales_forecast WHERE month IN ('209901','209902')");
        jdbc.update("DELETE FROM sales_forecast_form_version WHERE month IN ('209901','209902')");
        jdbc.update("DELETE FROM sales_forecast_reopen_window WHERE month IN ('209901','209902')");
        jdbc.update("DELETE FROM sales_forecast_form_log WHERE month IN ('209901','209902','209903','209904')");
        jdbc.update("DELETE FROM sales_forecast_config WHERE month IN ('209901','209902','209903','209904')");
        jdbc.update("DELETE FROM sales_forecast_period WHERE name LIKE 'IT-%'");
        jdbc.update("DELETE FROM sales_channels_users WHERE channel LIKE 'IT-%'");
        jdbc.update("DELETE FROM roles WHERE code LIKE 'it-%'");
    }

    private String periodJson(String name, String start, String end) {
        return "{\"name\":\"" + name + "\",\"startMonth\":\"" + start + "\",\"endMonth\":\"" + end
                + "\",\"autoCloseAt\":\"2099-01-01T18:00\"}";
    }

    @Test
    void create_thenList_containsPeriodWithMonths() throws Exception {
        mockMvc.perform(post("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(periodJson("IT-檔期", "209901", "209903")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("IT-檔期"))
                .andExpect(jsonPath("$.isClosed").value(false));
        String body = mockMvc.perform(get("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        java.util.List<java.util.List<String>> months = com.jayway.jsonpath.JsonPath.read(body,
                "$[?(@.name=='IT-檔期')].months");
        assertEquals(java.util.List.of("209901", "209902", "209903"), months.get(0));

        Integer distinctPeriods = jdbc.queryForObject(
                "SELECT COUNT(DISTINCT period_id) FROM sales_forecast_config WHERE month IN ('209901','209902','209903') AND period_id IS NOT NULL",
                Integer.class);
        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM sales_forecast_config WHERE month IN ('209901','209902','209903') AND period_id IS NOT NULL",
                Integer.class);
        assertEquals(1, distinctPeriods);
        assertEquals(3, rows);
    }

    @Test
    void create_overlapWithExistingMonth_badRequest() throws Exception {
        mockMvc.perform(post("/api/sales-forecast/config")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"month\":\"209904\",\"autoCloseAt\":\"2099-01-01T18:00\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(periodJson("IT-重疊", "209903", "209904")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("2099/04")));
    }

    @Test
    void create_withoutPermission_forbidden() throws Exception {
        mockMvc.perform(post("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + salesToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(periodJson("IT-無權限", "209901", "209902")))
                .andExpect(status().isForbidden());
    }

    @Test
    void reopen_thenEnd_appliesToAllMonths() throws Exception {
        String created = mockMvc.perform(post("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(periodJson("IT-補登", "209901", "209902")))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        Integer periodId = com.jayway.jsonpath.JsonPath.read(created, "$.id");

        // 每個月先有一筆生管資料，結束後才會有第 1 版快照可作為補登基礎
        for (String month : new String[]{"209901", "209902"}) {
            jdbc.update("INSERT INTO sales_forecast (month, channel, version, category, spec, product_name, product_code, "
                    + "warehouse_location, quantity, remark, is_modified, created_at, updated_at) "
                    + "VALUES (?, '全聯', ?, '果凍', '1000g', '蒟蒻果凍', 'P1', 'C425', 10, '', false, NOW(), NOW())",
                    month, "2099/01/01 10:00:00(全聯)");
        }

        mockMvc.perform(put("/api/sales-forecast/period/" + periodId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"isClosed\":true}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/sales-forecast/period/" + periodId + "/reopen")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channels\":[\"全聯\"],\"expiresAt\":\"2099-06-01T18:00\",\"reason\":\"新品追加\"}"))
                .andExpect(status().isNoContent());
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM sales_forecast_reopen_window "
                + "WHERE month IN ('209901','209902') AND channel = '全聯' AND ended_at IS NULL", Integer.class));

        mockMvc.perform(get("/api/sales-forecast/period/" + periodId + "/detail")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.period.name").value("IT-補登"))
                .andExpect(jsonPath("$.channels[?(@.channel=='全聯')].activeWindow.reason").value("新品追加"));
        mockMvc.perform(get("/api/sales-forecast/period/" + periodId + "/logs")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.action=='REOPEN')].month").isNotEmpty());

        mockMvc.perform(post("/api/sales-forecast/period/" + periodId + "/reopen/end")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channel\":\"全聯\"}"))
                .andExpect(status().isNoContent());
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM sales_forecast_reopen_window "
                + "WHERE month IN ('209901','209902') AND channel = '全聯' AND ended_at IS NOT NULL", Integer.class));
    }

    @Test
    void reopen_memberFails_rollsBackAllMonths() throws Exception {
        String created = mockMvc.perform(post("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(periodJson("IT-回滾", "209903", "209904")))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        Integer periodId = com.jayway.jsonpath.JsonPath.read(created, "$.id");

        for (String month : new String[]{"209903", "209904"}) {
            jdbc.update("INSERT INTO sales_forecast (month, channel, version, category, spec, product_name, product_code, "
                    + "warehouse_location, quantity, remark, is_modified, created_at, updated_at) "
                    + "VALUES (?, '全聯', ?, '果凍', '1000g', '蒟蒻果凍', 'P1', 'C425', 10, '', false, NOW(), NOW())",
                    month, "2099/01/01 10:00:00(全聯)");
        }
        mockMvc.perform(put("/api/sales-forecast/period/" + periodId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"isClosed\":true}"))
                .andExpect(status().isOk());

        // 第 2 個月已有進行中的補登（模擬不符前提），第 1 個月則符合
        jdbc.update("INSERT INTO sales_forecast_reopen_window (month, channel, expires_at, reason, opened_by, opened_at) "
                + "VALUES ('209904', '全聯', '2099-06-01 18:00:00', '既有補登', 1, NOW())");

        mockMvc.perform(post("/api/sales-forecast/period/" + periodId + "/reopen")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channels\":[\"全聯\"],\"expiresAt\":\"2099-06-01T18:00\",\"reason\":\"新品追加\"}"))
                .andExpect(status().is4xxClientError());

        // 第 1 個月的寫入必須被回滾；第 2 個月只剩原本那筆
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM sales_forecast_reopen_window "
                + "WHERE month = '209903'", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM sales_forecast_reopen_window "
                + "WHERE month = '209904'", Integer.class));
    }

    @Test
    void options_returnsLabels() throws Exception {
        mockMvc.perform(post("/api/sales-forecast/period")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(periodJson("IT-選項", "209901", "209902")))
                .andExpect(status().isCreated());

        mockMvc.perform(get("/api/sales-forecast/period/options")
                        .header("Authorization", "Bearer " + salesToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.label=='[檔期] IT-選項（2099/01–2099/02）')].kind").value("PERIOD"));
    }

    /** 建立只含指定權限的測試角色並回傳該角色的 token（使用者沿用 admin） */
    private String tokenForRole(String roleCode, String... permissionCodes) {
        jdbc.update("INSERT INTO roles (code, name) VALUES (?, ?)", roleCode, roleCode);
        for (String p : permissionCodes) {
            jdbc.update("INSERT INTO role_permissions (role_id, permission_id) "
                    + "SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = ? AND p.code = ?", roleCode, p);
        }
        return tokenProvider.generateToken(adminId(), "admin", roleCode);
    }

    private Long adminId() {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = 'admin'", Long.class);
    }

    @Test
    void salesPeriodGrid_viewOwn_只能查自己負責的通路() throws Exception {
        String token = tokenForRole("it-view-own", "sales_forecast.view_own");
        jdbc.update("INSERT INTO sales_channels_users (user_id, channel) VALUES (?, 'IT-通路A')", adminId());
        jdbc.update("INSERT INTO sales_forecast_config (month) VALUES ('209901')");

        mockMvc.perform(get("/api/sales-forecast/period-grid")
                        .param("periodRef", "M:209901").param("channel", "IT-通路B")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/sales-forecast/period-grid")
                        .param("periodRef", "M:209901").param("channel", "IT-通路A")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    /** 只有 upload 權限：通過 @PreAuthorize，是否為通路負責人完全由 checkTemplateAccess 決定 */
    @Test
    void salesTemplate_僅upload_非負責人403_負責人200() throws Exception {
        String token = tokenForRole("it-uploader", "sales_forecast.upload");
        jdbc.update("INSERT INTO sales_channels_users (user_id, channel) VALUES (?, 'IT-通路A')", adminId());
        jdbc.update("INSERT INTO sales_forecast_config (month) VALUES ('209901')");

        mockMvc.perform(get("/api/sales-forecast/template")
                        .param("periodRef", "M:209901").param("channel", "IT-通路B")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/sales-forecast/template")
                        .param("periodRef", "M:209901").param("channel", "IT-通路A")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .contentTypeCompatibleWith("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
    }

    @Test
    void giftTemplate_僅upload_非負責人403_負責人200() throws Exception {
        String token = tokenForRole("it-uploader", "sales_forecast.upload");
        jdbc.update("INSERT INTO sales_channels_users (user_id, channel) VALUES (?, 'IT-通路A')", adminId());
        jdbc.update("INSERT INTO sales_forecast_config (month) VALUES ('209901')");

        mockMvc.perform(get("/api/gift-sales-forecast/template")
                        .param("periodRef", "M:209901").param("channel", "IT-通路B")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/gift-sales-forecast/template")
                        .param("periodRef", "M:209901").param("channel", "IT-通路A")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void giftPeriodGrid_無檢視權限_403() throws Exception {
        String token = tokenForRole("it-no-perm");

        mockMvc.perform(get("/api/gift-sales-forecast/period-grid")
                        .param("periodRef", "M:209901").param("channel", "IT-通路A")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
    }
}
