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
        jdbc.update("DELETE FROM sales_forecast_form_log WHERE month IN ('209901','209902','209903','209904')");
        jdbc.update("DELETE FROM sales_forecast_config WHERE month IN ('209901','209902','209903','209904')");
        jdbc.update("DELETE FROM sales_forecast_period WHERE name LIKE 'IT-%'");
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
}
