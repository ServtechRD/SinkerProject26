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
