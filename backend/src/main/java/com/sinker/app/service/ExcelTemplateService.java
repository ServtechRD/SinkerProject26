package com.sinker.app.service;

import com.sinker.app.dto.forecast.PeriodGridResponse;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellReference;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

/** v4 R2 共用範本：依預估期間帶入月份，並預填該通路既有業務資料 */
@Service
public class ExcelTemplateService {

    private static final int GROUPS = 4;
    private static final int TOTAL_COL = 2 + 2 * GROUPS;

    /** 檔名：前綴 + 通路 + 期間標籤（去除符號，只留文字與數字） */
    public static String filename(String prefix, String channel, String label) {
        String safeChannel = channel != null ? channel.replaceAll("[^\\p{L}\\p{N}]", "") : "";
        return prefix + (safeChannel.isEmpty() ? "channel" : safeChannel) + "_"
                + label.replaceAll("[^\\p{L}\\p{N}]", "") + ".xlsx";
    }

    public byte[] generateTemplate(String channel, ForecastPeriodResolver.Resolved period,
                                   PeriodGridResponse prefill) {
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("銷售預測");
            CellStyle headerStyle = style(workbook, true, false);
            CellStyle greyHeaderStyle = style(workbook, true, true);
            CellStyle greyBodyStyle = style(workbook, false, true);
            List<String> months = period.months();

            sheet.createRow(0).createCell(0).setCellValue("通路：" + channel);
            sheet.createRow(1).createCell(0).setCellValue("預估期間：" + period.label());

            Row header = sheet.createRow(2);
            put(header, 0, "品號", headerStyle);
            put(header, 1, "品名", headerStyle);
            for (int g = 0; g < GROUPS; g++) {
                boolean used = g < months.size();
                // 不適用組表頭為「（不適用）箱數」，月份組為「YYYY/MM 箱數」（有空格）
                String prefix = used ? slash(months.get(g)) + " " : "（不適用）";
                CellStyle st = used ? headerStyle : greyHeaderStyle;
                put(header, 2 + 2 * g, prefix + "箱數", st);
                put(header, 3 + 2 * g, prefix + "備註", st);
            }
            put(header, TOTAL_COL, "合計箱數", headerStyle);

            int r = 3;
            for (PeriodGridResponse.Row item : prefill.getRows()) {
                Row row = sheet.createRow(r++);
                row.createCell(0).setCellValue(item.getProductCode());
                row.createCell(1).setCellValue(item.getProductName() == null ? "" : item.getProductName());
                for (int g = 0; g < GROUPS; g++) {
                    if (g >= months.size()) {
                        row.createCell(2 + 2 * g).setCellStyle(greyBodyStyle);
                        row.createCell(3 + 2 * g).setCellStyle(greyBodyStyle);
                        continue;
                    }
                    PeriodGridResponse.Cell cell = item.getCells().get(g);
                    if (cell.getQuantity() != null) {
                        row.createCell(2 + 2 * g).setCellValue(cell.getQuantity().doubleValue());
                    }
                    if (cell.getRemark() != null && !cell.getRemark().isEmpty()) {
                        row.createCell(3 + 2 * g).setCellValue(cell.getRemark());
                    }
                }
                // 合計為公式：只加總期間內各月的箱數欄，業務改箱數後自動更新
                StringBuilder sum = new StringBuilder("SUM(");
                for (int g = 0; g < months.size(); g++) {
                    if (g > 0) sum.append(',');
                    sum.append(CellReference.convertNumToColString(2 + 2 * g)).append(r);
                }
                row.createCell(TOTAL_COL).setCellFormula(sum.append(')').toString());
            }

            for (int i = 0; i <= TOTAL_COL; i++) {
                sheet.setColumnWidth(i, (i < 2 ? 18 : i % 2 == 0 ? 14 : 20) * 256);
            }
            sheet.createFreezePane(0, 3);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            workbook.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new RuntimeException("Failed to generate Excel template", e);
        }
    }

    private static void put(Row row, int col, String value, CellStyle style) {
        Cell cell = row.createCell(col);
        cell.setCellValue(value);
        cell.setCellStyle(style);
    }

    /** 202611 -> 2026/11 */
    private static String slash(String yyyymm) {
        return yyyymm.substring(0, 4) + "/" + yyyymm.substring(4);
    }

    private static CellStyle style(Workbook workbook, boolean header, boolean grey) {
        CellStyle style = workbook.createCellStyle();
        if (header) {
            Font font = workbook.createFont();
            font.setBold(true);
            style.setFont(font);
            style.setAlignment(HorizontalAlignment.CENTER);
            style.setBorderBottom(BorderStyle.THIN);
            style.setBorderTop(BorderStyle.THIN);
            style.setBorderLeft(BorderStyle.THIN);
            style.setBorderRight(BorderStyle.THIN);
        }
        // 不適用組（表頭與資料列）灰底；一般表頭淺黃底，兩者可區分
        if (grey || header) {
            style.setFillForegroundColor(grey ? IndexedColors.GREY_25_PERCENT.getIndex()
                    : IndexedColors.LEMON_CHIFFON.getIndex());
            style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        }
        return style;
    }
}
