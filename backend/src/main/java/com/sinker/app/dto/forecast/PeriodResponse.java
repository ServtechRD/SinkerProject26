package com.sinker.app.dto.forecast;

import com.sinker.app.entity.SalesForecastPeriod;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 檔期回應。時區慣例：檔期的 createdAt/updatedAt/closedAt 以注入 Clock（Asia/Taipei）儲存；
 * 成員月 config 的 closedAt 沿用 UTC 的 LocalDateTime.now()，前端顯示需分流（見 ForecastConfigPage／ForecastConfigDetailPage）。
 */
public class PeriodResponse {

    private Integer id;
    private String name;
    private String startMonth;
    private String endMonth;
    private List<String> months;
    private LocalDateTime autoCloseAt;
    private Boolean isClosed;
    private LocalDateTime closedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private long activeReopenCount;

    public static PeriodResponse fromEntity(SalesForecastPeriod e, List<String> months, long activeReopenCount) {
        PeriodResponse r = new PeriodResponse();
        r.id = e.getId();
        r.name = e.getName();
        r.startMonth = e.getStartMonth();
        r.endMonth = e.getEndMonth();
        r.months = months;
        r.autoCloseAt = e.getAutoCloseAt();
        r.isClosed = e.getIsClosed();
        r.closedAt = e.getClosedAt();
        r.createdAt = e.getCreatedAt();
        r.updatedAt = e.getUpdatedAt();
        r.activeReopenCount = activeReopenCount;
        return r;
    }

    public Integer getId() { return id; }
    public String getName() { return name; }
    public String getStartMonth() { return startMonth; }
    public String getEndMonth() { return endMonth; }
    public List<String> getMonths() { return months; }
    public LocalDateTime getAutoCloseAt() { return autoCloseAt; }
    public Boolean getIsClosed() { return isClosed; }
    public LocalDateTime getClosedAt() { return closedAt; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public long getActiveReopenCount() { return activeReopenCount; }
}
