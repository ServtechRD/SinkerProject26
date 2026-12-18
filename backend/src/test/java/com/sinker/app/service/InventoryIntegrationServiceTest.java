package com.sinker.app.service;

import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.dto.forecast.InventoryIntegrationDTO;
import com.sinker.app.entity.InventorySalesForecast;
import com.sinker.app.repository.InventorySalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class InventoryIntegrationServiceTest {

    @Mock
    private SalesForecastRepository salesForecastRepository;
    @Mock
    private InventorySalesForecastRepository inventoryForecastRepository;
    @Mock
    private ErpInventoryService erpInventoryService;
    @Mock
    private BusinessRemarkService businessRemarkService;

    @InjectMocks
    private InventoryIntegrationService service;

    private static InventorySalesForecast entity(String month, String code) {
        InventorySalesForecast e = new InventorySalesForecast();
        e.setMonth(month);
        e.setProductCode(code);
        e.setVersion("v1");
        return e;
    }

    @Test
    void queryByVersion_attachesSalesRemarksByProductCode() {
        lenient().when(inventoryForecastRepository.findByMonthAndVersionOrderByProductCodeAsc("202612", "v1"))
                .thenReturn(List.of(entity("202612", "P1"), entity("202612", "P2")));
        lenient().when(businessRemarkService.collect("202612")).thenReturn(Map.of("P1",
                List.of(new ChannelRemarkDTO("全聯", "202612", "r"))));

        // month 以 YYYY-MM 傳入，業務備註仍以 YYYYMM 查詢
        List<InventoryIntegrationDTO> result = service.queryInventoryIntegration("2026-12", null, null, "v1");

        assertEquals(2, result.size());
        assertEquals(1, result.get(0).getSalesRemarks().size());
        assertEquals("全聯", result.get(0).getSalesRemarks().get(0).getChannel());
        assertTrue(result.get(1).getSalesRemarks().isEmpty());
    }

    private static InventorySalesForecast row(int id, String code, String subtotal) {
        InventorySalesForecast e = entity("202612", code);
        e.setId(id);
        e.setModifiedSubtotal(new BigDecimal(subtotal));
        return e;
    }

    @Test
    @SuppressWarnings("unchecked")
    void copyVersion_appliesOverridesToNewVersionOnly() {
        InventorySalesForecast a = row(1, "P1", "10");
        InventorySalesForecast b = row(2, "P2", "20");
        when(inventoryForecastRepository.findByVersionOrderByProductCodeAsc("v1")).thenReturn(List.of(a, b));
        Map<Integer, BigDecimal> overrides = new HashMap<>();
        overrides.put(1, new BigDecimal("88.50"));
        overrides.put(2, null);

        String newVersion = service.copyVersion("v1", overrides);

        ArgumentCaptor<List<InventorySalesForecast>> saved = ArgumentCaptor.forClass(List.class);
        verify(inventoryForecastRepository).saveAll(saved.capture());
        List<InventorySalesForecast> copies = saved.getValue();
        assertEquals(newVersion, copies.get(0).getVersion());
        assertEquals(new BigDecimal("88.50"), copies.get(0).getModifiedSubtotal());
        assertNull(copies.get(1).getModifiedSubtotal());
        // 來源版本不可被改動
        assertEquals(new BigDecimal("10"), a.getModifiedSubtotal());
        assertEquals(new BigDecimal("20"), b.getModifiedSubtotal());
        verify(inventoryForecastRepository, never()).save(any());
    }

    @Test
    void copyVersion_rejectsRowNotInSourceVersion() {
        when(inventoryForecastRepository.findByVersionOrderByProductCodeAsc("v1")).thenReturn(List.of(row(1, "P1", "10")));
        assertThrows(IllegalArgumentException.class,
                () -> service.copyVersion("v1", Map.of(99, BigDecimal.ONE)));
        verify(inventoryForecastRepository, never()).saveAll(any());
    }

    @Test
    void copyVersion_rejectsMoreThanTwoDecimals() {
        when(inventoryForecastRepository.findByVersionOrderByProductCodeAsc("v1")).thenReturn(List.of(row(1, "P1", "10")));
        assertThrows(IllegalArgumentException.class,
                () -> service.copyVersion("v1", Map.of(1, new BigDecimal("12.345"))));
    }
}
