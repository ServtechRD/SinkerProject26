package com.sinker.app.dto.forecast;

import java.time.LocalDateTime;
import java.util.List;

/** 表單明細：月份狀態、各通路上傳／補登／生管修正狀態；period 僅檔期明細有值（單月為 null） */
public record FormDetailResponse(ConfigResponse config, String closeType, List<ChannelStatus> channels,
                                 PeriodResponse period) {

    public record ChannelStatus(String channel, LocalDateTime salesLastUploadAt, LocalDateTime giftLastUploadAt,
                                ActiveWindow activeWindow, int correctionCount) {
    }

    public record ActiveWindow(Integer id, LocalDateTime expiresAt, String reason) {
    }
}
