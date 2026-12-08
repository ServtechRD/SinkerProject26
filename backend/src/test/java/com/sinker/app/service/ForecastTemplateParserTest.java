package com.sinker.app.service;

import com.sinker.app.exception.ExcelParseException;
import com.sinker.app.service.ForecastTemplateParser.TemplateRow;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ForecastTemplateParserTest {

    private static final String NEW_TEMPLATE_MSG = "請使用新版範本（可從「下載上傳範本」取得）";

    private final ForecastTemplateParser parser = new ForecastTemplateParser();

    private static final String[] HEADER_4 = {"品號", "品名",
            "2026/11 箱數", "2026/11 備註", "2026/12 箱數", "2026/12 備註",
            "2027/01 箱數", "2027/01 備註", "2027/02 箱數", "2027/02 備註", "合計箱數"};

    private static MockMultipartFile xlsx(List<String[]> rows) throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("s");
            for (int i = 0; i < rows.size(); i++) {
                Row row = sheet.createRow(i);
                String[] cells = rows.get(i);
                for (int j = 0; j < cells.length; j++) {
                    if (cells[j] != null) row.createCell(j).setCellValue(cells[j]);
                }
            }
            wb.write(out);
            return new MockMultipartFile("file", "t.xlsx",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", out.toByteArray());
        }
    }

    private static MockMultipartFile csv(String text) {
        return new MockMultipartFile("file", "t.csv", "text/csv", text.getBytes(StandardCharsets.UTF_8));
    }

    private static String[] row(String... cells) {
        return cells;
    }

    private static final List<String> FOUR = List.of("202611", "202612", "202701", "202702");

    @Test
    void parse_periodFourMonths() throws Exception {
        var file = xlsx(List.of(HEADER_4,
                row("121AR002", "蒟蒻椰果-荔枝", "400", "", "500", "12月替換新品", "900", "年貨大街加碼", "200", "", "2000")));
        List<TemplateRow> rows = parser.parse(file, FOUR);
        assertEquals(1, rows.size());
        TemplateRow r = rows.get(0);
        assertEquals("121AR002", r.productCode());
        assertEquals("蒟蒻椰果-荔枝", r.productName());
        assertEquals(2, r.rowNumber());
        assertEquals(4, r.values().size());
        assertEquals("202612", r.values().get(1).month());
        assertEquals(0, new BigDecimal("500").compareTo(r.values().get(1).quantity()));
        assertEquals("12月替換新品", r.values().get(1).remark());
        assertTrue(r.values().get(0).remark() == null || r.values().get(0).remark().isBlank());
    }

    @Test
    void parse_singleMonth_ignoresNotApplicableGroups() throws Exception {
        String[] header = {"品號", "品名", "2027/03 箱數", "2027/03 備註",
                "（不適用）箱數", "（不適用）備註", "（不適用）箱數", "（不適用）備註",
                "（不適用）箱數", "（不適用）備註", "合計箱數"};
        var file = xlsx(List.of(header,
                row("A1", "品A", "10", "", "99", "x", "98", "y", "97", "z", "10")));
        List<TemplateRow> rows = parser.parse(file, List.of("202703"));
        assertEquals(1, rows.get(0).values().size());
        assertEquals("202703", rows.get(0).values().get(0).month());
    }

    @Test
    void parse_headerAfterTitleRows() throws Exception {
        var file = xlsx(List.of(
                row("通路：全聯"),
                row("預估期間：[檔期] 年貨（2026/11–2027/02）"),
                HEADER_4,
                row("A1", "品A", "1", "", "2", "", "3", "", "4", "", "10")));
        List<TemplateRow> rows = parser.parse(file, FOUR);
        assertEquals(1, rows.size());
        assertEquals(4, rows.get(0).rowNumber());
    }

    @Test
    void parse_oldSevenColumnTemplate_rejected() throws Exception {
        var file = xlsx(List.of(
                row("中類名稱", "貨品規格", "品號", "品名", "庫位", "箱數小計", "備註"),
                row("c", "s", "A1", "品A", "L", "1", "")));
        ExcelParseException ex = assertThrows(ExcelParseException.class, () -> parser.parse(file, FOUR));
        assertEquals(NEW_TEMPLATE_MSG, ex.getMessage());
    }

    @Test
    void parse_monthMismatch_rejected() throws Exception {
        String[] header = {"品號", "品名", "2026/12 箱數", "2026/12 備註", "2027/01 箱數", "2027/01 備註",
                "（不適用）箱數", "（不適用）備註", "（不適用）箱數", "（不適用）備註", "合計箱數"};
        var file = xlsx(List.of(header, row("A1", "品A", "1", "", "2")));
        ExcelParseException ex = assertThrows(ExcelParseException.class,
                () -> parser.parse(file, List.of("202611", "202612")));
        assertEquals("範本月份與所選預估期間不符", ex.getMessage());
    }

    @Test
    void parse_blankQuantityIsZero_blankProductSkipped() throws Exception {
        var file = xlsx(List.of(HEADER_4,
                row("A1", "品A", "", "", "5"),
                row("", "無品號", "9", "", "9"),
                row("  ", "空白品號", "9")));
        List<TemplateRow> rows = parser.parse(file, FOUR);
        assertEquals(1, rows.size());
        assertEquals(0, BigDecimal.ZERO.compareTo(rows.get(0).values().get(0).quantity()));
        assertEquals(0, BigDecimal.ZERO.compareTo(rows.get(0).values().get(3).quantity()));
        assertEquals(0, new BigDecimal("5").compareTo(rows.get(0).values().get(1).quantity()));
    }

    @Test
    void parse_negative_rejectedWithRowNumber() throws Exception {
        var file = xlsx(List.of(HEADER_4,
                row("A1", "品A", "1", "", "1"),
                row("A2", "品B", "1", "", "1"),
                row("A3", "品C", "1", "", "-1")));
        ExcelParseException ex = assertThrows(ExcelParseException.class, () -> parser.parse(file, FOUR));
        assertEquals("第 4 列 2026/12 箱數不可為負數", ex.getMessage());
    }

    @Test
    void parse_nonNumeric_rejected() throws Exception {
        var file = xlsx(List.of(HEADER_4, row("A1", "品A", "abc")));
        ExcelParseException ex = assertThrows(ExcelParseException.class, () -> parser.parse(file, FOUR));
        assertEquals("第 2 列 2026/11 箱數格式錯誤", ex.getMessage());
    }

    @Test
    void parse_unsupportedExtension_rejected() {
        var file = new MockMultipartFile("file", "t.txt", "text/plain", "x".getBytes(StandardCharsets.UTF_8));
        ExcelParseException ex = assertThrows(ExcelParseException.class, () -> parser.parse(file, FOUR));
        assertEquals("僅支援 .xlsx 或 .csv 檔案", ex.getMessage());
    }

    @Test
    void parse_csv_sameRules() {
        String text = "﻿品號,品名,2026/11 箱數,2026/11 備註,2026/12 箱數,2026/12 備註,"
                + "2027/01 箱數,2027/01 備註,2027/02 箱數,2027/02 備註,合計箱數\n"
                + "121AR002,\"蒟蒻,荔枝\",400,,500,\"12月,替換\",900,,200,,2000\n";
        List<TemplateRow> rows = parser.parse(csv(text), FOUR);
        assertEquals(1, rows.size());
        assertEquals("蒟蒻,荔枝", rows.get(0).productName());
        assertEquals(2, rows.get(0).rowNumber());
        assertEquals("12月,替換", rows.get(0).values().get(1).remark());
        assertEquals(0, new BigDecimal("900").compareTo(rows.get(0).values().get(2).quantity()));
    }
}
