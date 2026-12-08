package com.sinker.app.service;

import com.sinker.app.dto.forecast.CreatePeriodRequest;
import com.sinker.app.dto.forecast.PeriodResponse;
import com.sinker.app.dto.forecast.UpdatePeriodRequest;
import com.sinker.app.entity.FormLogAction;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.entity.SalesForecastPeriod;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastPeriodRepository;
import com.sinker.app.repository.SalesForecastReopenWindowRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ForecastPeriodServiceTest {

    // 2026-10-01 08:00 台灣時間
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-10-01T00:00:00Z"), ZoneId.of("Asia/Taipei"));
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 10, 1, 8, 0);

    @Mock private SalesForecastPeriodRepository periodRepository;
    @Mock private SalesForecastConfigRepository configRepository;
    @Mock private SalesForecastConfigService configService;
    @Mock private SalesForecastReopenWindowRepository windowRepository;

    private ForecastPeriodService service;

    @BeforeEach
    void setUp() {
        service = new ForecastPeriodService(periodRepository, configRepository, configService, windowRepository, CLOCK);
    }

    private CreatePeriodRequest createReq(String start, String end) {
        CreatePeriodRequest r = new CreatePeriodRequest();
        r.setName("2027 CNY");
        r.setStartMonth(start);
        r.setEndMonth(end);
        r.setAutoCloseAt("2026-10-20T18:00");
        return r;
    }

    private SalesForecastPeriod period(boolean closed) {
        SalesForecastPeriod p = new SalesForecastPeriod();
        p.setId(5);
        p.setName("2027 CNY");
        p.setStartMonth("202611");
        p.setEndMonth("202702");
        p.setAutoCloseAt(NOW.plusDays(19));
        p.setIsClosed(closed);
        return p;
    }

    private List<SalesForecastConfig> members() {
        return List.of("202611", "202612", "202701", "202702").stream().map(m -> {
            SalesForecastConfig c = new SalesForecastConfig();
            c.setMonth(m);
            c.setPeriodId(5);
            c.setIsClosed(false);
            return c;
        }).toList();
    }

    @Test
    void create_success_createsPeriodAndMemberConfigs() {
        when(periodRepository.existsByName("2027 CNY")).thenReturn(false);
        when(configRepository.findByMonthIn(anyCollection())).thenReturn(List.of());
        when(periodRepository.save(any(SalesForecastPeriod.class))).thenAnswer(inv -> {
            SalesForecastPeriod p = inv.getArgument(0);
            p.setId(5);
            return p;
        });

        PeriodResponse r = service.create(createReq("202611", "202702"));

        assertEquals(List.of("202611", "202612", "202701", "202702"), r.getMonths());
        verify(periodRepository, times(1)).save(any(SalesForecastPeriod.class));
        ArgumentCaptor<SalesForecastConfig> cap = ArgumentCaptor.forClass(SalesForecastConfig.class);
        verify(configRepository, times(4)).save(cap.capture());
        assertEquals(List.of("202611", "202612", "202701", "202702"),
                cap.getAllValues().stream().map(SalesForecastConfig::getMonth).toList());
        for (SalesForecastConfig c : cap.getAllValues()) {
            assertEquals(5, c.getPeriodId());
            assertEquals(LocalDateTime.of(2026, 10, 20, 18, 0), c.getAutoCloseAt());
            assertFalse(c.getIsClosed());
        }
    }

    @Test
    void create_overlap_throwsWithMonths() {
        when(periodRepository.existsByName("2027 CNY")).thenReturn(false);
        SalesForecastConfig a = new SalesForecastConfig();
        a.setMonth("202701");
        SalesForecastConfig b = new SalesForecastConfig();
        b.setMonth("202612");
        when(configRepository.findByMonthIn(anyCollection())).thenReturn(List.of(a, b));

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> service.create(createReq("202611", "202702")));

        assertEquals("2026/12、2027/01 已存在表單，無法建立檔期", ex.getMessage());
        verify(periodRepository, never()).save(any());
        verify(configRepository, never()).save(any());
    }

    @Test
    void create_duplicateName_throws() {
        when(periodRepository.existsByName("2027 CNY")).thenReturn(true);
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> service.create(createReq("202611", "202702")));
        assertEquals("檔期名稱已存在", ex.getMessage());
    }

    @Test
    void create_moreThanFourMonths_throws() {
        assertThrows(IllegalArgumentException.class, () -> service.create(createReq("202611", "202703")));
        verify(periodRepository, never()).save(any());
    }

    @Test
    void create_startAfterEnd_throws() {
        assertThrows(IllegalArgumentException.class, () -> service.create(createReq("202702", "202611")));
        verify(periodRepository, never()).save(any());
    }

    @Test
    void update_autoCloseAt_syncsAllMembers() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(false)));
        List<SalesForecastConfig> ms = members();
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(ms);
        when(periodRepository.save(any(SalesForecastPeriod.class))).thenAnswer(inv -> inv.getArgument(0));
        UpdatePeriodRequest req = new UpdatePeriodRequest();
        req.setAutoCloseAt("2026-10-25T12:00");

        PeriodResponse r = service.update(5, req, 7L);

        LocalDateTime expected = LocalDateTime.of(2026, 10, 25, 12, 0);
        assertEquals(expected, r.getAutoCloseAt());
        ms.forEach(c -> assertEquals(expected, c.getAutoCloseAt()));
        verify(configRepository, times(4)).save(any(SalesForecastConfig.class));
    }

    @Test
    void update_close_closesPeriodAndEachMemberViaCloseMonth() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(false)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(members());
        when(periodRepository.save(any(SalesForecastPeriod.class))).thenAnswer(inv -> inv.getArgument(0));
        UpdatePeriodRequest req = new UpdatePeriodRequest();
        req.setIsClosed(true);

        PeriodResponse r = service.update(5, req, 7L);

        assertTrue(r.getIsClosed());
        assertEquals(NOW, r.getClosedAt());
        verify(configService, times(4)).closeMonth(any(), eq(FormLogAction.MANUAL_CLOSE), eq(7L), anyString());
    }

    @Test
    void update_reopenClosedPeriod_throws() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(members());
        UpdatePeriodRequest req = new UpdatePeriodRequest();
        req.setIsClosed(false);

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, () -> service.update(5, req, 7L));

        assertEquals("已結束新增的檔期無法重新開放", ex.getMessage());
    }

    @Test
    void autoCloseDuePeriods_marksDuePeriodsClosed() {
        SalesForecastPeriod p = period(false);
        when(periodRepository.findByIsClosedFalseAndAutoCloseAtLessThanEqual(NOW)).thenReturn(List.of(p));

        int n = service.autoCloseDuePeriods();

        assertEquals(1, n);
        assertTrue(p.getIsClosed());
        assertEquals(NOW, p.getClosedAt());
        verify(periodRepository).save(p);
        verify(configService, never()).closeMonth(any(), any(), any(), any());
    }
}
