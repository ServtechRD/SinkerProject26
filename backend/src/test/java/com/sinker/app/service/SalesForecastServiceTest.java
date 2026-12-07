package com.sinker.app.service;

import com.sinker.app.dto.forecast.CreateForecastRequest;
import com.sinker.app.dto.forecast.CopyVersionResponse;
import com.sinker.app.dto.forecast.ForecastResponse;
import com.sinker.app.dto.forecast.UpdateForecastRequest;
import com.sinker.app.dto.forecast.VersionDiffItemDTO;
import com.sinker.app.dto.forecast.VersionInfo;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.entity.SalesForecastVersionReason;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.repository.SalesForecastVersionReasonRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SalesForecastServiceTest {

    @Mock
    private SalesForecastRepository forecastRepository;

    @Mock
    private SalesForecastConfigRepository configRepository;

    @Mock
    private SalesForecastVersionReasonRepository versionReasonRepository;

    @Mock
    private ErpProductService erpProductService;

    @Mock
    private JdbcTemplate jdbcTemplate;
    @Mock
    private ForecastEditGuard editGuard;

    @Spy
    private RemarkWriter remarkWriter = new RemarkWriter(Clock.fixed(Instant.parse("2026-12-10T00:00:00Z"), ZoneId.of("Asia/Taipei")));

    @InjectMocks
    private SalesForecastService service;

    private SalesForecastConfig openConfig;
    private SalesForecastConfig closedConfig;

    @BeforeEach
    void setUp() {
        openConfig = new SalesForecastConfig();
        openConfig.setMonth("202601");
        openConfig.setIsClosed(false);

        closedConfig = new SalesForecastConfig();
        closedConfig.setMonth("202512");
        closedConfig.setIsClosed(true);
    }

    @Test
    void createForecast_success() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202601");
        request.setChannel("大全聯");
        request.setCategory("飲料類");
        request.setSpec("600ml*24入");
        request.setProductCode("P001");
        request.setProductName("可口可樂");
        request.setWarehouseLocation("A01");
        request.setQuantity(new BigDecimal("100.50"));

        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString()))
                .thenReturn(1);
        when(erpProductService.validateProduct("P001")).thenReturn(true);
        when(forecastRepository.findDistinctVersionsByMonthAndChannel("202601", "大全聯"))
                .thenReturn(List.of("2026/01/15 14:30:00(大全聯)"));

        SalesForecast savedForecast = new SalesForecast();
        savedForecast.setId(1);
        savedForecast.setMonth("202601");
        savedForecast.setChannel("大全聯");
        savedForecast.setCategory("飲料類");
        savedForecast.setSpec("600ml*24入");
        savedForecast.setProductCode("P001");
        savedForecast.setProductName("可口可樂");
        savedForecast.setWarehouseLocation("A01");
        savedForecast.setQuantity(new BigDecimal("100.50"));
        savedForecast.setVersion("2026/01/15 14:30:00(大全聯)");
        savedForecast.setIsModified(true);
        savedForecast.setCreatedAt(LocalDateTime.now());
        savedForecast.setUpdatedAt(LocalDateTime.now());

        when(forecastRepository.save(any(SalesForecast.class))).thenReturn(savedForecast);

        ForecastResponse response = service.createForecast(request, 1L, "user", Set.of());

        assertNotNull(response);
        assertEquals(1, response.getId());
        assertEquals("202601", response.getMonth());
        assertEquals("大全聯", response.getChannel());
        assertEquals("P001", response.getProductCode());
        assertEquals(new BigDecimal("100.50"), response.getQuantity());
        assertTrue(response.getIsModified());

        verify(forecastRepository).save(any(SalesForecast.class));
    }

    @Test
    void createForecast_invalidProductCode() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202601");
        request.setChannel("大全聯");
        request.setProductCode("INVALID");
        request.setQuantity(new BigDecimal("100.50"));

        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString()))
                .thenReturn(1);
        when(erpProductService.validateProduct("INVALID")).thenReturn(false);

        assertThrows(IllegalArgumentException.class, () ->
                service.createForecast(request, 1L, "user", Set.of()));

        verify(forecastRepository, never()).save(any());
    }

    @Test
    void createForecast_duplicate() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202601");
        request.setChannel("大全聯");
        request.setProductCode("P001");
        request.setQuantity(new BigDecimal("100.50"));

        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString()))
                .thenReturn(1);
        when(erpProductService.validateProduct("P001")).thenReturn(true);
        when(forecastRepository.existsBusinessRow("202601", "大全聯", "P001")).thenReturn(true);

        assertThrows(SalesForecastService.DuplicateEntryException.class, () ->
                service.createForecast(request, 1L, "user", Set.of()));

        verify(forecastRepository, never()).save(any());
    }

    @Test
    void createForecast_monthClosed() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202512");
        request.setChannel("大全聯");
        request.setProductCode("P001");
        request.setQuantity(new BigDecimal("100.50"));

        when(configRepository.findByMonth("202512")).thenReturn(Optional.of(closedConfig));
        doThrow(new org.springframework.security.access.AccessDeniedException("表單已截止"))
                .when(editGuard).assertBusinessEditable(any(), anyString());

        assertThrows(AccessDeniedException.class, () ->
                service.createForecast(request, 1L, "user", Set.of()));

        verify(forecastRepository, never()).save(any());
    }

    @Test
    void createForecast_noChannelOwnership() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202601");
        request.setChannel("大全聯");
        request.setProductCode("P001");
        request.setQuantity(new BigDecimal("100.50"));

        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString()))
                .thenReturn(0);

        assertThrows(AccessDeniedException.class, () ->
                service.createForecast(request, 1L, "user", Set.of()));

        verify(forecastRepository, never()).save(any());
    }

    @Test
    void updateForecast_success() {
        UpdateForecastRequest request = new UpdateForecastRequest();
        request.setQuantity(new BigDecimal("150.75"));

        SalesForecast existingForecast = new SalesForecast();
        existingForecast.setId(1);
        existingForecast.setMonth("202601");
        existingForecast.setChannel("大全聯");
        existingForecast.setProductCode("P001");
        existingForecast.setQuantity(new BigDecimal("100.50"));
        existingForecast.setVersion("2026/01/15 14:30:00(大全聯)");
        existingForecast.setIsModified(false);

        when(forecastRepository.findById(1)).thenReturn(Optional.of(existingForecast));
        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString()))
                .thenReturn(1);
        when(forecastRepository.save(any(SalesForecast.class))).thenReturn(existingForecast);

        ForecastResponse response = service.updateForecast(1, request, 1L, "user", Set.of());

        assertNotNull(response);
        verify(forecastRepository).save(argThat(forecast ->
                forecast.getQuantity().equals(new BigDecimal("150.75")) &&
                Boolean.TRUE.equals(forecast.getIsModified())
        ));
    }

    @Test
    void updateForecast_notFound() {
        UpdateForecastRequest request = new UpdateForecastRequest();
        request.setQuantity(new BigDecimal("150.75"));

        when(forecastRepository.findById(999)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () ->
                service.updateForecast(999, request, 1L, "user", Set.of()));

        verify(forecastRepository, never()).save(any());
    }

    @Test
    void deleteForecast_success() {
        SalesForecast existingForecast = new SalesForecast();
        existingForecast.setId(1);
        existingForecast.setMonth("202601");
        existingForecast.setChannel("大全聯");
        existingForecast.setProductCode("P001");

        when(forecastRepository.findById(1)).thenReturn(Optional.of(existingForecast));
        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString()))
                .thenReturn(1);

        service.deleteForecast(1, 1L, "user");

        verify(forecastRepository).delete(existingForecast);
    }

    @Test
    void deleteForecast_notFound() {
        when(forecastRepository.findById(999)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () ->
                service.deleteForecast(999, 1L, "user"));

        verify(forecastRepository, never()).delete(any());
    }

    @Test
    void adminBypassesChannelOwnership() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202601");
        request.setChannel("大全聯");
        request.setProductCode("P001");
        request.setQuantity(new BigDecimal("100.50"));

        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(erpProductService.validateProduct("P001")).thenReturn(true);
        when(forecastRepository.findDistinctVersionsByMonthAndChannel("202601", "大全聯"))
                .thenReturn(List.of("2026/01/15 14:30:00(大全聯)"));

        SalesForecast savedForecast = new SalesForecast();
        savedForecast.setId(1);
        savedForecast.setMonth("202601");
        savedForecast.setChannel("大全聯");
        savedForecast.setProductCode("P001");
        savedForecast.setQuantity(new BigDecimal("100.50"));
        savedForecast.setVersion("2026/01/15 14:30:00(大全聯)");
        savedForecast.setIsModified(true);
        savedForecast.setCreatedAt(LocalDateTime.now());
        savedForecast.setUpdatedAt(LocalDateTime.now());

        when(forecastRepository.save(any(SalesForecast.class))).thenReturn(savedForecast);

        ForecastResponse response = service.createForecast(request, 1L, "admin", Set.of());

        assertNotNull(response);
        verify(jdbcTemplate, never()).queryForObject(anyString(), eq(Integer.class), anyLong(), anyString());
    }

    // T017: Query methods tests
    @Test
    void queryForecasts_withSpecificVersion_success() {
        String month = "202601";
        String channel = "大全聯";
        String version = "2026/01/15 14:30:00(大全聯)";
        Set<String> authorities = Set.of("sales_forecast.view");

        SalesForecast forecast1 = createMockForecast(1, month, channel, "飲料類", "P001", version);
        SalesForecast forecast2 = createMockForecast(2, month, channel, "零食類", "P002", version);

        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(
                month, channel, version)).thenReturn(Arrays.asList(forecast1, forecast2));

        List<ForecastResponse> results = service.queryForecasts(month, channel, version, 1L, authorities);

        assertNotNull(results);
        assertEquals(2, results.size());
        assertEquals("P001", results.get(0).getProductCode());
        assertEquals("P002", results.get(1).getProductCode());
        verify(forecastRepository).findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(
                month, channel, version);
    }

    @Test
    void queryForecasts_withoutVersion_returnsLatest() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view");

        SalesForecast forecast1 = createMockForecast(1, month, channel, "飲料類", "P001", "2026/01/15 14:30:00(大全聯)");

        when(forecastRepository.findLatestByMonthAndChannel(month, channel))
                .thenReturn(Collections.singletonList(forecast1));

        List<ForecastResponse> results = service.queryForecasts(month, channel, null, 1L, authorities);

        assertNotNull(results);
        assertEquals(1, results.size());
        verify(forecastRepository).findLatestByMonthAndChannel(month, channel);
    }

    @Test
    void queryForecasts_withViewPermission_success() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view");

        when(forecastRepository.findLatestByMonthAndChannel(month, channel))
                .thenReturn(Collections.emptyList());

        List<ForecastResponse> results = service.queryForecasts(month, channel, null, 1L, authorities);

        assertNotNull(results);
        verify(forecastRepository).findLatestByMonthAndChannel(month, channel);
        verify(jdbcTemplate, never()).queryForObject(anyString(), eq(Integer.class), anyLong(), anyString());
    }

    @Test
    void queryForecasts_withViewOwnPermission_ownedChannel_success() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view_own");

        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel)))
                .thenReturn(1);
        when(forecastRepository.findLatestByMonthAndChannel(month, channel))
                .thenReturn(Collections.emptyList());

        List<ForecastResponse> results = service.queryForecasts(month, channel, null, 1L, authorities);

        assertNotNull(results);
        verify(jdbcTemplate).queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel));
    }

    @Test
    void queryForecasts_withViewOwnPermission_nonOwnedChannel_throwsAccessDenied() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view_own");

        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel)))
                .thenReturn(0);

        assertThrows(AccessDeniedException.class, () ->
                service.queryForecasts(month, channel, null, 1L, authorities));

        verify(forecastRepository, never()).findLatestByMonthAndChannel(anyString(), anyString());
    }

    @Test
    void queryForecasts_noPermission_throwsAccessDenied() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("some_other_permission");

        assertThrows(AccessDeniedException.class, () ->
                service.queryForecasts(month, channel, null, 1L, authorities));

        verify(forecastRepository, never()).findLatestByMonthAndChannel(anyString(), anyString());
    }

    @Test
    void queryForecasts_invalidMonthFormat_throwsIllegalArgument() {
        String invalidMonth = "2026-01";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view");

        assertThrows(IllegalArgumentException.class, () ->
                service.queryForecasts(invalidMonth, channel, null, 1L, authorities));
    }

    @Test
    void queryVersions_success() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view");

        String version1 = "2026/01/20 09:00:00(大全聯)";
        String version2 = "2026/01/15 14:30:00(大全聯)";
        String version3 = "2026/01/10 10:00:00(大全聯)";

        when(forecastRepository.findDistinctVersionsByMonthAndChannel(month, channel))
                .thenReturn(Arrays.asList(version1, version2, version3));
        when(forecastRepository.countByMonthAndChannelAndVersion(month, channel, version1)).thenReturn(5);
        when(forecastRepository.countByMonthAndChannelAndVersion(month, channel, version2)).thenReturn(3);
        when(forecastRepository.countByMonthAndChannelAndVersion(month, channel, version3)).thenReturn(2);
        when(forecastRepository.findMaxUpdatedAtByMonthAndChannelAndVersion(eq(month), eq(channel), anyString()))
                .thenReturn(LocalDateTime.now());

        List<VersionInfo> results = service.queryVersions(month, channel, 1L, authorities);

        assertNotNull(results);
        assertEquals(3, results.size());
        assertEquals(version1, results.get(0).getVersion());
        assertEquals(5, results.get(0).getItemCount());
        assertEquals(version2, results.get(1).getVersion());
        assertEquals(3, results.get(1).getItemCount());
    }

    @Test
    void queryVersions_withViewOwnPermission_ownedChannel_success() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view_own");

        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel)))
                .thenReturn(1);
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(month, channel))
                .thenReturn(Collections.emptyList());

        List<VersionInfo> results = service.queryVersions(month, channel, 1L, authorities);

        assertNotNull(results);
        assertEquals(0, results.size());
        verify(jdbcTemplate).queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel));
    }

    @Test
    void queryVersions_withViewOwnPermission_nonOwnedChannel_throwsAccessDenied() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("sales_forecast.view_own");

        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel)))
                .thenReturn(0);

        assertThrows(AccessDeniedException.class, () ->
                service.queryVersions(month, channel, 1L, authorities));

        verify(forecastRepository, never()).findDistinctVersionsByMonthAndChannel(anyString(), anyString());
    }

    @Test
    void queryVersions_noPermission_throwsAccessDenied() {
        String month = "202601";
        String channel = "大全聯";
        Set<String> authorities = Set.of("some_other_permission");

        assertThrows(AccessDeniedException.class, () ->
                service.queryVersions(month, channel, 1L, authorities));

        verify(forecastRepository, never()).findDistinctVersionsByMonthAndChannel(anyString(), anyString());
    }

    @Test
    void getVersionDiff_success_returnsChangedRowsOnly() {
        String month = "202601";
        String channel = "大全聯";
        when(forecastRepository.findDistinctVersionsByMonthAndChannel(month, channel))
                .thenReturn(List.of("v3", "v2", "v1"));

        SalesForecast currChanged = createMockForecast(1, month, channel, "飲料類", "P001", "v3");
        currChanged.setQuantity(new BigDecimal("120"));
        SalesForecast currSame = createMockForecast(2, month, channel, "零食類", "P002", "v3");
        currSame.setQuantity(new BigDecimal("80"));
        SalesForecast prevChanged = createMockForecast(3, month, channel, "飲料類", "P001", "v2");
        prevChanged.setQuantity(new BigDecimal("100"));
        SalesForecast prevSame = createMockForecast(4, month, channel, "零食類", "P002", "v2");
        prevSame.setQuantity(new BigDecimal("80"));

        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, "v3"))
                .thenReturn(List.of(currChanged, currSame));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, "v2"))
                .thenReturn(List.of(prevChanged, prevSame));

        List<VersionDiffItemDTO> result = service.getVersionDiff(month, channel, "v3", 1L, Set.of("sales_forecast.view"));

        assertEquals(1, result.size());
        assertEquals("P001", result.get(0).getProductCode());
        assertEquals(new BigDecimal("120"), result.get(0).getCurrentQuantity());
        assertEquals(new BigDecimal("100"), result.get(0).getPreviousQuantity());
    }

    @Test
    void copyLatestToNewVersion_success_copiesAllRowsAsUnmodified() {
        String month = "202601";
        String channel = "大全聯";
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel))).thenReturn(1);
        SalesForecast src1 = createMockForecast(1, month, channel, "飲料類", "P001", "v1");
        SalesForecast src2 = createMockForecast(2, month, channel, "零食類", "P002", "v1");
        when(forecastRepository.findLatestByMonthAndChannel(month, channel)).thenReturn(List.of(src1, src2));

        CopyVersionResponse resp = service.copyLatestToNewVersion(month, channel, 1L, "user");

        assertNotNull(resp.getVersion());
        verify(forecastRepository, times(2)).save(argThat(row ->
                row.getVersion().equals(resp.getVersion()) && Boolean.FALSE.equals(row.getIsModified())));
    }

    @Test
    void copyVersion_keepsRemarkAuthorAndTime() {
        String month = "202601";
        String channel = "大全聯";
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel))).thenReturn(1);
        LocalDateTime at = LocalDateTime.of(2026, 1, 5, 9, 30);
        SalesForecast src = createMockForecast(1, month, channel, "飲料類", "P001", "v1");
        src.setRemark("急單");
        src.setRemarkBy(7L);
        src.setRemarkAt(at);
        when(forecastRepository.findLatestByMonthAndChannel(month, channel)).thenReturn(List.of(src));

        service.copyLatestToNewVersion(month, channel, 1L, "user");

        ArgumentCaptor<SalesForecast> captor = ArgumentCaptor.forClass(SalesForecast.class);
        verify(forecastRepository).save(captor.capture());
        assertEquals("急單", captor.getValue().getRemark());
        assertEquals(7L, captor.getValue().getRemarkBy());
        assertEquals(at, captor.getValue().getRemarkAt());
    }

    @Test
    void deleteVersion_success_deletesRowsAndReason() {
        String month = "202601";
        String channel = "大全聯";
        String version = "v2";
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), eq(channel))).thenReturn(1);
        SalesForecastVersionReason reason = new SalesForecastVersionReason();
        when(versionReasonRepository.findByMonthAndChannelAndVersion(month, channel, version))
                .thenReturn(Optional.of(reason));

        service.deleteVersion(month, channel, version, 1L, "user");

        verify(forecastRepository).deleteByMonthAndChannelAndVersion(month, channel, version);
        verify(versionReasonRepository).delete(reason);
    }

    @Test
    void saveVersionReason_createsAndUpdatesReason() {
        String month = "202601";
        String channel = "大全聯";
        String version = "v2";
        when(versionReasonRepository.findByMonthAndChannelAndVersion(month, channel, version))
                .thenReturn(Optional.empty());

        service.saveVersionReason(month, channel, version, "調整說明");

        verify(versionReasonRepository).save(argThat(v ->
                month.equals(v.getMonth())
                        && channel.equals(v.getChannel())
                        && version.equals(v.getVersion())
                        && "調整說明".equals(v.getChangeReason())));
    }

    private SalesForecast createMockForecast(Integer id, String month, String channel,
                                            String category, String productCode, String version) {
        SalesForecast forecast = new SalesForecast();
        forecast.setId(id);
        forecast.setMonth(month);
        forecast.setChannel(channel);
        forecast.setCategory(category);
        forecast.setProductCode(productCode);
        forecast.setQuantity(new BigDecimal("100.00"));
        forecast.setVersion(version);
        forecast.setIsModified(false);
        forecast.setCreatedAt(LocalDateTime.now());
        forecast.setUpdatedAt(LocalDateTime.now());
        return forecast;
    }

    @Test
    void updateForecast_plannerVersionRow_forbidden() {
        UpdateForecastRequest request = new UpdateForecastRequest();
        request.setQuantity(new BigDecimal("1"));

        SalesForecast plannerRow = new SalesForecast();
        plannerRow.setId(7);
        plannerRow.setMonth("202601");
        plannerRow.setChannel("大全聯");
        plannerRow.setVersion("form_v2");

        when(forecastRepository.findById(7)).thenReturn(Optional.of(plannerRow));
        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString())).thenReturn(1);

        AccessDeniedException ex = assertThrows(AccessDeniedException.class, () ->
                service.updateForecast(7, request, 1L, "user", Set.of()));

        assertEquals("生管表單版本不可由業務修改", ex.getMessage());
        verify(forecastRepository, never()).save(any());
    }

    @Test
    void deleteForecast_plannerVersionRow_forbidden() {
        SalesForecast plannerRow = new SalesForecast();
        plannerRow.setId(7);
        plannerRow.setMonth("202601");
        plannerRow.setChannel("大全聯");
        plannerRow.setVersion("form_v2");

        when(forecastRepository.findById(7)).thenReturn(Optional.of(plannerRow));
        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString())).thenReturn(1);

        assertThrows(AccessDeniedException.class, () -> service.deleteForecast(7, 1L, "user"));

        verify(forecastRepository, never()).delete(any());
    }

    @Test
    void assertChannelAccessible_reopenAuthority_skipsOwnership() {
        assertDoesNotThrow(() -> service.assertChannelAccessible(1L, "大全聯", "production_planner",
                Set.of("sales_forecast_config.reopen")));
        verify(jdbcTemplate, never()).queryForObject(anyString(), eq(Integer.class), anyLong(), anyString());
    }

    @Test
    void assertChannelAccessible_notOwned_forbidden() {
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString())).thenReturn(0);

        assertThrows(AccessDeniedException.class, () ->
                service.assertChannelAccessible(1L, "大全聯", "sales", Set.of("sales_forecast_config.view")));
    }

    // 控制器整合測試類別 setUp 既有失敗，改以 Bean Validation 驗證 200 字限制
    @Test
    void remarkOver200Chars_violatesSizeConstraint_onCreateAndUpdate() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

        CreateForecastRequest create = new CreateForecastRequest();
        create.setMonth("202601");
        create.setChannel("大全聯");
        create.setProductCode("P001");
        create.setQuantity(BigDecimal.ONE);
        create.setRemark("字".repeat(201));
        assertEquals(List.of("remark must be at most 200 characters"),
                validator.validate(create).stream().map(v -> v.getMessage()).toList());
        create.setRemark("字".repeat(200));
        assertTrue(validator.validate(create).isEmpty());

        UpdateForecastRequest update = new UpdateForecastRequest();
        update.setQuantity(BigDecimal.ONE);
        update.setRemark("字".repeat(201));
        assertEquals(List.of("remark must be at most 200 characters"),
                validator.validate(update).stream().map(v -> v.getMessage()).toList());
    }

    @Test
    void createForecast_withRemark_storesRemarkAndAuthor() {
        CreateForecastRequest request = new CreateForecastRequest();
        request.setMonth("202601");
        request.setChannel("大全聯");
        request.setProductCode("P001");
        request.setQuantity(new BigDecimal("10"));
        request.setRemark(" 9/30前需生產完成 ");

        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString())).thenReturn(1);
        when(erpProductService.validateProduct("P001")).thenReturn(true);
        when(forecastRepository.findDistinctVersionsByMonthAndChannel("202601", "大全聯"))
                .thenReturn(List.of("v1"));
        when(forecastRepository.save(any(SalesForecast.class))).thenAnswer(i -> i.getArgument(0));

        service.createForecast(request, 7L, "user", Set.of());

        ArgumentCaptor<SalesForecast> captor = ArgumentCaptor.forClass(SalesForecast.class);
        verify(forecastRepository).save(captor.capture());
        assertEquals("9/30前需生產完成", captor.getValue().getRemark());
        assertEquals(7L, captor.getValue().getRemarkBy());
        assertEquals(LocalDateTime.of(2026, 12, 10, 8, 0), captor.getValue().getRemarkAt());
    }

    @Test
    void updateForecast_nullRemark_keepsExistingRemark() {
        UpdateForecastRequest request = new UpdateForecastRequest();
        request.setQuantity(new BigDecimal("150.75"));

        SalesForecast existing = new SalesForecast();
        existing.setId(1);
        existing.setMonth("202601");
        existing.setChannel("大全聯");
        existing.setProductCode("P001");
        existing.setQuantity(new BigDecimal("100.50"));
        existing.setVersion("2026/01/15 14:30:00(大全聯)");
        existing.setRemark("舊備註");
        existing.setRemarkBy(3L);
        existing.setRemarkAt(LocalDateTime.of(2026, 12, 1, 9, 0));

        when(forecastRepository.findById(1)).thenReturn(Optional.of(existing));
        when(configRepository.findByMonth("202601")).thenReturn(Optional.of(openConfig));
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), anyLong(), anyString())).thenReturn(1);
        when(forecastRepository.save(any(SalesForecast.class))).thenAnswer(i -> i.getArgument(0));

        service.updateForecast(1, request, 7L, "user", Set.of());

        ArgumentCaptor<SalesForecast> captor = ArgumentCaptor.forClass(SalesForecast.class);
        verify(forecastRepository).save(captor.capture());
        assertEquals("舊備註", captor.getValue().getRemark());
        assertEquals(3L, captor.getValue().getRemarkBy());
        assertEquals(LocalDateTime.of(2026, 12, 1, 9, 0), captor.getValue().getRemarkAt());
    }
}
