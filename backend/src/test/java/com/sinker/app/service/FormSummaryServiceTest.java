package com.sinker.app.service;

import com.sinker.app.config.ChannelProperties;

import com.sinker.app.config.TestChannels;

import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.dto.forecast.FormVersionListItemDTO;
import com.sinker.app.dto.forecast.FormSummaryResponse;
import com.sinker.app.dto.forecast.SaveFormSummaryVersionRequest;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.entity.SalesForecastFormVersion;
import com.sinker.app.entity.SalesForecastPlannerRemark;
import com.sinker.app.entity.SalesForecastVersionReason;
import com.sinker.app.repository.SalesForecastPlannerRemarkRepository;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastFormVersionRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.repository.SalesForecastVersionReasonRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FormSummaryServiceTest {
    private static final String MONTH = "202601";
    private static final String CH = "全聯";

    @Mock
    private SalesForecastRepository forecastRepository;
    @Mock
    private SalesForecastVersionReasonRepository versionReasonRepository;
    @Mock
    private SalesForecastConfigRepository configRepository;
    @Mock
    private SalesForecastFormVersionRepository formVersionRepository;
    @Mock
    private GiftSalesForecastRepository giftForecastRepository;
    @Mock
    private FormLogService formLogService;

    @Mock
    private BusinessRemarkService businessRemarkService;
    @Mock
    private SalesForecastPlannerRemarkRepository plannerRemarkRepository;

    @Spy
    private ChannelProperties channelProperties = TestChannels.PROPS;

    @Spy
    @InjectMocks
    private FormSummaryService service;

    @Test
    void mergeReopenedChannels_replacesOnlyReopenedChannelsInNewVersion() {
        SalesForecastConfig cfg = new SalesForecastConfig();
        cfg.setMonth(MONTH);
        cfg.setIsClosed(true);
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(cfg));
        when(formVersionRepository.countByMonth(MONTH)).thenReturn(2L);
        SalesForecastFormVersion v2 = new SalesForecastFormVersion();
        v2.setVersionNo(2);
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(v2));

        SalesForecast plannerRow = new SalesForecast();
        plannerRow.setProductCode("P1");
        plannerRow.setProductName("品1");
        plannerRow.setQuantity(new BigDecimal("5"));
        plannerRow.setRemark("");
        // 其他通路會以不同參數呼叫同一方法（回傳空清單），strict stubs 下需 lenient
        lenient().when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, "愛買", "form_v2"))
                .thenReturn(List.of(plannerRow));

        String bizVersion = "2026/12/11 10:00:00(康達盛通)";
        lenient().when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(MONTH, "康達盛通")).thenReturn(List.of(bizVersion));
        SalesForecast bizRow = new SalesForecast();
        bizRow.setProductCode("P1");
        bizRow.setProductName("品1");
        bizRow.setQuantity(new BigDecimal("99"));
        bizRow.setRemark("補登加量");
        lenient().when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, "康達盛通", bizVersion))
                .thenReturn(List.of(bizRow));

        int versionNo = service.mergeReopenedChannels(MONTH, Set.of("康達盛通"), "補登：康達盛通／原因");

        assertEquals(3, versionNo);
        ArgumentCaptor<SalesForecastFormVersion> verCaptor = ArgumentCaptor.forClass(SalesForecastFormVersion.class);
        verify(formVersionRepository).save(verCaptor.capture());
        assertEquals(3, verCaptor.getValue().getVersionNo());
        assertEquals("補登：康達盛通／原因", verCaptor.getValue().getChangeReason());

        ArgumentCaptor<SalesForecast> rowCaptor = ArgumentCaptor.forClass(SalesForecast.class);
        verify(forecastRepository, times(TestChannels.NAMES.size())).save(rowCaptor.capture());
        Map<String, SalesForecast> byChannel = rowCaptor.getAllValues().stream()
                .collect(java.util.stream.Collectors.toMap(SalesForecast::getChannel, r -> r));
        assertEquals(0, new BigDecimal("99").compareTo(byChannel.get("康達盛通").getQuantity()));
        assertNull(byChannel.get("康達盛通").getRemark());
        assertEquals(0, new BigDecimal("5").compareTo(byChannel.get("愛買").getQuantity()));
        assertEquals(0, BigDecimal.ZERO.compareTo(byChannel.get("7-11").getQuantity()));
        assertEquals("form_v3", byChannel.get("康達盛通").getVersion());
        verify(forecastRepository, never()).deleteByMonthAndChannel(anyString(), anyString());
    }

    @Test
    void listFormVersions_openMonth_returnsEmptyList() {
        SalesForecastConfig config = new SalesForecastConfig();
        config.setIsClosed(false);
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));

        List<FormVersionListItemDTO> result = service.listFormVersions(MONTH);

        assertNotNull(result);
        assertTrue(result.isEmpty());
        verify(formVersionRepository, never()).findByMonthOrderByVersionNoDesc(anyString());
    }

    @Test
    void listFormVersions_closedMonth_formatsCreatedAtDisplay() {
        SalesForecastConfig config = new SalesForecastConfig();
        config.setIsClosed(true);
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));

        SalesForecastFormVersion v = new SalesForecastFormVersion();
        v.setVersionNo(2);
        v.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0, 0)); // UTC -> Taipei +8
        v.setChangeReason("reason");
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(v));

        List<FormVersionListItemDTO> result = service.listFormVersions(MONTH);

        assertEquals(1, result.size());
        assertEquals("2026-01-01 08:00:00", result.get(0).getCreatedAtDisplay());
        assertEquals("reason", result.get(0).getChangeReason());
    }

    @Test
    void getFormSummaryByVersion_monthNotClosed_throws() {
        SalesForecastConfig config = new SalesForecastConfig();
        config.setIsClosed(false);
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));

        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> service.getFormSummaryByVersion(MONTH, 1)
        );
        assertTrue(ex.getMessage().contains("not closed"));
    }

    @Test
    void saveFormSummaryVersion_monthNotClosed_throws() {
        SalesForecastConfig config = new SalesForecastConfig();
        config.setIsClosed(false);
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));

        SaveFormSummaryVersionRequest req = new SaveFormSummaryVersionRequest();
        IllegalArgumentException ex = assertThrows(
                IllegalArgumentException.class,
                () -> service.saveFormSummaryVersion(MONTH, req, 1L)
        );
        assertTrue(ex.getMessage().contains("not closed"));
        verify(formVersionRepository, never()).save(any());
    }

    @Test
    void getFormSummaryByVersion_aggregatedVersion_buildsCellsWithPreviousAndRemark() {
        SalesForecastConfig config = closedConfig();
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, "調整原因")));

        SalesForecast curr = sales(MONTH, CH, "form_v2", 2, "P001", new BigDecimal("10"));
        SalesForecast prev = sales(MONTH, CH, "form_v1", 1, "P001", new BigDecimal("7"));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 2))
                .thenReturn(List.of(curr));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 1))
                .thenReturn(List.of(prev));

        FormSummaryResponse resp = service.getFormSummaryByVersion(MONTH, 2);

        assertEquals(2, resp.getVersionNo());
        assertEquals("調整原因", resp.getVersionRemark());
        assertEquals(1, resp.getRows().size());
        assertEquals(new BigDecimal("7"), resp.getRows().get(0).getChannelCells().get(TestChannels.NAMES.indexOf(CH)).getPreviousQty());
        assertEquals(new BigDecimal("10"), resp.getRows().get(0).getChannelCells().get(TestChannels.NAMES.indexOf(CH)).getCurrentQty());
    }

    @Test
    void getFormSummaryByVersion_nonAggregatedVersion1_includesGiftAndSetsPreviousEqualCurrent() {
        SalesForecastConfig config = closedConfig();
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(1, null)));

        SalesForecast curr = sales(MONTH, CH, "2026/01/01 10:00:00(全聯)", 1, "P001", new BigDecimal("10"));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 1))
                .thenReturn(List.of(curr));
        when(giftForecastRepository.findLatestByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        GiftSalesForecast gift = gift(CH, "P001", new BigDecimal("3"));
        when(giftForecastRepository.findLatestByMonthAndChannel(MONTH, CH)).thenReturn(List.of(gift));

        FormSummaryResponse resp = service.getFormSummaryByVersion(MONTH, 1);

        var cell = resp.getRows().get(0).getChannelCells().get(TestChannels.NAMES.indexOf(CH));
        assertEquals(new BigDecimal("13"), cell.getCurrentQty());
        assertEquals(new BigDecimal("13"), cell.getPreviousQty());
        assertEquals(new BigDecimal("10"), cell.getCurrentSalesQty());
    }

    @Test
    void getFormSummaryLegacy_combinesSalesAndGiftAndVersionReason() {
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(giftForecastRepository.findLatestByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(MONTH, CH)).thenReturn(List.of("v2", "v1"));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, CH, "v2"))
                .thenReturn(List.of(sales(MONTH, CH, "v2", null, "P001", new BigDecimal("9"))));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, CH, "v1"))
                .thenReturn(List.of(sales(MONTH, CH, "v1", null, "P001", new BigDecimal("5"))));
        SalesForecastVersionReason reason = new SalesForecastVersionReason();
        reason.setChangeReason("v2 reason");
        when(versionReasonRepository.findByMonthAndChannelAndVersion(MONTH, CH, "v2")).thenReturn(Optional.of(reason));
        when(giftForecastRepository.findLatestByMonthAndChannel(MONTH, CH))
                .thenReturn(List.of(gift(CH, "P001", new BigDecimal("1"))));

        FormSummaryResponse resp = service.getFormSummaryLegacy(MONTH);

        assertEquals(1, resp.getRows().size());
        var cell = resp.getRows().get(0).getChannelCells().get(TestChannels.NAMES.indexOf(CH));
        assertEquals(new BigDecimal("10"), cell.getCurrentQty());
        assertEquals(new BigDecimal("5"), cell.getPreviousQty());
        assertEquals("v2 reason", cell.getRemark());
    }

    @Test
    void saveFormSummaryVersion_persistsNewVersionAndRows() {
        SalesForecastConfig config = closedConfig();
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, "old")));

        SaveFormSummaryVersionRequest req = new SaveFormSummaryVersionRequest();
        req.setChangeReason("new reason");
        SaveFormSummaryVersionRequest.FormSummaryRowEditDTO row = new SaveFormSummaryVersionRequest.FormSummaryRowEditDTO();
        row.setWarehouseLocation("A01");
        row.setCategory("C");
        row.setSpec("S");
        row.setProductName("N");
        row.setProductCode("P001");
        row.setPlannerRemark("row remark");
        row.setChannelQuantities(new ArrayList<>(List.of(new BigDecimal("22"))));
        req.setRows(List.of(row));

        int versionNo = service.saveFormSummaryVersion(MONTH, req, 1L);

        assertEquals(3, versionNo);
        verify(formVersionRepository).save(argThat(v -> v.getVersionNo() == 3 && "new reason".equals(v.getChangeReason())));
        verify(forecastRepository, times(TestChannels.NAMES.size())).save(any(SalesForecast.class));
        verify(formLogService).record(eq(MONTH), isNull(),
                eq(com.sinker.app.entity.FormLogAction.CORRECTION), eq(1L), contains("form_v" + versionNo));
    }

    @Test
    void saveFormSummaryVersion_blankReason_savesNullReasonAndLogsWithoutReason() {
        // v4：生管修改原因選填
        SalesForecastConfig config = closedConfig();
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(config));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, "old")));

        SaveFormSummaryVersionRequest req = new SaveFormSummaryVersionRequest();
        req.setChangeReason("   ");
        req.setRows(List.of());

        int versionNo = service.saveFormSummaryVersion(MONTH, req, 1L);

        verify(formVersionRepository).save(argThat(v -> v.getVersionNo() == 3 && v.getChangeReason() == null));
        verify(formLogService).record(eq(MONTH), isNull(),
                eq(com.sinker.app.entity.FormLogAction.CORRECTION), eq(1L),
                argThat(detail -> detail.equals("產生版本 form_v" + versionNo)));
    }

    @Test
    void createFormVersion1Snapshot_notClosed_throws() {
        SalesForecastConfig config = new SalesForecastConfig();
        config.setIsClosed(false);
        assertThrows(IllegalArgumentException.class, () -> service.createFormVersion1Snapshot(MONTH, config));
    }

    @Test
    void createFormVersion1Snapshot_existingVersion_skipsInsert() {
        SalesForecastConfig config = closedConfig();
        when(formVersionRepository.countByMonth(MONTH)).thenReturn(1L);

        service.createFormVersion1Snapshot(MONTH, config);

        verify(formVersionRepository, never()).save(any(SalesForecastFormVersion.class));
        verify(forecastRepository, never()).save(any(SalesForecast.class));
    }

    @Test
    void createFormVersion1Snapshot_mergesSalesAndGiftAndCreatesFormRows() {
        SalesForecastConfig config = closedConfig();
        config.setClosedAt(LocalDateTime.of(2026, 1, 20, 10, 0));
        when(formVersionRepository.countByMonth(MONTH)).thenReturn(0L);
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(giftForecastRepository.findLatestByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(MONTH, CH)).thenReturn(List.of("v2"));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, CH, "v2"))
                .thenReturn(List.of(sales(MONTH, CH, "v2", null, "P001", new BigDecimal("10"))));
        when(giftForecastRepository.findLatestByMonthAndChannel(MONTH, CH))
                .thenReturn(List.of(gift(CH, "P001", new BigDecimal("2"))));

        service.createFormVersion1Snapshot(MONTH, config);

        verify(formVersionRepository).save(argThat(v -> v.getVersionNo() == 1 && MONTH.equals(v.getMonth())));
        verify(forecastRepository, times(TestChannels.NAMES.size())).save(any(SalesForecast.class));
    }

    // F128：生管版本列不承載業務備註（業務備註改由 BusinessRemarkService 即時提供）
    @Test
    void createFormVersion1Snapshot_doesNotCopyBusinessRemark() {
        SalesForecastConfig config = closedConfig();
        when(formVersionRepository.countByMonth(MONTH)).thenReturn(0L);
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(giftForecastRepository.findLatestByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(MONTH, CH)).thenReturn(List.of("vPX"));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, CH, "vPX"))
                .thenReturn(List.of(sales(MONTH, CH, "vPX", null, "P001", BigDecimal.ONE, "PX 備註")));
        GiftSalesForecast g = gift("7-11", "P001", BigDecimal.ONE);
        g.setRemark("禮品備註");
        when(giftForecastRepository.findLatestByMonthAndChannel(MONTH, "7-11")).thenReturn(List.of(g));

        service.createFormVersion1Snapshot(MONTH, config);

        verify(forecastRepository, atLeastOnce())
                .save(argThat(sf -> sf.getVersion().startsWith("form_v") && sf.getRemark() == null));
        ArgumentCaptor<SalesForecast> captor = ArgumentCaptor.forClass(SalesForecast.class);
        verify(forecastRepository, atLeastOnce()).save(captor.capture());
        assertTrue(captor.getAllValues().stream().noneMatch(s -> s.getRemark() != null));
    }

    @Test
    void getFormSummaryByVersion_remarksFromBusinessService() {
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(closedConfig()));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, null)));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 2))
                .thenReturn(List.of(sales(MONTH, CH, "form_v2", 2, "P001", BigDecimal.ONE, "生管版本列舊備註")));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 1))
                .thenReturn(List.of());
        when(businessRemarkService.collect(MONTH)).thenReturn(Map.of("P001",
                List.of(new ChannelRemarkDTO(CH, MONTH, "業務原文", "王小明", null))));

        FormSummaryResponse resp = service.getFormSummaryByVersion(MONTH, 2);

        List<ChannelRemarkDTO> remarks = resp.getRows().get(0).getRemarks();
        assertEquals(1, remarks.size());
        assertEquals("業務原文", remarks.get(0).getText());
        assertEquals("王小明", remarks.get(0).getAuthor());
    }

    @Test
    void getFormSummaryByVersion_returnsPlannerRemarkOfThatVersion() {
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(closedConfig()));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, null)));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 2))
                .thenReturn(List.of(
                        sales(MONTH, CH, "form_v2", 2, "P001", BigDecimal.ONE),
                        sales(MONTH, CH, "form_v2", 2, "P002", BigDecimal.ONE)));
        when(forecastRepository.findByMonthAndFormVersionNoOrderByChannelCategorySpecProductCode(MONTH, 1))
                .thenReturn(List.of());
        when(plannerRemarkRepository.findByMonthAndVersionNo(MONTH, 2))
                .thenReturn(List.of(plannerRemark(2, "P001", "加量 50 箱")));

        FormSummaryResponse resp = service.getFormSummaryByVersion(MONTH, 2);

        assertEquals(2, resp.getRows().size());
        assertEquals("P001", resp.getRows().get(0).getProductCode());
        assertEquals("加量 50 箱", resp.getRows().get(0).getPlannerRemark());
        assertNull(resp.getRows().get(1).getPlannerRemark());
    }

    @Test
    void getFormSummaryLegacy_remarksFromBusinessService() {
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        when(giftForecastRepository.findLatestByMonthAndChannel(anyString(), anyString())).thenReturn(List.of());
        GiftSalesForecast g = gift("全家", "P009", BigDecimal.ONE);
        when(giftForecastRepository.findLatestByMonthAndChannel(MONTH, "全家")).thenReturn(List.of(g));
        when(businessRemarkService.collect(MONTH)).thenReturn(Map.of("P009",
                List.of(new ChannelRemarkDTO("全家", MONTH, "禮盒改版", "王小明", null))));

        FormSummaryResponse resp = service.getFormSummaryLegacy(MONTH);

        List<ChannelRemarkDTO> remarks = resp.getRows().get(0).getRemarks();
        assertEquals(1, remarks.size());
        assertEquals("禮盒改版", remarks.get(0).getText());
    }

    @Test
    void saveFormSummaryVersion_savesNonBlankPlannerRemarksForNewVersion() {
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(closedConfig()));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, null)));

        SaveFormSummaryVersionRequest.FormSummaryRowEditDTO r1 = new SaveFormSummaryVersionRequest.FormSummaryRowEditDTO();
        r1.setProductCode("P001");
        r1.setPlannerRemark(" 加量 ");
        SaveFormSummaryVersionRequest.FormSummaryRowEditDTO r2 = new SaveFormSummaryVersionRequest.FormSummaryRowEditDTO();
        r2.setProductCode("P002");
        r2.setPlannerRemark("   ");
        SaveFormSummaryVersionRequest req = new SaveFormSummaryVersionRequest();
        req.setRows(List.of(r1, r2));

        service.saveFormSummaryVersion(MONTH, req, 1L);

        ArgumentCaptor<SalesForecastPlannerRemark> pc = ArgumentCaptor.forClass(SalesForecastPlannerRemark.class);
        verify(plannerRemarkRepository, times(1)).save(pc.capture());
        assertEquals(MONTH, pc.getValue().getMonth());
        assertEquals(3, pc.getValue().getVersionNo());
        assertEquals("P001", pc.getValue().getProductCode());
        assertEquals("加量", pc.getValue().getRemark());
        assertNotNull(pc.getValue().getCreatedAt());

        ArgumentCaptor<SalesForecast> captor = ArgumentCaptor.forClass(SalesForecast.class);
        verify(forecastRepository, times(2 * TestChannels.NAMES.size())).save(captor.capture());
        assertTrue(captor.getAllValues().stream().allMatch(s -> s.getRemark() == null));
    }

    @Test
    void saveFormSummaryVersion_skipsPlannerRemarkForBlankProductCode() {
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(closedConfig()));
        doNothing().when(service).ensureFormVersion1Exists(eq(MONTH), any(SalesForecastConfig.class));
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, null)));

        SaveFormSummaryVersionRequest.FormSummaryRowEditDTO r1 = new SaveFormSummaryVersionRequest.FormSummaryRowEditDTO();
        r1.setProductCode(null);
        r1.setPlannerRemark("甲");
        SaveFormSummaryVersionRequest.FormSummaryRowEditDTO r2 = new SaveFormSummaryVersionRequest.FormSummaryRowEditDTO();
        r2.setProductCode("  ");
        r2.setPlannerRemark("乙");
        SaveFormSummaryVersionRequest.FormSummaryRowEditDTO r3 = new SaveFormSummaryVersionRequest.FormSummaryRowEditDTO();
        r3.setProductCode("P001");
        r3.setPlannerRemark("加量");
        SaveFormSummaryVersionRequest req = new SaveFormSummaryVersionRequest();
        req.setRows(List.of(r1, r2, r3));

        service.saveFormSummaryVersion(MONTH, req, 1L);

        ArgumentCaptor<SalesForecastPlannerRemark> pc = ArgumentCaptor.forClass(SalesForecastPlannerRemark.class);
        verify(plannerRemarkRepository, times(1)).save(pc.capture());
        assertEquals("P001", pc.getValue().getProductCode());
        assertEquals("加量", pc.getValue().getRemark());
    }

    @Test
    void mergeReopenedChannels_copiesPreviousPlannerRemarks() {
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.of(closedConfig()));
        when(formVersionRepository.countByMonth(MONTH)).thenReturn(2L);
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(formVer(2, null)));
        when(plannerRemarkRepository.findByMonthAndVersionNo(MONTH, 2))
                .thenReturn(List.of(plannerRemark(2, "P001", "加量")));

        int versionNo = service.mergeReopenedChannels(MONTH, Set.of("康達盛通"), "補登");

        assertEquals(3, versionNo);
        ArgumentCaptor<SalesForecastPlannerRemark> pc = ArgumentCaptor.forClass(SalesForecastPlannerRemark.class);
        verify(plannerRemarkRepository, times(1)).save(pc.capture());
        assertEquals(MONTH, pc.getValue().getMonth());
        assertEquals(3, pc.getValue().getVersionNo());
        assertEquals("P001", pc.getValue().getProductCode());
        assertEquals("加量", pc.getValue().getRemark());
    }

    private static SalesForecastPlannerRemark plannerRemark(int versionNo, String code, String text) {
        SalesForecastPlannerRemark p = new SalesForecastPlannerRemark();
        p.setMonth(MONTH);
        p.setVersionNo(versionNo);
        p.setProductCode(code);
        p.setRemark(text);
        p.setCreatedAt(LocalDateTime.now());
        return p;
    }

    private SalesForecast sales(String month, String channel, String version, Integer formVersionNo, String code, BigDecimal qty, String remark) {
        SalesForecast s = sales(month, channel, version, formVersionNo, code, qty);
        s.setRemark(remark);
        return s;
    }

    private SalesForecastConfig closedConfig() {
        SalesForecastConfig cfg = new SalesForecastConfig();
        cfg.setMonth(MONTH);
        cfg.setIsClosed(true);
        return cfg;
    }

    private SalesForecastFormVersion formVer(int no, String reason) {
        SalesForecastFormVersion v = new SalesForecastFormVersion();
        v.setVersionNo(no);
        v.setChangeReason(reason);
        v.setCreatedAt(LocalDateTime.now());
        return v;
    }

    private SalesForecast sales(String month, String channel, String version, Integer formVersionNo, String code, BigDecimal qty) {
        SalesForecast s = new SalesForecast();
        s.setMonth(month);
        s.setChannel(channel);
        s.setVersion(version);
        s.setFormVersionNo(formVersionNo);
        s.setWarehouseLocation("A01");
        s.setCategory("C");
        s.setSpec("S");
        s.setProductName("N");
        s.setProductCode(code);
        s.setQuantity(qty);
        s.setRemark("r");
        return s;
    }

    private GiftSalesForecast gift(String channel, String code, BigDecimal qty) {
        GiftSalesForecast g = new GiftSalesForecast();
        g.setMonth(MONTH);
        g.setChannel(channel);
        g.setWarehouseLocation("A01");
        g.setCategory("C");
        g.setSpec("S");
        g.setProductName("N");
        g.setProductCode(code);
        g.setQuantity(qty);
        return g;
    }

    @Test
    void countCorrections_comparesLatestWithFirstVersion() {
        SalesForecastFormVersion v3 = new SalesForecastFormVersion();
        v3.setVersionNo(3);
        SalesForecastFormVersion v1 = new SalesForecastFormVersion();
        v1.setVersionNo(1);
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(v3, v1));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, "康達盛通", "form_v3"))
                .thenReturn(List.of(qtyRow("P1", "10"), qtyRow("P2", "7")));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, "康達盛通", "form_v1"))
                .thenReturn(List.of(qtyRow("P1", "10"), qtyRow("P2", "5"), qtyRow("P3", "1")));

        assertEquals(2, service.countCorrections(MONTH, "康達盛通"));
    }

    @Test
    void latestPlannerQuantities_byProductCode_nullWhenNoVersion() {
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of());
        assertNull(service.latestPlannerQuantities(MONTH, "康達盛通"));

        SalesForecastFormVersion v2 = new SalesForecastFormVersion();
        v2.setVersionNo(2);
        when(formVersionRepository.findByMonthOrderByVersionNoDesc(MONTH)).thenReturn(List.of(v2));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(MONTH, "康達盛通", "form_v2"))
                .thenReturn(List.of(qtyRow("P1", "150")));

        Map<String, BigDecimal> q = service.latestPlannerQuantities(MONTH, "康達盛通");
        assertEquals(0, new BigDecimal("150").compareTo(q.get("P1")));
    }

    private static SalesForecast qtyRow(String code, String qty) {
        SalesForecast r = new SalesForecast();
        r.setProductCode(code);
        r.setQuantity(new BigDecimal(qty));
        return r;
    }
}
