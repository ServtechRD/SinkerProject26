package com.sinker.app.dto.forecast;

import com.sinker.app.entity.SalesForecastConfig;

import java.time.LocalDateTime;

public class ConfigResponse {

    private Integer id;
    private String month;
    private Integer periodId;
    private LocalDateTime autoCloseAt;
    private Boolean isClosed;
    private LocalDateTime closedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private long activeReopenCount;

    public static ConfigResponse fromEntity(SalesForecastConfig entity) {
        ConfigResponse dto = new ConfigResponse();
        dto.setId(entity.getId());
        dto.setMonth(entity.getMonth());
        dto.setPeriodId(entity.getPeriodId());
        dto.setAutoCloseAt(entity.getAutoCloseAt());
        dto.setIsClosed(entity.getIsClosed());
        dto.setClosedAt(entity.getClosedAt());
        dto.setCreatedAt(entity.getCreatedAt());
        dto.setUpdatedAt(entity.getUpdatedAt());
        return dto;
    }

    public Integer getId() { return id; }
    public void setId(Integer id) { this.id = id; }

    public String getMonth() { return month; }
    public void setMonth(String month) { this.month = month; }

    public Integer getPeriodId() { return periodId; }
    public void setPeriodId(Integer periodId) { this.periodId = periodId; }

    public LocalDateTime getAutoCloseAt() { return autoCloseAt; }
    public void setAutoCloseAt(LocalDateTime autoCloseAt) { this.autoCloseAt = autoCloseAt; }

    public Boolean getIsClosed() { return isClosed; }
    public void setIsClosed(Boolean isClosed) { this.isClosed = isClosed; }

    public LocalDateTime getClosedAt() { return closedAt; }
    public void setClosedAt(LocalDateTime closedAt) { this.closedAt = closedAt; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }

    public long getActiveReopenCount() { return activeReopenCount; }
    public void setActiveReopenCount(long activeReopenCount) { this.activeReopenCount = activeReopenCount; }
}
