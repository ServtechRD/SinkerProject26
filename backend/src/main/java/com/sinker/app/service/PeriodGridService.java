package com.sinker.app.service;

import com.sinker.app.dto.forecast.PeriodGridResponse;
import com.sinker.app.entity.GiftSalesForecast;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.repository.GiftSalesForecastRepository;
import com.sinker.app.repository.SalesForecastRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;

/** 檔期畫面與範本預填：品項 × 期間各月最新業務資料 */
@Service
public class PeriodGridService {

    private final ForecastPeriodResolver resolver;
    private final SalesForecastRepository salesRepository;
    private final GiftSalesForecastRepository giftRepository;
    private final JdbcTemplate jdbcTemplate;

    public PeriodGridService(ForecastPeriodResolver resolver,
                             SalesForecastRepository salesRepository,
                             GiftSalesForecastRepository giftRepository,
                             JdbcTemplate jdbcTemplate) {
        this.resolver = resolver;
        this.salesRepository = salesRepository;
        this.giftRepository = giftRepository;
        this.jdbcTemplate = jdbcTemplate;
    }

    /** 與既有查詢端點一致：view 可看全部通路，view_own 只能看自己負責的通路 */
    public void checkViewPermission(Long userId, String channel, Set<String> authorities) {
        if (authorities.contains("sales_forecast.view")) return;
        if (authorities.contains("sales_forecast.view_own")) {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM sales_channels_users WHERE user_id = ? AND channel = ?",
                    Integer.class, userId, channel);
            if (count == null || count == 0) {
                throw new AccessDeniedException("No permission for channel: " + channel);
            }
            return;
        }
        throw new AccessDeniedException("Missing required permission: sales_forecast.view or sales_forecast.view_own");
    }

    @Transactional(readOnly = true)
    public PeriodGridResponse salesGrid(String periodRef, String channel) {
        return build(periodRef, month -> {
            List<String> versions = salesRepository.findDistinctBusinessVersionsByMonthAndChannel(month, channel);
            if (versions.isEmpty()) return List.of();
            List<Item> items = new ArrayList<>();
            for (SalesForecast s : salesRepository
                    .findByMonthAndChannelAndVersionOrderByCategoryAscSpecAscProductCodeAsc(month, channel, versions.get(0))) {
                items.add(new Item(s.getProductCode(), s.getProductName(), s.getId(), s.getQuantity(), s.getRemark()));
            }
            return items;
        });
    }

    @Transactional(readOnly = true)
    public PeriodGridResponse giftGrid(String periodRef, String channel) {
        return build(periodRef, month -> {
            List<Item> items = new ArrayList<>();
            for (GiftSalesForecast g : giftRepository.findLatestByMonthAndChannel(month, channel)) {
                items.add(new Item(g.getProductCode(), g.getProductName(), g.getId(), g.getQuantity(), g.getRemark()));
            }
            return items;
        });
    }

    private record Item(String code, String name, Integer id, BigDecimal quantity, String remark) {
    }

    private PeriodGridResponse build(String periodRef, Function<String, List<Item>> loader) {
        ForecastPeriodResolver.Resolved period = resolver.resolve(periodRef);
        List<String> months = period.months();

        // 品號 -> 品名；品號 -> (月 -> 該月資料)，TreeMap 讓 rows 依品號排序
        Map<String, String> names = new TreeMap<>();
        Map<String, Map<String, Item>> byCode = new TreeMap<>();
        for (String month : months) {
            for (Item it : loader.apply(month)) {
                names.putIfAbsent(it.code(), it.name());
                byCode.computeIfAbsent(it.code(), k -> new java.util.HashMap<>()).put(month, it);
            }
        }

        List<PeriodGridResponse.Row> rows = new ArrayList<>();
        for (Map.Entry<String, Map<String, Item>> e : byCode.entrySet()) {
            List<PeriodGridResponse.Cell> cells = new ArrayList<>();
            BigDecimal total = BigDecimal.ZERO;
            for (String month : months) {
                Item it = e.getValue().get(month);
                if (it == null) {
                    cells.add(new PeriodGridResponse.Cell(month, null, null, null));
                } else {
                    cells.add(new PeriodGridResponse.Cell(month, it.id(), it.quantity(), it.remark()));
                    if (it.quantity() != null) total = total.add(it.quantity());
                }
            }
            rows.add(new PeriodGridResponse.Row(e.getKey(), names.get(e.getKey()), cells, total));
        }
        return new PeriodGridResponse(period.label(), months, rows);
    }
}
