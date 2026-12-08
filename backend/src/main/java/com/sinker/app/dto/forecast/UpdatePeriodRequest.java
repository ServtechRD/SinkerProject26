package com.sinker.app.dto.forecast;

import jakarta.validation.constraints.Size;

public class UpdatePeriodRequest {

    @Size(max = 50)
    private String name;
    private String autoCloseAt;
    private Boolean isClosed;

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getAutoCloseAt() { return autoCloseAt; }
    public void setAutoCloseAt(String autoCloseAt) { this.autoCloseAt = autoCloseAt; }

    public Boolean getIsClosed() { return isClosed; }
    public void setIsClosed(Boolean isClosed) { this.isClosed = isClosed; }
}
