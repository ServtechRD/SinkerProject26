package com.sinker.app.service;

import com.sinker.app.config.TestChannels;

import com.sinker.app.dto.forecast.UploadResponse;
import com.sinker.app.dto.reference.ProductDTO;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.exception.ExcelParseException;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastRepository;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class SalesForecastUploadServiceTest {

    @Mock private SalesForecastRepository forecastRepository;
    @Mock private SalesForecastConfigRepository configRepository;
    @Mock private ForecastPeriodResolver periodResolver;
    @Mock private ForecastTemplateParser templateParser;
    @Mock private ErpProductService erpProductService;
    @Mock private JdbcTemplate jdbcTemplate;
    @Mock private ForecastEditGuard editGuard;

    private SalesForecastUploadService service;

    private static final Long USER_ID = 1L;
    private static final String ROLE_SALES = "sales";
    private static final String ROLE_ADMIN = "admin";
    private static final String MONTH = "202601";
    private static final String MONTH2 = "202602";
    private static final String REF = "M:202601";
    private static final String PERIOD_REF = "P:5";
    private static final String CHANNEL = "康達盛通";

    @BeforeEach
    void setUp() {
        service = new SalesForecastUploadService(forecastRepository, configRepository,
                periodResolver, templateParser, erpProductService, jdbcTemplate, editGuard, TestChannels.PROPS, new RemarkWriter(Clock.fixed(Instant.parse("2026-12-10T00:00:00Z"), ZoneId.of("Asia/Taipei"))));
        when(erpProductService.findProduct(anyString())).thenAnswer(inv -> {
            String code = inv.getArgument(0);
            ProductDTO dto = new ProductDTO();
            dto.setCode(code);
            dto.setName("商品");
            dto.setCategoryName("飲料類");
            dto.setSpec("600ml*24入");
            dto.setWarehouseLocation("A01");
            return Optional.of(dto);
        });
        when(periodResolver.resolve(REF)).thenReturn(new Resolved(REF, "2026-01（單月）", List.of(MONTH)));
        when(periodResolver.resolve(PERIOD_REF))
                .thenReturn(new Resolved(PERIOD_REF, "[檔期] X", List.of(MONTH, MONTH2)));
        when(configRepository.findByMonth(anyString())).thenAnswer(inv -> Optional.of(openConfig(inv.getArgument(0))));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), any(), any())).thenReturn(1);
        when(erpProductService.validateProduct(anyString())).thenReturn(true);
        when(forecastRepository.saveAll(anyList())).thenAnswer(i -> i.getArguments()[0]);
    }

    private MockMultipartFile dummyFile() {
        return new MockMultipartFile("file", "test.xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "dummy".getBytes());
    }

    private SalesForecastConfig openConfig(String month) {
        SalesForecastConfig cfg = new SalesForecastConfig();
        cfg.setMonth(month);
        cfg.setIsClosed(false);
        return cfg;
    }

    /** 產生單月 count 列，每列只有一個月份值 */
    private List<TemplateRow> makeRows(int count) {
        List<TemplateRow> rows = new ArrayList<>();
        for (int i = 1; i <= count; i++) {
            rows.add(new TemplateRow(i + 3, "P00" + i, "商品" + i,
                    List.of(new MonthValue(MONTH, new BigDecimal("100.50"), ""))));
        }
        return rows;
    }

    private void stubParse(String ref, List<TemplateRow> rows) {
        // ref 僅供閱讀；解析器以 anyList 比對月份
        when(templateParser.parse(any(), anyList())).thenReturn(rows);
    }

    @Test
    void testUpload_Success() {
        stubParse(REF, makeRows(5));

        UploadResponse response = service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES);

        assertEquals(5, response.getRowsProcessed());
        assertEquals(MONTH, response.getMonth());
        assertEquals(List.of(MONTH), response.getMonths());
        assertEquals(CHANNEL, response.getChannel());
        assertNotNull(response.getVersion());
        assertTrue(response.getVersion().endsWith("(" + CHANNEL + ")"));
        assertNotNull(response.getUploadTimestamp());

        verify(forecastRepository).deleteBusinessRowsByMonthAndChannel(MONTH, CHANNEL);
        verify(forecastRepository).saveAll(anyList());
    }

    @Test
    void testUpload_AdminBypassesChannelCheck() {
        stubParse(REF, makeRows(3));

        UploadResponse response = service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_ADMIN);

        assertEquals(3, response.getRowsProcessed());
        verify(jdbcTemplate, never()).queryForObject(anyString(), eq(Integer.class), any(), any());
    }

    @Test
    void testUpload_MonthClosed() {
        doThrow(new AccessDeniedException("表單已截止"))
                .when(editGuard).assertBusinessEditable(any(), anyString());

        assertThrows(AccessDeniedException.class,
                () -> service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES));
    }

    @Test
    void testUpload_MonthNotFound() {
        when(configRepository.findByMonth(MONTH)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class,
                () -> service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES));
    }

    @Test
    void testUpload_InvalidChannel() {
        assertThrows(IllegalArgumentException.class,
                () -> service.upload(dummyFile(), REF, "InvalidChannel", USER_ID, ROLE_SALES));
    }

    @Test
    void testUpload_UserDoesNotOwnChannel() {
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), eq(USER_ID), eq(CHANNEL)))
                .thenReturn(0);

        assertThrows(AccessDeniedException.class,
                () -> service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES));
        verify(forecastRepository, never()).deleteBusinessRowsByMonthAndChannel(any(), any());
    }

    @Test
    void testUpload_InvalidPeriodRef_propagates() {
        when(periodResolver.resolve("bad")).thenThrow(new IllegalArgumentException("預估期間格式錯誤"));

        assertThrows(IllegalArgumentException.class,
                () -> service.upload(dummyFile(), "bad", CHANNEL, USER_ID, ROLE_SALES));
    }

    @Test
    void testUpload_InvalidExtension_throws() {
        MockMultipartFile txt = new MockMultipartFile("file", "test.txt", "text/plain", "x".getBytes());

        assertThrows(IllegalArgumentException.class,
                () -> service.upload(txt, REF, CHANNEL, USER_ID, ROLE_SALES));
    }

    @Test
    void testUpload_ProductValidationFails() {
        stubParse(REF, List.of(new TemplateRow(4, "P999", "商品",
                List.of(new MonthValue(MONTH, new BigDecimal("100.00"), "")))));
        when(erpProductService.validateProduct("P999")).thenReturn(false);

        ExcelParseException ex = assertThrows(ExcelParseException.class,
                () -> service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES));
        assertTrue(ex.getMessage().contains("P999"), "Error should mention P999");
    }

    @Test
    void testUpload_GeneratesCorrectVersionFormat() {
        stubParse(REF, makeRows(1));

        UploadResponse response = service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES);

        String version = response.getVersion();
        assertTrue(version.matches("\\d{4}/\\d{2}/\\d{2} \\d{2}:\\d{2}:\\d{2}\\(.+\\)"),
                "Version should match format YYYY/MM/DD HH:MM:SS(channel): " + version);
        assertTrue(version.endsWith("(" + CHANNEL + ")"),
                "Version should end with channel: " + version);
    }

    @Test
    void testUpload_AllItemsHaveIsModifiedFalse() {
        stubParse(REF, makeRows(3));

        service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<SalesForecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastRepository).saveAll(captor.capture());

        List<SalesForecast> saved = captor.getValue();
        assertEquals(3, saved.size());
        for (SalesForecast sf : saved) {
            assertFalse(Boolean.TRUE.equals(sf.getIsModified()),
                    "All rows should have isModified=false");
        }
    }

    @Test
    void testUpload_DeletesOldDataBeforeInsert() {
        stubParse(REF, makeRows(2));

        service.upload(dummyFile(), REF, CHANNEL, USER_ID, ROLE_SALES);

        var inOrder = inOrder(forecastRepository);
        inOrder.verify(forecastRepository).deleteBusinessRowsByMonthAndChannel(MONTH, CHANNEL);
        inOrder.verify(forecastRepository).saveAll(anyList());
    }

    @Test
    void testBadRequestException_SingleMessage() {
        SalesForecastUploadService.BadRequestException ex =
                new SalesForecastUploadService.BadRequestException("Single error message");

        assertEquals("Single error message", ex.getMessage());
        assertNotNull(ex.getDetails());
        assertEquals(1, ex.getDetails().size());
        assertEquals("Single error message", ex.getDetails().get(0));
    }

    @Test
    void testBadRequestException_MultipleMessages() {
        List<String> details = List.of("Error 1", "Error 2", "Error 3");
        SalesForecastUploadService.BadRequestException ex =
                new SalesForecastUploadService.BadRequestException(details);

        assertEquals("Error 1; Error 2; Error 3", ex.getMessage());
        assertNotNull(ex.getDetails());
        assertEquals(3, ex.getDetails().size());
        assertEquals("Error 1", ex.getDetails().get(0));
        assertEquals("Error 2", ex.getDetails().get(1));
        assertEquals("Error 3", ex.getDetails().get(2));
    }

    @Test
    void testBadRequestException_EmptyList() {
        List<String> details = List.of();
        SalesForecastUploadService.BadRequestException ex =
                new SalesForecastUploadService.BadRequestException(details);

        assertEquals("", ex.getMessage());
        assertNotNull(ex.getDetails());
        assertEquals(0, ex.getDetails().size());
    }

    @Test
    void upload_remarkColumn_setsAuthorAndTimeOnlyWhenNonBlank() {
        stubParse(REF, List.of(
                new TemplateRow(4, "P1", "N", List.of(new MonthValue(MONTH, new BigDecimal("10"), "急單"))),
                new TemplateRow(5, "P2", "N", List.of(new MonthValue(MONTH, new BigDecimal("10"), "  ")))
        ));

        service.upload(dummyFile(), REF, CHANNEL, 9L, "sales");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<SalesForecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastRepository).saveAll(captor.capture());
        List<SalesForecast> saved = captor.getValue();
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
        stubParse(PERIOD_REF, List.of(new TemplateRow(4, "P1", "N", List.of(
                new MonthValue(MONTH, new BigDecimal("10"), "一月備註"),
                new MonthValue(MONTH2, new BigDecimal("20"), "")))));

        UploadResponse resp = service.upload(dummyFile(), PERIOD_REF, CHANNEL, 9L, ROLE_SALES);

        verify(forecastRepository).deleteBusinessRowsByMonthAndChannel(MONTH, CHANNEL);
        verify(forecastRepository).deleteBusinessRowsByMonthAndChannel(MONTH2, CHANNEL);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<SalesForecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(forecastRepository, times(2)).saveAll(captor.capture());
        SalesForecast m1 = captor.getAllValues().get(0).get(0);
        SalesForecast m2 = captor.getAllValues().get(1).get(0);
        assertEquals(MONTH, m1.getMonth());
        assertEquals(MONTH2, m2.getMonth());
        assertEquals(0, new BigDecimal("10").compareTo(m1.getQuantity()));
        assertEquals(0, new BigDecimal("20").compareTo(m2.getQuantity()));
        assertEquals(m1.getVersion(), m2.getVersion());
        assertEquals("一月備註", m1.getRemark());
        assertEquals(9L, m1.getRemarkBy());
        assertNull(m2.getRemark());
        assertEquals(List.of(MONTH, MONTH2), resp.getMonths());
        assertEquals(MONTH, resp.getMonth());
        assertEquals(2, resp.getRowsProcessed());
    }

    @Test
    void upload_oneMonthLocked_throwsAndWritesNothing() {
        stubParse(PERIOD_REF, makeRows(1));
        SalesForecastConfig locked = openConfig(MONTH2);
        when(configRepository.findByMonth(MONTH2)).thenReturn(Optional.of(locked));
        doThrow(new AccessDeniedException("表單已截止"))
                .when(editGuard).assertBusinessEditable(eq(locked), anyString());

        assertThrows(AccessDeniedException.class,
                () -> service.upload(dummyFile(), PERIOD_REF, CHANNEL, USER_ID, ROLE_SALES));

        verify(forecastRepository, never()).deleteBusinessRowsByMonthAndChannel(any(), any());
        verify(forecastRepository, never()).saveAll(anyList());
    }

    @Test
    void upload_unknownProduct_throwsBeforeWriting() {
        stubParse(PERIOD_REF, List.of(new TemplateRow(4, "BAD", "N", List.of(
                new MonthValue(MONTH, BigDecimal.ONE, ""), new MonthValue(MONTH2, BigDecimal.ONE, "")))));
        when(erpProductService.validateProduct("BAD")).thenReturn(false);

        ExcelParseException ex = assertThrows(ExcelParseException.class,
                () -> service.upload(dummyFile(), PERIOD_REF, CHANNEL, USER_ID, ROLE_SALES));

        assertTrue(ex.getMessage().contains("BAD"));
        verify(forecastRepository, never()).deleteBusinessRowsByMonthAndChannel(any(), any());
        verify(forecastRepository, never()).saveAll(anyList());
    }
}
