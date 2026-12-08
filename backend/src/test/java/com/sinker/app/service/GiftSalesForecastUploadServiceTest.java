package com.sinker.app.service;

import com.sinker.app.config.TestChannels;

import com.sinker.app.dto.forecast.UploadResponse;
import com.sinker.app.dto.reference.ProductDTO;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.exception.ExcelParseException;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.service.ForecastPeriodResolver.Resolved;
import com.sinker.app.service.ForecastTemplateParser.MonthValue;
import com.sinker.app.service.ForecastTemplateParser.TemplateRow;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class GiftSalesForecastUploadServiceTest {

    private static final String M1 = "202601";
    private static final String M2 = "202602";
    private static final String REF = "M:202601";
    private static final String PERIOD_REF = "P:5";
    private static final String CH = "康達盛通";

    @Mock
    private GiftSalesForecastRepository forecastRepository;
    @Mock
    private SalesForecastConfigRepository configRepository;
    @Mock
    private ForecastPeriodResolver periodResolver;
    @Mock
    private ForecastTemplateParser templateParser;
    @Mock
    private ErpProductService erpProductService;
    @Mock
    private JdbcTemplate jdbcTemplate;
    @Mock
    private ForecastEditGuard editGuard;

    private GiftSalesForecastUploadService service;

    @BeforeEach
    void setUp() {
        service = new GiftSalesForecastUploadService(
                forecastRepository, configRepository, periodResolver, templateParser, erpProductService, jdbcTemplate, editGuard, TestChannels.PROPS, new RemarkWriter(Clock.fixed(Instant.parse("2026-12-10T00:00:00Z"), ZoneId.of("Asia/Taipei")))
        );
        when(periodResolver.resolve(REF)).thenReturn(new Resolved(REF, "2026-01（單月）", List.of(M1)));
        when(periodResolver.resolve(PERIOD_REF)).thenReturn(new Resolved(PERIOD_REF, "[檔期] X", List.of(M1, M2)));
        when(configRepository.findByMonth(anyString())).thenAnswer(inv -> Optional.of(openConfig()));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), any(), any())).thenReturn(1);
        when(erpProductService.validateProduct(anyString())).thenReturn(true);
        when(forecastRepository.saveAll(anyList())).thenAnswer(i -> i.getArguments()[0]);
        ProductDTO p = new ProductDTO();
        p.setCode("P1");
        p.setName("db-name");
        p.setCategoryName("db-category");
        p.setSpec("db-spec");
        p.setWarehouseLocation("db-wh");
        when(erpProductService.findProduct(anyString())).thenReturn(Optional.of(p));
    }

    private SalesForecastConfig openConfig() {
        SalesForecastConfig cfg = new SalesForecastConfig();
        cfg.setIsClosed(false);
        return cfg;
    }

    private void stubParse(List<TemplateRow> rows) {
        when(templateParser.parse(any(), anyList())).thenReturn(rows);
    }

    private TemplateRow oneMonthRow(String code, String remark) {
        return new TemplateRow(4, code, "N", List.of(new MonthValue(M1, new BigDecimal("10"), remark)));
    }

    @Test
    void upload_success_returnsMonths() {
        stubParse(List.of(oneMonthRow("P1", "")));

        UploadResponse resp = service.upload(xlsxFile(), REF, CH, 1L, "sales");

        assertEquals(1, resp.getRowsProcessed());
        assertEquals(M1, resp.getMonth());
        assertEquals(List.of(M1), resp.getMonths());
        verify(forecastRepository).deleteByMonthAndChannel(M1, CH);
    }

    @Test
    void upload_csvFile_goesThroughTemplateParser() {
        stubParse(List.of(oneMonthRow("P1", "")));

        UploadResponse resp = service.upload(csvFile(), REF, CH, 1L, "sales");

        assertEquals(1, resp.getRowsProcessed());
        verify(templateParser).parse(any(), eq(List.of(M1)));
    }

    @Test
    void upload_invalidExtension_throws() {
        assertThrows(IllegalArgumentException.class,
                () -> service.upload(txtFile(), REF, CH, 1L, "sales"));
    }

    @Test
    void upload_userNotOwner_throws() {
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), eq(1L), eq(CH))).thenReturn(0);

        assertThrows(AccessDeniedException.class,
                () -> service.upload(xlsxFile(), REF, CH, 1L, "sales"));
        verify(forecastRepository, never()).deleteByMonthAndChannel(any(), any());
    }

    @Test
    void upload_invalidProductCode_throwsExcelParseException() {
        stubParse(List.of(oneMonthRow("BAD", "")));
        when(erpProductService.validateProduct("BAD")).thenReturn(false);

        ExcelParseException ex = assertThrows(ExcelParseException.class,
                () -> service.upload(xlsxFile(), REF, CH, 1L, "sales"));
        assertTrue(ex.getMessage().contains("BAD"));
    }

    @Test
    void upload_productMasterOverridesUploadedFields() {
        stubParse(List.of(new TemplateRow(4, "P1", "uploaded-name",
                List.of(new MonthValue(M1, new BigDecimal("10"), "")))));

        service.upload(xlsxFile(), REF, CH, 1L, "sales");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<GiftSalesForecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastRepository).saveAll(captor.capture());
        GiftSalesForecast saved = captor.getValue().get(0);
        assertEquals("db-category", saved.getCategory());
        assertEquals("db-spec", saved.getSpec());
        assertEquals("db-name", saved.getProductName());
        assertEquals("db-wh", saved.getWarehouseLocation());
    }

    @Test
    void upload_remarkColumn_setsAuthorAndTimeOnlyWhenNonBlank() {
        stubParse(List.of(oneMonthRow("P1", "急單"), oneMonthRow("P2", "  ")));

        service.upload(csvFile(), REF, CH, 9L, "sales");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<GiftSalesForecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastRepository).saveAll(captor.capture());
        List<GiftSalesForecast> saved = captor.getValue();
        assertEquals(2, saved.size());
        assertEquals("急單", saved.get(0).getRemark());
        assertEquals(9L, saved.get(0).getRemarkBy());
        assertNotNull(saved.get(0).getRemarkAt());
        assertNull(saved.get(1).getRemark());
        assertNull(saved.get(1).getRemarkBy());
        assertNull(saved.get(1).getRemarkAt());
    }

    // ---- F132 Task 5：期間內逐月寫入 ----

    @Test
    void upload_period_writesEachMonthWithNewVersion() {
        stubParse(List.of(new TemplateRow(4, "P1", "N", List.of(
                new MonthValue(M1, new BigDecimal("10"), "一月備註"),
                new MonthValue(M2, new BigDecimal("20"), "")))));

        UploadResponse resp = service.upload(xlsxFile(), PERIOD_REF, CH, 9L, "sales");

        verify(forecastRepository).deleteByMonthAndChannel(M1, CH);
        verify(forecastRepository).deleteByMonthAndChannel(M2, CH);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<GiftSalesForecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastRepository, times(2)).saveAll(captor.capture());
        GiftSalesForecast m1 = captor.getAllValues().get(0).get(0);
        GiftSalesForecast m2 = captor.getAllValues().get(1).get(0);
        assertEquals(M1, m1.getMonth());
        assertEquals(M2, m2.getMonth());
        assertEquals(0, new BigDecimal("10").compareTo(m1.getQuantity()));
        assertEquals(0, new BigDecimal("20").compareTo(m2.getQuantity()));
        assertEquals(m1.getVersion(), m2.getVersion());
        assertEquals("一月備註", m1.getRemark());
        assertEquals(9L, m1.getRemarkBy());
        assertNull(m2.getRemark());
        assertEquals(List.of(M1, M2), resp.getMonths());
        assertEquals(M1, resp.getMonth());
        assertEquals(2, resp.getRowsProcessed());
    }

    @Test
    void upload_oneMonthLocked_throwsAndWritesNothing() {
        stubParse(List.of(oneMonthRow("P1", "")));
        SalesForecastConfig locked = openConfig();
        when(configRepository.findByMonth(M2)).thenReturn(Optional.of(locked));
        doThrow(new AccessDeniedException("表單已截止"))
                .when(editGuard).assertBusinessEditable(eq(locked), anyString());

        assertThrows(AccessDeniedException.class,
                () -> service.upload(xlsxFile(), PERIOD_REF, CH, 1L, "sales"));

        verify(forecastRepository, never()).deleteByMonthAndChannel(any(), any());
        verify(forecastRepository, never()).saveAll(anyList());
    }

    @Test
    void upload_unknownProduct_throwsBeforeWriting() {
        stubParse(List.of(new TemplateRow(4, "BAD", "N", List.of(
                new MonthValue(M1, BigDecimal.ONE, ""), new MonthValue(M2, BigDecimal.ONE, "")))));
        when(erpProductService.validateProduct("BAD")).thenReturn(false);

        ExcelParseException ex = assertThrows(ExcelParseException.class,
                () -> service.upload(xlsxFile(), PERIOD_REF, CH, 1L, "sales"));

        assertTrue(ex.getMessage().contains("BAD"));
        verify(forecastRepository, never()).deleteByMonthAndChannel(any(), any());
        verify(forecastRepository, never()).saveAll(anyList());
    }

    private MockMultipartFile xlsxFile() {
        return new MockMultipartFile(
                "file",
                "test.xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "dummy".getBytes()
        );
    }

    private MockMultipartFile csvFile() {
        return new MockMultipartFile("file", "test.csv", "text/csv", "a,b".getBytes());
    }

    private MockMultipartFile txtFile() {
        return new MockMultipartFile("file", "test.txt", "text/plain", "x".getBytes());
    }
}
