package com.sinker.app.dto.forecast;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.LocalDateTime;
import java.util.List;

public class UploadResponse {

    @JsonProperty("rows_processed")
    private int rowsProcessed;

    private String version;

    @JsonProperty("upload_timestamp")
    private LocalDateTime uploadTimestamp;

    // 相容既有前端：填期間第一個月
    private String month;

    // 本次寫入的所有月份（YYYYMM，依時間排序）
    private List<String> months;

    private String channel;

    public UploadResponse() {}

    public UploadResponse(int rowsProcessed, String version, LocalDateTime uploadTimestamp,
                          List<String> months, String channel) {
        this.rowsProcessed = rowsProcessed;
        this.version = version;
        this.uploadTimestamp = uploadTimestamp;
        this.months = months;
        this.month = months.isEmpty() ? null : months.get(0);
        this.channel = channel;
    }

    public List<String> getMonths() { return months; }
    public void setMonths(List<String> months) { this.months = months; }

    public int getRowsProcessed() { return rowsProcessed; }
    public void setRowsProcessed(int rowsProcessed) { this.rowsProcessed = rowsProcessed; }

    public String getVersion() { return version; }
    public void setVersion(String version) { this.version = version; }

    public LocalDateTime getUploadTimestamp() { return uploadTimestamp; }
    public void setUploadTimestamp(LocalDateTime uploadTimestamp) { this.uploadTimestamp = uploadTimestamp; }

    public String getMonth() { return month; }
    public void setMonth(String month) { this.month = month; }

    public String getChannel() { return channel; }
    public void setChannel(String channel) { this.channel = channel; }
}
