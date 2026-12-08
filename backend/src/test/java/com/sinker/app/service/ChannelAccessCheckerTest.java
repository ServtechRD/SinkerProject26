package com.sinker.app.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ChannelAccessCheckerTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);

    @Test
    void view放行全部通路() {
        assertDoesNotThrow(() -> ChannelAccessChecker.checkView(jdbc, 1L, "通路A", Set.of("sales_forecast.view")));
        verifyNoInteractions(jdbc);
    }

    @Test
    void view_own自己的通路放行() {
        when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(1L), eq("通路A"))).thenReturn(1);
        assertDoesNotThrow(() -> ChannelAccessChecker.checkView(jdbc, 1L, "通路A", Set.of("sales_forecast.view_own")));
    }

    @Test
    void view_own他人通路拒絕() {
        when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(1L), eq("通路B"))).thenReturn(0);
        assertThrows(AccessDeniedException.class,
                () -> ChannelAccessChecker.checkView(jdbc, 1L, "通路B", Set.of("sales_forecast.view_own")));
    }

    @Test
    void 皆無權限拒絕() {
        assertThrows(AccessDeniedException.class,
                () -> ChannelAccessChecker.checkView(jdbc, 1L, "通路A", Set.of()));
    }
}
