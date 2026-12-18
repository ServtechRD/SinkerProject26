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
    void onCreate_lineBreaks_becomeSemicolons() {
        SalesForecast sf = new SalesForecast();
        writer.onCreate(sf, "測試\ntest test\r\n第三行\n", 7L);
        assertEquals("測試;test test;第三行", sf.getRemark());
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
