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
