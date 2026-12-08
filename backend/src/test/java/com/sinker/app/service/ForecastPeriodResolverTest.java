package com.sinker.app.service;

import com.sinker.app.dto.forecast.PeriodOptionDTO;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.entity.SalesForecastPeriod;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastPeriodRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ForecastPeriodResolverTest {

    @Mock private SalesForecastConfigRepository configRepository;
    @Mock private SalesForecastPeriodRepository periodRepository;
    @InjectMocks private ForecastPeriodResolver resolver;

    private SalesForecastConfig config(String month, Integer periodId) {
        SalesForecastConfig c = new SalesForecastConfig();
        c.setMonth(month);
        c.setPeriodId(periodId);
        return c;
    }

    private SalesForecastPeriod period(int id, String name, String start, String end) {
        SalesForecastPeriod p = new SalesForecastPeriod();
        p.setId(id);
        p.setName(name);
        p.setStartMonth(start);
        p.setEndMonth(end);
        return p;
    }

    @Test
    void resolve_month() {
        when(configRepository.findByMonth("202703")).thenReturn(Optional.of(config("202703", null)));
        var r = resolver.resolve("M:202703");
        assertEquals(List.of("202703"), r.months());
        assertEquals("2027-03（單月）", r.label());
    }

    @Test
    void resolve_period() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(5, "2027 CNY", "202611", "202702")));
        var r = resolver.resolve("P:5");
        assertEquals(List.of("202611", "202612", "202701", "202702"), r.months());
        assertEquals("[檔期] 2027 CNY（2026/11–2027/02）", r.label());
    }

    @Test
    void resolve_memberMonth_rejected() {
        when(configRepository.findByMonth("202612")).thenReturn(Optional.of(config("202612", 5)));
        var ex = assertThrows(IllegalArgumentException.class, () -> resolver.resolve("M:202612"));
        assertEquals("此月份屬於檔期，請選擇檔期", ex.getMessage());
    }

    @Test
    void resolve_periodIdTooLong() {
        var ex = assertThrows(IllegalArgumentException.class, () -> resolver.resolve("P:99999999999"));
        assertEquals("預估期間格式錯誤", ex.getMessage());
    }

    @Test
    void resolve_badFormat() {
        var ex = assertThrows(IllegalArgumentException.class, () -> resolver.resolve("202703"));
        assertEquals("預估期間格式錯誤", ex.getMessage());
    }

    @Test
    void options_listsSingleMonthsAndPeriods_newestFirst_excludingMembers() {
        when(configRepository.findAllByOrderByMonthDesc()).thenReturn(List.of(
                config("202703", null), config("202612", 5), config("202610", null)));
        when(periodRepository.findAllByOrderByStartMonthDesc()).thenReturn(List.of(period(5, "2027 CNY", "202611", "202702")));
        var labels = resolver.options().stream().map(PeriodOptionDTO::label).toList();
        assertEquals(List.of("2027-03（單月）", "[檔期] 2027 CNY（2026/11–2027/02）", "2026-10（單月）"), labels);
    }
}
