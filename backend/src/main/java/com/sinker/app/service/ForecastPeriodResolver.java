package com.sinker.app.service;

import com.sinker.app.dto.forecast.PeriodOptionDTO;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.entity.SalesForecastPeriod;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastPeriodRepository;
import com.sinker.app.util.MonthRangeUtil;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** 預估期間（v4 R2）：periodRef 單月 M:YYYYMM、檔期 P:{id}，解析成依時間排序的月份清單 */
@Service
public class ForecastPeriodResolver {

    public record Resolved(String ref, String label, List<String> months) {
    }

    private final SalesForecastConfigRepository configRepository;
    private final SalesForecastPeriodRepository periodRepository;

    public ForecastPeriodResolver(SalesForecastConfigRepository configRepository,
                                  SalesForecastPeriodRepository periodRepository) {
        this.configRepository = configRepository;
        this.periodRepository = periodRepository;
    }

    @Transactional(readOnly = true)
    public Resolved resolve(String periodRef) {
        if (periodRef != null && periodRef.matches("M:\\d{6}")) {
            String month = periodRef.substring(2);
            SalesForecastConfig c = configRepository.findByMonth(month)
                    .orElseThrow(() -> new ResourceNotFoundException("Forecast config not found for month: " + month));
            if (c.getPeriodId() != null) {
                throw new IllegalArgumentException("此月份屬於檔期，請選擇檔期");
            }
            return new Resolved(periodRef, monthLabel(month), List.of(month));
        }
        if (periodRef != null && periodRef.matches("P:\\d{1,9}")) {
            Integer id = Integer.valueOf(periodRef.substring(2));
            SalesForecastPeriod p = periodRepository.findById(id)
                    .orElseThrow(() -> new ResourceNotFoundException("Forecast period not found with id: " + id));
            return new Resolved(periodRef, periodLabel(p), MonthRangeUtil.listMonthsInRange(p.getStartMonth(), p.getEndMonth()));
        }
        throw new IllegalArgumentException("預估期間格式錯誤");
    }

    @Transactional(readOnly = true)
    public List<PeriodOptionDTO> options() {
        List<PeriodOptionDTO> result = new ArrayList<>();
        for (SalesForecastConfig c : configRepository.findAllByOrderByMonthDesc()) {
            // 檔期成員月不單獨列出
            if (c.getPeriodId() == null) {
                result.add(new PeriodOptionDTO("M:" + c.getMonth(), monthLabel(c.getMonth()), "MONTH", List.of(c.getMonth())));
            }
        }
        for (SalesForecastPeriod p : periodRepository.findAllByOrderByStartMonthDesc()) {
            result.add(new PeriodOptionDTO("P:" + p.getId(), periodLabel(p), "PERIOD",
                    MonthRangeUtil.listMonthsInRange(p.getStartMonth(), p.getEndMonth())));
        }
        result.sort(Comparator.comparing((PeriodOptionDTO o) -> o.months().get(0)).reversed());
        return result;
    }

    static String monthLabel(String m) {
        return m.substring(0, 4) + "-" + m.substring(4) + "（單月）";
    }

    static String periodLabel(SalesForecastPeriod p) {
        return "[檔期] " + p.getName() + "（" + slash(p.getStartMonth()) + "–" + slash(p.getEndMonth()) + "）";
    }

    static String slash(String m) {
        return m.substring(0, 4) + "/" + m.substring(4);
    }
}
