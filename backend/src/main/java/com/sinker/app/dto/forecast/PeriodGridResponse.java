package com.sinker.app.dto.forecast;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.math.BigDecimal;
import java.util.List;

/** 檔期資料表格：品項 × 期間各月 */
public class PeriodGridResponse {

    private String label;
    private List<String> months;
    private List<Row> rows;

    public PeriodGridResponse(String label, List<String> months, List<Row> rows) {
        this.label = label;
        this.months = months;
        this.rows = rows;
    }

    public String getLabel() { return label; }
    public List<String> getMonths() { return months; }
    public List<Row> getRows() { return rows; }

    public static class Row {
        @JsonProperty("product_code")
        private final String productCode;
        @JsonProperty("product_name")
        private final String productName;
        private final List<Cell> cells;
        private final BigDecimal total;

        public Row(String productCode, String productName, List<Cell> cells, BigDecimal total) {
            this.productCode = productCode;
            this.productName = productName;
            this.cells = cells;
            this.total = total;
        }

        public String getProductCode() { return productCode; }
        public String getProductName() { return productName; }
        public List<Cell> getCells() { return cells; }
        public BigDecimal getTotal() { return total; }
    }

    /** 該月無此品號時 id、quantity、remark 皆為 null */
    public static class Cell {
        private final String month;
        private final Integer id;
        private final BigDecimal quantity;
        private final String remark;

        public Cell(String month, Integer id, BigDecimal quantity, String remark) {
            this.month = month;
            this.id = id;
            this.quantity = quantity;
            this.remark = remark;
        }

        public String getMonth() { return month; }
        public Integer getId() { return id; }
        public BigDecimal getQuantity() { return quantity; }
        public String getRemark() { return remark; }
    }
}
