package com.sinker.app.dto.forecast;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public class CreatePeriodRequest {

    @NotBlank
    @Size(max = 50)
    private String name;

    @NotBlank
    private String startMonth;

    @NotBlank
    private String endMonth;

    /** ISO 字串，格式 YYYY-MM-DDTHH:mm */
    @NotBlank
    private String autoCloseAt;

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getStartMonth() { return startMonth; }
    public void setStartMonth(String startMonth) { this.startMonth = startMonth; }

    public String getEndMonth() { return endMonth; }
    public void setEndMonth(String endMonth) { this.endMonth = endMonth; }

    public String getAutoCloseAt() { return autoCloseAt; }
    public void setAutoCloseAt(String autoCloseAt) { this.autoCloseAt = autoCloseAt; }
}
