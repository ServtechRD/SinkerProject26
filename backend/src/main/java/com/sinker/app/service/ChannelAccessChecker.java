package com.sinker.app.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;

import java.util.Set;

/** 通路檢視權限檢查：view 可看全部通路，view_own 只能看自己負責的通路 */
final class ChannelAccessChecker {

    private ChannelAccessChecker() {
    }

    static void checkView(JdbcTemplate jdbcTemplate, Long userId, String channel, Set<String> authorities) {
        if (authorities.contains("sales_forecast.view")) return;
        if (authorities.contains("sales_forecast.view_own")) {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sales_channels_users WHERE user_id = ? AND channel = ?",
                    Integer.class, userId, channel);
            if (count == null || count == 0) {
                throw new AccessDeniedException("No permission for channel: " + channel);
            }
            return;
        }
        throw new AccessDeniedException("Missing required permission: sales_forecast.view or sales_forecast.view_own");
    }
}
