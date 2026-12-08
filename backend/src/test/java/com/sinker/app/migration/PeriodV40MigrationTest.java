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
