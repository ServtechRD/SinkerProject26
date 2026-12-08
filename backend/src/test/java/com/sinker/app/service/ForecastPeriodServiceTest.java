package com.sinker.app.service;

import com.sinker.app.dto.forecast.ConfigResponse;
import com.sinker.app.dto.forecast.CreatePeriodRequest;
import com.sinker.app.dto.forecast.FormDetailResponse;
import com.sinker.app.dto.forecast.FormLogDTO;
import com.sinker.app.dto.forecast.ReopenRequest;
import com.sinker.app.entity.SalesForecastReopenWindow;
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
    @Mock private ReopenService reopenService;
    @Mock private ForecastFormDetailService formDetailService;
    @Mock private ForecastEditGuard editGuard;
    @Mock private FormLogService formLogService;

    private ForecastPeriodService service;

    @BeforeEach
    void setUp() {
        service = new ForecastPeriodService(periodRepository, configRepository, configService, windowRepository,
                reopenService, formDetailService, editGuard, formLogService, CLOCK);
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
    void create_nameIsTrimmed() {
        when(periodRepository.existsByName("2027 CNY")).thenReturn(false);
        when(configRepository.findByMonthIn(anyCollection())).thenReturn(List.of());
        when(periodRepository.save(any(SalesForecastPeriod.class))).thenAnswer(inv -> {
            SalesForecastPeriod p = inv.getArgument(0);
            p.setId(5);
            return p;
        });
        CreatePeriodRequest req = createReq("202611", "202702");
        req.setName("  2027 CNY  ");

        service.create(req);

        verify(periodRepository).existsByName("2027 CNY");
        ArgumentCaptor<SalesForecastPeriod> cap = ArgumentCaptor.forClass(SalesForecastPeriod.class);
        verify(periodRepository).save(cap.capture());
        assertEquals("2027 CNY", cap.getValue().getName());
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

    /** 成員月 id 依序 11..14 */
    private List<SalesForecastConfig> membersWithIds() {
        List<SalesForecastConfig> ms = members();
        for (int i = 0; i < ms.size(); i++) {
            ms.get(i).setId(11 + i);
        }
        return ms;
    }

    private ReopenRequest reopenReq() {
        ReopenRequest r = new ReopenRequest();
        r.setChannels(List.of("全聯"));
        r.setExpiresAt("2026-10-05T18:00");
        r.setReason("新品追加");
        return r;
    }

    @Test
    void reopen_callsReopenServiceForEachMember() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(membersWithIds());
        ReopenRequest req = reopenReq();

        service.reopen(5, req, 7L);

        ArgumentCaptor<SalesForecastConfig> cfgs = ArgumentCaptor.forClass(SalesForecastConfig.class);
        verify(reopenService, times(4)).openWindow(cfgs.capture(), same(req), eq(7L));
        assertEquals(List.of(11, 12, 13, 14), cfgs.getAllValues().stream().map(SalesForecastConfig::getId).toList());
    }

    @Test
    void reopen_memberFails_propagates() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(membersWithIds());
        ReopenRequest req = reopenReq();
        // 第 1 次成功、第 2 次（第 2 個成員月）拋例外
        doNothing().doThrow(new IllegalArgumentException("已在補登中"))
                .when(reopenService).openWindow(any(), any(), any());

        assertThrows(IllegalArgumentException.class, () -> service.reopen(5, req, 7L));
    }

    private SalesForecastReopenWindow window(int id) {
        SalesForecastReopenWindow w = new SalesForecastReopenWindow();
        w.setId(id);
        return w;
    }

    @Test
    void endReopen_endsActiveWindowOfEachMember() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(membersWithIds());
        String[] months = {"202611", "202612", "202701", "202702"};
        for (int i = 0; i < 4; i++) {
            when(editGuard.activeWindow(months[i], "全聯")).thenReturn(Optional.of(window(100 + i)));
        }

        service.endReopen(5, "全聯", 7L);

        for (int i = 0; i < 4; i++) {
            final int finalI = i;
            verify(reopenService).endWindow(argThat(c -> c.getId() == 11 + finalI), eq(100 + i), eq(7L));
        }
    }

    @Test
    void endReopen_noActiveWindow_throws() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(membersWithIds());
        when(editGuard.activeWindow(anyString(), eq("全聯"))).thenReturn(Optional.empty());

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
                () -> service.endReopen(5, "全聯", 7L));

        assertEquals("此通路沒有進行中的補登", ex.getMessage());
        verify(reopenService, never()).endWindow(any(), any(), any());
    }

    private FormDetailResponse detailOf(String month, LocalDateTime salesAt, int corrections) {
        SalesForecastConfig c = new SalesForecastConfig();
        c.setMonth(month);
        return new FormDetailResponse(ConfigResponse.fromEntity(c), "AUTO",
                List.of(new FormDetailResponse.ChannelStatus("全聯", salesAt, null, null, corrections)), null);
    }

    @Test
    void detail_mergesChannelStatusAcrossMembers() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(membersWithIds().subList(0, 2));
        when(formDetailService.getFormDetail(11))
                .thenReturn(detailOf("202611", LocalDateTime.of(2026, 12, 8, 9, 0), 1));
        when(formDetailService.getFormDetail(12))
                .thenReturn(detailOf("202612", LocalDateTime.of(2026, 12, 9, 9, 0), 2));

        FormDetailResponse d = service.detail(5);

        assertNotNull(d.period());
        assertEquals("202611", d.config().getMonth());
        assertEquals("AUTO", d.closeType());
        FormDetailResponse.ChannelStatus ch = d.channels().get(0);
        assertEquals(LocalDateTime.of(2026, 12, 9, 9, 0), ch.salesLastUploadAt());
        assertEquals(3, ch.correctionCount());
    }

    @Test
    void logs_mergesMemberLogsNewestFirst_withMonth() {
        when(periodRepository.findById(5)).thenReturn(Optional.of(period(true)));
        when(configRepository.findByPeriodIdOrderByMonthAsc(5)).thenReturn(membersWithIds().subList(0, 2));
        FormLogDTO a = new FormLogDTO(1, LocalDateTime.of(2026, 12, 8, 9, 0), "系統", "AUTO_CLOSE", null, "x", "202611");
        FormLogDTO b = new FormLogDTO(2, LocalDateTime.of(2026, 12, 9, 9, 0), "系統", "AUTO_CLOSE", null, "y", "202612");
        when(formLogService.list("202611")).thenReturn(List.of(a));
        when(formLogService.list("202612")).thenReturn(List.of(b));

        List<FormLogDTO> r = service.logs(5);

        assertEquals(List.of("202612", "202611"), r.stream().map(FormLogDTO::month).toList());
    }
}
