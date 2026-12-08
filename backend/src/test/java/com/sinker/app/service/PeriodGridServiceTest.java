package com.sinker.app.service;

import com.sinker.app.dto.forecast.PeriodGridResponse;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PeriodGridServiceTest {

    @Mock private ForecastPeriodResolver resolver;
    @Mock private SalesForecastRepository salesRepository;
    @Mock private GiftSalesForecastRepository giftRepository;
    @Mock private JdbcTemplate jdbcTemplate;
    @InjectMocks private PeriodGridService service;

    private SalesForecast sales(int id, String month, String code, String qty, String remark) {
        SalesForecast s = new SalesForecast();
        s.setId(id);
        s.setMonth(month);
        s.setProductCode(code);
        s.setProductName("名" + code);
        s.setQuantity(new BigDecimal(qty));
        s.setRemark(remark);
        return s;
    }

    private GiftSalesForecast gift(int id, String month, String code, String qty) {
        GiftSalesForecast g = new GiftSalesForecast();
        g.setId(id);
        g.setMonth(month);
        g.setProductCode(code);
        g.setProductName("名" + code);
        g.setQuantity(new BigDecimal(qty));
        return g;
    }

    private void resolveTwoMonths() {
        when(resolver.resolve("P:1")).thenReturn(
                new ForecastPeriodResolver.Resolved("P:1", "[檔期] X", List.of("202701", "202702")));
    }

    @Test
    void salesGrid_合併各月最新版本並補空格() {
        resolveTwoMonths();
        when(salesRepository.findDistinctBusinessVersionsByMonthAndChannel("202701", "通路A"))
                .thenReturn(List.of("v3", "v2"));
        when(salesRepository.findDistinctBusinessVersionsByMonthAndChannel("202702", "通路A"))
                .thenReturn(List.of("v1"));
        when(salesRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc("202701", "通路A", "v3"))
                .thenReturn(List.of(sales(11, "202701", "P1", "10", "備1")));
        when(salesRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc("202702", "通路A", "v1"))
                .thenReturn(List.of(sales(21, "202702", "P2", "5", null), sales(22, "202702", "P1", "7", null)));

        PeriodGridResponse r = service.salesGrid("P:1", "通路A");

        assertEquals("[檔期] X", r.getLabel());
        assertEquals(List.of("202701", "202702"), r.getMonths());
        assertEquals(2, r.getRows().size());
        PeriodGridResponse.Row p1 = r.getRows().get(0);
        assertEquals("P1", p1.getProductCode());
        assertEquals(0, new BigDecimal("17").compareTo(p1.getTotal()));
        assertEquals(11, p1.getCells().get(0).getId());
        assertEquals("備1", p1.getCells().get(0).getRemark());
        PeriodGridResponse.Row p2 = r.getRows().get(1);
        assertNull(p2.getCells().get(0).getId());
        assertNull(p2.getCells().get(0).getQuantity());
        assertEquals(21, p2.getCells().get(1).getId());
        assertEquals(0, new BigDecimal("5").compareTo(p2.getTotal()));
        // 只讀最新版本 v3，不讀 v2
        verify(salesRepository, never())
                .findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(any(), any(), eq("v2"));
    }

    @Test
    void salesGrid_月份無資料時仍回傳空格() {
        when(resolver.resolve("M:202701")).thenReturn(
                new ForecastPeriodResolver.Resolved("M:202701", "2027-01（單月）", List.of("202701")));
        when(salesRepository.findDistinctBusinessVersionsByMonthAndChannel("202701", "通路A")).thenReturn(List.of());

        PeriodGridResponse r = service.salesGrid("M:202701", "通路A");

        assertEquals(List.of("202701"), r.getMonths());
        assertEquals(0, r.getRows().size());
    }

    @Test
    void giftGrid_版本來源為findLatest() {
        resolveTwoMonths();
        when(giftRepository.findLatestByMonthAndChannel("202701", "通路A"))
                .thenReturn(List.of(gift(1, "202701", "G1", "3")));
        when(giftRepository.findLatestByMonthAndChannel("202702", "通路A"))
                .thenReturn(List.of(gift(2, "202702", "G1", "4")));

        PeriodGridResponse r = service.giftGrid("P:1", "通路A");

        assertEquals(1, r.getRows().size());
        assertEquals(0, new BigDecimal("7").compareTo(r.getRows().get(0).getTotal()));
        assertEquals(2, r.getRows().get(0).getCells().get(1).getId());
    }

    @Test
    void checkViewPermission_view_own只能看自己的通路() {
        when(jdbcTemplate.queryForObject(any(String.class), eq(Integer.class), eq(5L), eq("通路B"))).thenReturn(0);
        assertThrows(AccessDeniedException.class,
                () -> service.checkViewPermission(5L, "通路B", Set.of("sales_forecast.view_own")));
    }

    @Test
    void checkViewPermission_view可看全部_view_own自己通路通過() {
        service.checkViewPermission(5L, "通路B", Set.of("sales_forecast.view"));
        when(jdbcTemplate.queryForObject(any(String.class), eq(Integer.class), eq(5L), eq("通路A"))).thenReturn(1);
        service.checkViewPermission(5L, "通路A", Set.of("sales_forecast.view_own"));
    }

    @Test
    void checkTemplateAccess_僅upload的非admin須為通路負責人_admin與view不限() {
        when(jdbcTemplate.queryForObject(any(String.class), eq(Integer.class), eq(5L), eq("通路B"))).thenReturn(0);
        assertThrows(AccessDeniedException.class,
                () -> service.checkTemplateAccess(5L, "sales_user", "通路B", Set.of("sales_forecast.upload")));
        service.checkTemplateAccess(1L, "admin", "通路B", Set.of("sales_forecast.upload"));
        service.checkTemplateAccess(5L, "viewer", "通路B", Set.of("sales_forecast.view"));
    }
}
