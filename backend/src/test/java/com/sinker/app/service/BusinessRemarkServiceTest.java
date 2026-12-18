package com.sinker.app.service;

import com.sinker.app.config.TestChannels;
import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.User;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class BusinessRemarkServiceTest {

    private static final String M = "202612";
    @Mock private SalesForecastRepository forecastRepository;
    @Mock private GiftSalesForecastRepository giftRepository;
    @Mock private UserRepository userRepository;
    private BusinessRemarkService service;

    @BeforeEach
    void setUp() {
        service = new BusinessRemarkService(forecastRepository, giftRepository, userRepository, TestChannels.PROPS);
        when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(eq(M), anyString())).thenReturn(List.of());
        when(giftRepository.findLatestByMonthAndChannel(eq(M), anyString())).thenReturn(List.of());
    }

    private static SalesForecast sf(String channel, String code, String remark, Long by) {
        SalesForecast s = new SalesForecast();
        s.setMonth(M); s.setChannel(channel); s.setProductCode(code); s.setRemark(remark);
        s.setRemarkBy(by); s.setRemarkAt(by == null ? null : LocalDateTime.of(2026, 12, 8, 17, 40));
        return s;
    }

    private static GiftSalesForecast gift(String channel, String code, String remark, Long by) {
        GiftSalesForecast g = new GiftSalesForecast();
        g.setMonth(M); g.setChannel(channel); g.setProductCode(code); g.setRemark(remark);
        g.setRemarkBy(by); g.setRemarkAt(by == null ? null : LocalDateTime.of(2026, 12, 9, 11, 2));
        return g;
    }

    private void business(String channel, String version, SalesForecast... rows) {
        when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(M, channel)).thenReturn(List.of(version));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(M, channel, version))
                .thenReturn(List.of(rows));
    }

    private static User user(long id, String fullName, String username) {
        User u = new User();
        u.setId(id); u.setFullName(fullName); u.setUsername(username);
        return u;
    }

    @Test
    void collect_ordersByChannelSalesBeforeGift_withAuthorAndDate() {
        business("全聯", "v2", sf("全聯", "P1", "12月替換新品", 7L));
        business("康達盛通", "v1", sf("康達盛通", "P1", "門市改裝", 8L), sf("康達盛通", "P2", "  ", null));
        when(giftRepository.findLatestByMonthAndChannel(M, "全聯")).thenReturn(List.of(gift("全聯", "P1", "禮盒另計", 7L)));
        when(userRepository.findAllById(any())).thenReturn(List.of(user(7L, "王小明", "sales"), user(8L, null, "lin")));

        Map<String, List<ChannelRemarkDTO>> result = service.collect(M);

        assertEquals(List.of("P1"), List.copyOf(result.keySet()));
        List<ChannelRemarkDTO> p1 = result.get("P1");
        // 通路順序：康達盛通(2) 在 全聯(7) 之前；同通路銷售在前、禮品在後
        assertEquals(List.of("康達盛通", "全聯", "全聯"), p1.stream().map(ChannelRemarkDTO::getChannel).toList());
        assertEquals(List.of("門市改裝", "12月替換新品", "禮盒另計"), p1.stream().map(ChannelRemarkDTO::getText).toList());
        assertEquals("lin", p1.get(0).getAuthor());
        assertEquals("王小明", p1.get(1).getAuthor());
        assertEquals(M, p1.get(1).getMonth());
        assertEquals(List.of(false, false, true), p1.stream().map(ChannelRemarkDTO::isGift).toList());
        assertEquals(LocalDateTime.of(2026, 12, 8, 17, 40), p1.get(1).getAt());
    }

    @Test
    void collect_usesLatestBusinessVersionOnly() {
        when(forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(M, "全聯")).thenReturn(List.of("v3", "v2"));
        when(forecastRepository.findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(M, "全聯", "v3"))
                .thenReturn(List.of(sf("全聯", "P1", "最新", 7L)));
        when(userRepository.findAllById(any())).thenReturn(List.of(user(7L, "王小明", "sales")));

        Map<String, List<ChannelRemarkDTO>> result = service.collect(M);

        assertEquals("最新", result.get("P1").get(0).getText());
        verify(forecastRepository, never()).findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(M, "全聯", "v2");
    }

    @Test
    void collect_missingUserOrNullAuthor_showsDash() {
        business("全聯", "v1", sf("全聯", "P1", "無填寫人", null), sf("全聯", "P2", "使用者已刪", 99L));
        when(userRepository.findAllById(any())).thenReturn(List.of());

        Map<String, List<ChannelRemarkDTO>> result = service.collect(M);

        assertEquals("-", result.get("P1").get(0).getAuthor());
        assertEquals("-", result.get("P2").get(0).getAuthor());
    }
}
