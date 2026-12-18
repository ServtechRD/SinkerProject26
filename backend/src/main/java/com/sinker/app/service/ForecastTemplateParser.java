package com.sinker.app.service;

import com.sinker.app.exception.ExcelParseException;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * v4 R2 共用範本解析：品號、品名＋4 組（箱數、備註）＋合計；表頭以 A 欄「品號」定位。
 */
@Component
public class ForecastTemplateParser {

    public record MonthValue(String month, BigDecimal quantity, String remark) {}

    public record TemplateRow(int rowNumber, String productCode, String productName, List<MonthValue> values) {}

    private static final int COLS = 11;
    private static final int GROUPS = 4;
    private static final int MAX_REMARK = 200;
    private static final String NEW_TEMPLATE_MSG = "請使用新版範本（可從「下載上傳範本」取得）";

    public List<TemplateRow> parse(MultipartFile file, List<String> months) {
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase();
        List<String[]> lines;
        if (name.endsWith(".xlsx")) {
            lines = readXlsx(file);
        } else if (name.endsWith(".csv")) {
            lines = readCsv(file);
        } else {
            throw new ExcelParseException("僅支援 .xlsx 或 .csv 檔案");
        }

        // 以第一個含「品號」的列為表頭
        int headerIdx = -1;
        for (int i = 0; i < lines.size() && headerIdx < 0; i++) {
            for (String c : lines.get(i)) {
                if ("品號".equals(c)) {
                    headerIdx = i;
                    break;
                }
            }
        }
        if (headerIdx < 0) {
            throw new ExcelParseException(NEW_TEMPLATE_MSG);
        }
        validateHeader(lines.get(headerIdx), months);

        List<TemplateRow> result = new ArrayList<>();
        for (int i = headerIdx + 1; i < lines.size(); i++) {
            String[] cells = lines.get(i);
            String code = cells[0];
            if (code.isEmpty()) continue;
            int rowNumber = i + 1;
            List<MonthValue> values = new ArrayList<>();
            for (int g = 0; g < months.size(); g++) {
                String month = months.get(g);
                // 儲存格內換行一律轉成分號，表格內單行顯示
                String remark = cells[3 + 2 * g].replaceAll("\\R", ";");
                // 與手動新增／編輯 API 的 @Size(max = 200) 一致
                if (remark.length() > MAX_REMARK) {
                    throw new ExcelParseException("第 " + rowNumber + " 列 " + slash(month) + " 備註超過 " + MAX_REMARK + " 字");
                }
                values.add(new MonthValue(month,
                        parseQuantity(cells[2 + 2 * g], rowNumber, month), remark));
            }
            result.add(new TemplateRow(rowNumber, code, cells[1], values));
        }
        return result;
    }

    private static void validateHeader(String[] h, List<String> months) {
        if (!"品號".equals(h[0]) || !"品名".equals(h[1]) || !"合計箱數".equals(h[COLS - 1])) {
            throw new ExcelParseException(NEW_TEMPLATE_MSG);
        }
        for (int g = 0; g < GROUPS; g++) {
            String qty = h[2 + 2 * g];
            String remark = h[3 + 2 * g];
            if (g < months.size()) {
                String label = slash(months.get(g));
                if (!qty.equals(label + " 箱數") || !remark.equals(label + " 備註")) {
                    throw new ExcelParseException("範本月份與所選預估期間不符");
                }
            } else if (!qty.equals("（不適用）箱數") || !remark.equals("（不適用）備註")) {
                throw new ExcelParseException("範本月份與所選預估期間不符");
            }
        }
    }

    private static BigDecimal parseQuantity(String raw, int rowNumber, String month) {
        if (raw.isEmpty()) return BigDecimal.ZERO;
        BigDecimal q;
        try {
            q = new BigDecimal(raw.replace(",", ""));
        } catch (NumberFormatException e) {
            throw new ExcelParseException("第 " + rowNumber + " 列 " + slash(month) + " 箱數格式錯誤");
        }
        if (q.signum() < 0) {
            throw new ExcelParseException("第 " + rowNumber + " 列 " + slash(month) + " 箱數不可為負數");
        }
        return q;
    }

    /** 202611 -> 2026/11 */
    private static String slash(String yyyymm) {
        return yyyymm.substring(0, 4) + "/" + yyyymm.substring(4);
    }

    private static List<String[]> readXlsx(MultipartFile file) {
        DataFormatter fmt = new DataFormatter();
        List<String[]> lines = new ArrayList<>();
        try (InputStream in = file.getInputStream(); Workbook wb = new XSSFWorkbook(in)) {
            Sheet sheet = wb.getSheetAt(0);
            for (int i = 0; i <= sheet.getLastRowNum(); i++) {
                Row row = sheet.getRow(i);
                String[] cells = new String[COLS];
                Arrays.fill(cells, "");
                if (row != null) {
                    for (int c = 0; c < COLS; c++) {
                        Cell cell = row.getCell(c);
                        if (cell == null) continue;
                        // 非公式數值格取原值，避免 DataFormatter 依格式進位或轉科學記號
                        if (cell.getCellType() == CellType.NUMERIC && !DateUtil.isCellDateFormatted(cell)) {
                            cells[c] = BigDecimal.valueOf(cell.getNumericCellValue())
                                    .stripTrailingZeros().toPlainString();
                        } else {
                            cells[c] = fmt.formatCellValue(cell).trim();
                        }
                    }
                }
                lines.add(cells);
            }
        } catch (IOException | RuntimeException e) {
            throw new ExcelParseException("無法讀取 Excel 檔案");
        }
        return lines;
    }

    private static List<String[]> readCsv(MultipartFile file) {
        List<String[]> lines = new ArrayList<>();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            boolean first = true;
            while ((line = reader.readLine()) != null) {
                if (first && line.startsWith("\uFEFF")) line = line.substring(1);
                first = false;
                // 引號數為奇數 = 引號內有換行，接下一行併成同一筆
                String next;
                while (line.chars().filter(ch -> ch == '"').count() % 2 == 1
                        && (next = reader.readLine()) != null) {
                    line = line + "\n" + next;
                }
                lines.add(padTrim(splitCsvLine(line)));
            }
        } catch (IOException e) {
            throw new ExcelParseException("無法讀取 CSV 檔案");
        }
        return lines;
    }

    private static String[] padTrim(List<String> parts) {
        String[] cells = new String[COLS];
        Arrays.fill(cells, "");
        for (int i = 0; i < COLS && i < parts.size(); i++) cells[i] = parts.get(i).trim();
        return cells;
    }

    // 以逗號分欄；雙引號包住的欄位內逗號不分欄；連續兩個雙引號（""）代表一個雙引號
    private static List<String> splitCsvLine(String line) {
        List<String> result = new ArrayList<>();
        boolean inQuotes = false;
        StringBuilder cell = new StringBuilder();
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"' && inQuotes && i + 1 < line.length() && line.charAt(i + 1) == '"') {
                cell.append('"');
                i++;
            } else if (c == '"') {
                inQuotes = !inQuotes;
            } else if (c == ',' && !inQuotes) {
                result.add(cell.toString());
                cell = new StringBuilder();
            } else {
                cell.append(c);
            }
        }
        result.add(cell.toString());
        return result;
    }
}
