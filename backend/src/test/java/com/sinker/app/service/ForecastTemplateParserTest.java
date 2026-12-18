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
    void parse_remarkOver200_rejectedWithRowNumber() throws Exception {
        var ok = xlsx(List.of(HEADER_4, row("A1", "品A", "1", "備".repeat(200))));
        assertEquals("備".repeat(200), parser.parse(ok, FOUR).get(0).values().get(0).remark());

        var file = xlsx(List.of(HEADER_4, row("A1", "品A", "1", "", "1", "備".repeat(201))));
        ExcelParseException ex = assertThrows(ExcelParseException.class, () -> parser.parse(file, FOUR));
        assertEquals("第 2 列 2026/12 備註超過 200 字", ex.getMessage());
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

    /** 建立只含表頭與一列資料的 xlsx，資料格由呼叫端填入（用來測數值格）。 */
    private static MockMultipartFile xlsxWithDataRow(java.util.function.Consumer<Row> fill) throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("s");
            Row h = sheet.createRow(0);
            for (int j = 0; j < HEADER_4.length; j++) h.createCell(j).setCellValue(HEADER_4[j]);
            fill.accept(sheet.createRow(1));
            wb.write(out);
            return new MockMultipartFile("file", "t.xlsx",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", out.toByteArray());
        }
    }

    @Test
    void parse_numericQuantityCells_readRawValueIgnoringCellFormat() throws Exception {
        var file = xlsxWithDataRow(r -> {
            var wb = r.getSheet().getWorkbook();
            var style = wb.createCellStyle();
            style.setDataFormat(wb.createDataFormat().getFormat("0"));
            r.createCell(0).setCellValue("A1");
            r.createCell(1).setCellValue("品A");
            r.createCell(2).setCellValue(400.0);
            r.getCell(2).setCellStyle(style);
            r.createCell(4).setCellValue(2.5);
            r.getCell(4).setCellStyle(style);
        });
        List<TemplateRow> rows = parser.parse(file, FOUR);
        assertEquals(0, new BigDecimal("400").compareTo(rows.get(0).values().get(0).quantity()));
        assertEquals(0, new BigDecimal("2.5").compareTo(rows.get(0).values().get(1).quantity()));
    }

    @Test
    void parse_numericProductCode_noTrailingDotZero() throws Exception {
        var file = xlsxWithDataRow(r -> {
            r.createCell(0).setCellValue(121002.0);
            r.createCell(1).setCellValue("品A");
            r.createCell(2).setCellValue(1.0);
        });
        assertEquals("121002", parser.parse(file, FOUR).get(0).productCode());
    }

    @Test
    void parse_csv_sameRules() {
        String text = "\uFEFF品號,品名,2026/11 箱數,2026/11 備註,2026/12 箱數,2026/12 備註,"
                + "2027/01 箱數,2027/01 備註,2027/02 箱數,2027/02 備註,合計箱數\n"
                + "121AR002,\"蒟蒻,荔枝\",400,,500,\"12月,替換\",900,,200,,2000\n";
        List<TemplateRow> rows = parser.parse(csv(text), FOUR);
        assertEquals(1, rows.size());
        assertEquals("蒟蒻,荔枝", rows.get(0).productName());
        assertEquals(2, rows.get(0).rowNumber());
        assertEquals("12月,替換", rows.get(0).values().get(1).remark());
        assertEquals(0, new BigDecimal("900").compareTo(rows.get(0).values().get(2).quantity()));
    }

    @Test
    void parse_csv_doubledQuoteInsideQuotedFieldIsOneQuote() {
        // Excel 另存 CSV 時，欄位內的雙引號以 "" 表示
        String text = "品號,品名,2026/11 箱數,2026/11 備註,2026/12 箱數,2026/12 備註,"
                + "2027/01 箱數,2027/01 備註,2027/02 箱數,2027/02 備註,合計箱數\n"
                + "A1,品A,1,\"加碼\"\"年貨\"\"檔\",0,,0,,0,,1\n";
        List<TemplateRow> rows = parser.parse(csv(text), FOUR);
        assertEquals("加碼\"年貨\"檔", rows.get(0).values().get(0).remark());
    }

    @Test
    void parse_remarkLineBreaks_becomeSemicolons() throws Exception {
        var x = xlsx(List.of(HEADER_4, row("A1", "品A", "1", "第一行\n第二行\r\n第三行")));
        assertEquals("第一行;第二行;第三行", parser.parse(x, FOUR).get(0).values().get(0).remark());

        // CSV 引號內換行不拆列，後面欄位照常讀取
        String text = "品號,品名,2026/11 箱數,2026/11 備註,2026/12 箱數,2026/12 備註,"
                + "2027/01 箱數,2027/01 備註,2027/02 箱數,2027/02 備註,合計箱數\n"
                + "A1,品A,1,\"第一行\r\n第二行\",5,,0,,0,,6\n"
                + "A2,品B,2,,0,,0,,0,,2\n";
        List<TemplateRow> rows = parser.parse(csv(text), FOUR);
        assertEquals(2, rows.size());
        assertEquals("第一行;第二行", rows.get(0).values().get(0).remark());
        assertEquals(0, new BigDecimal("5").compareTo(rows.get(0).values().get(1).quantity()));
        assertEquals("A2", rows.get(1).productCode());
    }
}
