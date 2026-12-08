package com.sinker.app.service;

import com.sinker.app.dto.forecast.CreatePeriodRequest;
import com.sinker.app.dto.forecast.PeriodResponse;
import com.sinker.app.dto.forecast.UpdatePeriodRequest;
import com.sinker.app.entity.FormLogAction;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.entity.SalesForecastPeriod;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastPeriodRepository;
import com.sinker.app.repository.SalesForecastReopenWindowRepository;
import com.sinker.app.util.MonthRangeUtil;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Collectors;

/**
 * 檔期（v4 R2）：建立時為每個月建立月份設定（period_id 標示）；截止時間、結束、補登以檔期為單位套用到成員月。
 * 成員月的截止時間與檔期相同，既有 autoCloseDue 會逐月結束；本服務只負責把檔期本身標為結束。
 */
@Service
public class ForecastPeriodService {

    private final SalesForecastPeriodRepository periodRepository;
    private final SalesForecastConfigRepository configRepository;
    private final SalesForecastConfigService configService;
    private final SalesForecastReopenWindowRepository windowRepository;
    private final Clock clock;

    public ForecastPeriodService(SalesForecastPeriodRepository periodRepository,
                                 SalesForecastConfigRepository configRepository,
                                 SalesForecastConfigService configService,
                                 SalesForecastReopenWindowRepository windowRepository,
                                 Clock clock) {
        this.periodRepository = periodRepository;
        this.configRepository = configRepository;
        this.configService = configService;
        this.windowRepository = windowRepository;
        this.clock = clock;
    }

    @Transactional
    public PeriodResponse create(CreatePeriodRequest req) {
        MonthRangeUtil.validateMonthRange(req.getStartMonth(), req.getEndMonth());
        if (periodRepository.existsByName(req.getName())) {
            throw new IllegalArgumentException("檔期名稱已存在");
        }
        List<String> months = MonthRangeUtil.listMonthsInRange(req.getStartMonth(), req.getEndMonth());
        List<SalesForecastConfig> existing = configRepository.findByMonthIn(months);
        if (!existing.isEmpty()) {
            String list = existing.stream().map(c -> display(c.getMonth())).sorted()
                    .collect(Collectors.joining("、"));
            throw new IllegalArgumentException(list + " 已存在表單，無法建立檔期");
        }

        LocalDateTime autoCloseAt = SalesForecastConfigService.parseDateTime(req.getAutoCloseAt());
        LocalDateTime now = LocalDateTime.now(clock);
        SalesForecastPeriod period = new SalesForecastPeriod();
        period.setName(req.getName());
        period.setStartMonth(req.getStartMonth());
        period.setEndMonth(req.getEndMonth());
        period.setAutoCloseAt(autoCloseAt);
        period.setIsClosed(false);
        period.setCreatedAt(now);
        period.setUpdatedAt(now);
        SalesForecastPeriod saved = periodRepository.save(period);

        for (String month : months) {
            SalesForecastConfig c = new SalesForecastConfig();
            c.setMonth(month);
            c.setPeriodId(saved.getId());
            c.setAutoCloseAt(autoCloseAt);
            c.setIsClosed(false);
            c.setCreatedAt(LocalDateTime.now());
            c.setUpdatedAt(LocalDateTime.now());
            configRepository.save(c);
        }
        return toResponse(saved);
    }

    @Transactional(readOnly = true)
    public List<PeriodResponse> listAll() {
        return periodRepository.findAllByOrderByStartMonthDesc().stream().map(this::toResponse).toList();
    }

    @Transactional
    public PeriodResponse update(Integer id, UpdatePeriodRequest req, Long userId) {
        SalesForecastPeriod period = find(id);
        List<SalesForecastConfig> members = members(id);

        if (req.getName() != null) {
            String name = req.getName().trim();
            if (!name.isEmpty() && !name.equals(period.getName())) {
                if (periodRepository.existsByName(name)) {
                    throw new IllegalArgumentException("檔期名稱已存在");
                }
                period.setName(name);
            }
        }
        if (req.getAutoCloseAt() != null) {
            LocalDateTime at = SalesForecastConfigService.parseDateTime(req.getAutoCloseAt());
            period.setAutoCloseAt(at);
            for (SalesForecastConfig c : members) {
                c.setAutoCloseAt(at);
                c.setUpdatedAt(LocalDateTime.now());
                configRepository.save(c);
            }
        }
        if (req.getIsClosed() != null) {
            boolean wasClosed = Boolean.TRUE.equals(period.getIsClosed());
            if (wasClosed && !req.getIsClosed()) {
                throw new IllegalArgumentException("已結束新增的檔期無法重新開放");
            }
            if (!wasClosed && req.getIsClosed()) {
                period.setIsClosed(true);
                period.setClosedAt(LocalDateTime.now(clock));
                for (SalesForecastConfig c : members) {
                    if (!Boolean.TRUE.equals(c.getIsClosed())) {
                        configService.closeMonth(c, FormLogAction.MANUAL_CLOSE, userId,
                                "生管手動結束檔期「" + period.getName() + "」");
                    }
                }
            }
        }
        period.setUpdatedAt(LocalDateTime.now(clock));
        return toResponse(periodRepository.save(period));
    }

    /** 排程呼叫：把截止時間已到的檔期標為結束（成員月由 autoCloseDue 處理） */
    @Transactional
    public int autoCloseDuePeriods() {
        LocalDateTime now = LocalDateTime.now(clock);
        List<SalesForecastPeriod> due = periodRepository.findByIsClosedFalseAndAutoCloseAtLessThanEqual(now);
        for (SalesForecastPeriod p : due) {
            p.setIsClosed(true);
            p.setClosedAt(now);
            p.setUpdatedAt(now);
            periodRepository.save(p);
        }
        return due.size();
    }

    public SalesForecastPeriod find(Integer id) {
        return periodRepository.findById(id).orElseThrow(
                () -> new ResourceNotFoundException("Forecast period not found with id: " + id));
    }

    public List<SalesForecastConfig> members(Integer periodId) {
        return configRepository.findByPeriodIdOrderByMonthAsc(periodId);
    }

    private PeriodResponse toResponse(SalesForecastPeriod p) {
        return PeriodResponse.fromEntity(p,
                MonthRangeUtil.listMonthsInRange(p.getStartMonth(), p.getEndMonth()),
                windowRepository.countByMonthAndEndedAtIsNull(p.getStartMonth()));
    }

    private static String display(String yyyymm) {
        return yyyymm.substring(0, 4) + "/" + yyyymm.substring(4, 6);
    }
}
