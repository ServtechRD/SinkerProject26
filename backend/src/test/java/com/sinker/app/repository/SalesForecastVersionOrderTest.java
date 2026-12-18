package com.sinker.app.repository;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class SalesForecastVersionOrderTest {

    @Test
    void formVersionsByNumberDesc_thenBusinessVersionsByStringDesc() {
        List<String> versions = new ArrayList<>(List.of(
                "2026/12/01 10:00:00(全聯)", "form_v9", "form_v10", "form_v2",
                "2026/12/05 09:00:00(經銷)"));
        versions.sort(SalesForecastRepository.VERSION_NEWEST_FIRST);
        assertEquals(List.of("form_v10", "form_v9", "form_v2",
                "2026/12/05 09:00:00(經銷)", "2026/12/01 10:00:00(全聯)"), versions);
    }
}
