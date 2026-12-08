package com.sinker.app.service;

import com.sinker.app.dto.forecast.PeriodGridResponse;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ExcelTemplateServiceTest {

    private static final String LABEL = "[檔期] 2027 CNY（2026/11–2027/02）";
    private static final List<String> FOUR = List.of("202611", "202612", "202701", "202702");

    private ExcelTemplateService service;

    @BeforeEach
    void setUp() {
        service = new ExcelTemplateService();
    }

    private static ForecastPeriodResolver.Resolved period(String label, List<String> months) {
        return new ForecastPeriodResolver.Resolved("P:1", label, months);
    }

    private static PeriodGridResponse emptyGrid(List<String> months) {
        return new PeriodGridResponse("x", months, List.of());
    }

    private static String str(Row row, int col) {
        Cell c = row.getCell(col);
        return c == null ? null : c.getStringCellValue();
    }

    @Test
    void period4Months_hasTitleRowsAndExactHeaders() throws IOException {
        byte[] bytes = service.generateTemplate("全聯", period(LABEL, FOUR), emptyGrid(FOUR));
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            Sheet s = wb.getSheetAt(0);
            assertEquals("通路：全聯", str(s.getRow(0), 0));
            assertEquals("預估期間：" + LABEL, str(s.getRow(1), 0));
            Row h = s.getRow(2);
            List<String> expected = List.of("品號", "品名",
                    "2026/11 箱數", "2026/11 備註", "2026/12 箱數", "2026/12 備註",
                    "2027/01 箱數", "2027/01 備註", "2027/02 箱數", "2027/02 備註", "合計箱數");
            for (int i = 0; i < expected.size(); i++) {
                assertEquals(expected.get(i), str(h, i), "表頭第 " + (i + 1) + " 欄");
            }
            assertEquals(11, h.getLastCellNum());
        }
    }

    @Test
    void singleMonth_unusedGroupsAreGreyAndLabelled() throws IOException {
        List<String> one = List.of("202611");
        PeriodGridResponse grid = new PeriodGridResponse("x", one, List.of(
                new PeriodGridResponse.Row("P1", "品一",
                        List.of(new PeriodGridResponse.Cell("202611", 1, new BigDecimal("5"), null)),
                        new BigDecimal("5"))));
        byte[] bytes = service.generateTemplate("全聯", period("2026-11（單月）", one), grid);
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            Sheet s = wb.getSheetAt(0);
            Row h = s.getRow(2);
            assertEquals("2026/11 箱數", str(h, 2));
            for (int col = 4; col <= 9; col += 2) {
                assertEquals("（不適用）箱數", str(h, col));
                assertEquals("（不適用）備註", str(h, col + 1));
            }
            // 表頭與資料列的不適用欄皆為灰底
            for (int r = 2; r <= 3; r++) {
                for (int col = 4; col <= 9; col++) {
                    Cell c = s.getRow(r).getCell(col);
                    assertNotNull(c, "r" + r + " c" + col);
                    assertEquals(FillPatternType.SOLID_FOREGROUND, c.getCellStyle().getFillPattern());
                }
            }
            // 適用欄（資料列第 3 欄）不是灰底
            assertNotEquals(FillPatternType.SOLID_FOREGROUND,
                    s.getRow(3).getCell(2).getCellStyle().getFillPattern());
        }
    }

    @Test
    void prefill_writesQuantityRemarkAndTotal_andParserRoundTrips() throws IOException {
        PeriodGridResponse grid = new PeriodGridResponse("x", FOUR, List.of(
                new PeriodGridResponse.Row("P1", "品一", List.of(
                        new PeriodGridResponse.Cell("202611", 1, new BigDecimal("100"), null),
                        new PeriodGridResponse.Cell("202612", 2, new BigDecimal("500"), "12月替換新品"),
                        new PeriodGridResponse.Cell("202701", null, null, null),
                        new PeriodGridResponse.Cell("202702", 4, new BigDecimal("20.5"), null)),
                        new BigDecimal("620.5"))));
        byte[] bytes = service.generateTemplate("全聯", period(LABEL, FOUR), grid);

        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            Row r = wb.getSheetAt(0).getRow(3);
            assertEquals("P1", str(r, 0));
            assertEquals("品一", str(r, 1));
            assertEquals(100.0, r.getCell(2).getNumericCellValue());
            assertEquals(500.0, r.getCell(4).getNumericCellValue());
            assertEquals("12月替換新品", str(r, 5));
            // 合計為公式，範圍只含期間內 4 個月的箱數欄（第 4 列）
            assertEquals(CellType.FORMULA, r.getCell(10).getCellType());
            assertEquals("SUM(C4,E4,G4,I4)", r.getCell(10).getCellFormula());
        }

        // 往返：產生的範本必須能被 Task 2 的解析器原樣讀回
        var file = new MockMultipartFile("file", "t.xlsx", "application/octet-stream", bytes);
        var rows = new ForecastTemplateParser().parse(file, FOUR);
        assertEquals(1, rows.size());
        assertEquals("P1", rows.get(0).productCode());
        assertEquals(0, new BigDecimal("500").compareTo(rows.get(0).values().get(1).quantity()));
        assertEquals("12月替換新品", rows.get(0).values().get(1).remark());
        assertEquals(0, BigDecimal.ZERO.compareTo(rows.get(0).values().get(2).quantity()));
        assertEquals(0, new BigDecimal("20.5").compareTo(rows.get(0).values().get(3).quantity()));
    }

    @Test
    void filename_stripsSymbolsFromLabel() {
        assertEquals("銷售預估量上傳範本_全聯_檔期2027CNY202611202702.xlsx",
                ExcelTemplateService.filename("銷售預估量上傳範本_", "全聯", LABEL));
        // 通路中的 / \ " 換行等符號一律去除
        assertEquals("禮品銷售預估量上傳範本_abcde_202611單月.xlsx",
                ExcelTemplateService.filename("禮品銷售預估量上傳範本_", "a/b\\c\"d\ne", "2026-11（單月）"));
    }

    @Test
    void singleMonth_roundTripAndFormula() throws IOException {
        List<String> one = List.of("202611");
        PeriodGridResponse grid = new PeriodGridResponse("x", one, List.of(
                new PeriodGridResponse.Row("P1", "品一",
                        List.of(new PeriodGridResponse.Cell("202611", 1, new BigDecimal("7"), "備註一")),
                        new BigDecimal("7"))));
        byte[] bytes = service.generateTemplate("全聯", period("2026-11（單月）", one), grid);
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            assertEquals("SUM(C4)", wb.getSheetAt(0).getRow(3).getCell(10).getCellFormula());
        }
        var file = new MockMultipartFile("file", "t.xlsx", "application/octet-stream", bytes);
        var rows = new ForecastTemplateParser().parse(file, one);
        assertEquals(1, rows.size());
        assertEquals(0, new BigDecimal("7").compareTo(rows.get(0).values().get(0).quantity()));
        assertEquals("備註一", rows.get(0).values().get(0).remark());
    }
}
