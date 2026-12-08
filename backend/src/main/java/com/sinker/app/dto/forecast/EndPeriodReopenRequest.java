package com.sinker.app.dto.forecast;

import jakarta.validation.constraints.NotBlank;

/** 檔期提前結束某通路的補登 */
public class EndPeriodReopenRequest {

    @NotBlank(message = "channel is required")
    private String channel;

    public String getChannel() { return channel; }
    public void setChannel(String channel) { this.channel = channel; }
}
