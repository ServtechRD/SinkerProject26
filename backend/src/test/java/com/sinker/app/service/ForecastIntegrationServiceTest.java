package com.sinker.app.service;

import com.sinker.app.config.TestChannels;
import com.sinker.app.dto.forecast.IntegrationRowDTO;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.repository.SalesForecastRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ForecastIntegrationServiceTest {

    @Mock private SalesForecastRepository forecastRepository;
    private ForecastIntegrationService service;

    @BeforeEach
    void setUp() {
        service = new ForecastIntegrationService(forecastRepository, TestChannels.PROPS);
    }

    private static SalesForecast row(String channel, String code, String qty) {
        SalesForecast f = new SalesForecast();
        f.setMonth("202612");
        f.setChannel(channel);
        f.setProductCode(code);
        f.setProductName("品名" + code);
        f.setQuantity(new BigDecimal(qty));
        f.setVersion("v1");
        return f;
    }

    @Test
    void channelQuantities_haveAllChannelsInOrder_andSubtotalSums() {
        when(forecastRepository.findByMonthAndVersion("202612", "v1")).thenReturn(List.of(
                row("康達盛通", "P1", "10"), row("全聯", "P1", "5"), row("好市多", "P1", "2")));

        List<IntegrationRowDTO> result = service.queryIntegration("202612", "v1");

        IntegrationRowDTO r = result.get(0);
        assertEquals(TestChannels.NAMES, new ArrayList<>(r.getChannelQuantities().keySet()));
        assertEquals(0, new BigDecimal("10").compareTo(r.getChannelQuantities().get("康達盛通")));
        assertEquals(0, BigDecimal.ZERO.compareTo(r.getChannelQuantities().get("經銷")));
        assertEquals(0, new BigDecimal("17").compareTo(r.getOriginalSubtotal()));
    }

    @Test
    void unknownChannel_isIgnored() {
        when(forecastRepository.findByMonthAndVersion("202612", "v1")).thenReturn(List.of(
                row("家樂福", "P1", "10"), row("全聯", "P1", "5")));

        IntegrationRowDTO r = service.queryIntegration("202612", "v1").get(0);

        assertFalse(r.getChannelQuantities().containsKey("家樂福"));
        assertEquals(0, new BigDecimal("5").compareTo(r.getOriginalSubtotal()));
    }
}
