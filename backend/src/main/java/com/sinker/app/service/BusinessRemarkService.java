package com.sinker.app.service;

import com.sinker.app.config.ChannelProperties;
import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.User;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;

/**
 * 業務備註即時收集（v4 R1）：某月各通路最新業務版本（排除生管版本 form_v*）＋禮品最新版中有備註的列。
 * 供生管表單、生產表單、庫存銷量預估量整合表單共用；結果依通路清單排序，同通路銷售在前、禮品在後。
 */
@Service
public class BusinessRemarkService {

    private final SalesForecastRepository forecastRepository;
    private final GiftSalesForecastRepository giftRepository;
    private final UserRepository userRepository;
    private final ChannelProperties channelProperties;

    public BusinessRemarkService(SalesForecastRepository forecastRepository,
                                 GiftSalesForecastRepository giftRepository,
                                 UserRepository userRepository,
                                 ChannelProperties channelProperties) {
        this.forecastRepository = forecastRepository;
        this.giftRepository = giftRepository;
        this.userRepository = userRepository;
        this.channelProperties = channelProperties;
    }

    private record Raw(String productCode, String channel, String text, Long by, LocalDateTime at, boolean gift) {
    }

    /** 回傳 品號 → 該品號的業務備註（只含有備註的品號） */
    @Transactional(readOnly = true)
    public Map<String, List<ChannelRemarkDTO>> collect(String month) {
        List<Raw> raws = new ArrayList<>();
        for (String channel : channelProperties.channels()) {
            List<String> versions = forecastRepository.findDistinctBusinessVersionsByMonthAndChannel(month, channel);
            if (!versions.isEmpty()) {
                for (SalesForecast r : forecastRepository
                        .findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, versions.get(0))) {
                    add(raws, r.getProductCode(), channel, r.getRemark(), r.getRemarkBy(), r.getRemarkAt(), false);
                }
            }
            for (GiftSalesForecast g : giftRepository.findLatestByMonthAndChannel(month, channel)) {
                add(raws, g.getProductCode(), channel, g.getRemark(), g.getRemarkBy(), g.getRemarkAt(), true);
            }
        }
        Map<Long, String> names = names(raws);
        Map<String, List<ChannelRemarkDTO>> result = new LinkedHashMap<>();
        for (Raw r : raws) {
            String author = r.by() == null ? "-" : names.getOrDefault(r.by(), "-");
            result.computeIfAbsent(r.productCode(), k -> new ArrayList<>())
                    .add(new ChannelRemarkDTO(r.channel(), month, r.text(), author, r.at(), r.gift()));
        }
        return result;
    }

    private static void add(List<Raw> raws, String productCode, String channel, String remark, Long by, LocalDateTime at, boolean gift) {
        if (productCode == null || remark == null || remark.isBlank()) return;
        raws.add(new Raw(productCode, channel, remark.trim(), by, at, gift));
    }

    private Map<Long, String> names(List<Raw> raws) {
        Set<Long> ids = new HashSet<>();
        for (Raw r : raws) if (r.by() != null) ids.add(r.by());
        Map<Long, String> names = new HashMap<>();
        if (ids.isEmpty()) return names;
        for (User u : userRepository.findAllById(ids)) {
            String full = u.getFullName();
            names.put(u.getId(), full != null && !full.isBlank() ? full : u.getUsername());
        }
        return names;
    }
}
