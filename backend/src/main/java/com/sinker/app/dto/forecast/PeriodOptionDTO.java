package com.sinker.app.dto.forecast;

import java.util.List;

/** 預估期間選項：ref 為 M:YYYYMM 或 P:{id}，kind 為 MONTH / PERIOD */
public record PeriodOptionDTO(String ref, String label, String kind, List<String> months) {
}
