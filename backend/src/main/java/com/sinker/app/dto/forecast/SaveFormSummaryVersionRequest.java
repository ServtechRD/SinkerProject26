package com.sinker.app.dto.forecast;

import com.fasterxml.jackson.annotation.JsonProperty;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * 儲存新版本請求：修改原因（選填）+ 各列各通路數量
 */
public class SaveFormSummaryVersionRequest {

    /** 修改原因，選填（v4），儲存新版本時一併寫入異動紀錄 */
    @JsonProperty("change_reason")
    private String changeReason;

    @Valid
    @NotNull(message = "rows is required")
    @JsonProperty("rows")
    private List<FormSummaryRowEditDTO> rows;

    public String getChangeReason() { return changeReason; }
    public void setChangeReason(String changeReason) { this.changeReason = changeReason; }

    public List<FormSummaryRowEditDTO> getRows() { return rows; }
    public void setRows(List<FormSummaryRowEditDTO> rows) { this.rows = rows; }

    /**
     * 一列編輯：productKey 識別列，channel_quantities 為各通路數量（順序同 channel_order）
     */
    public static class FormSummaryRowEditDTO {
        @JsonProperty("warehouse_location")
        private String warehouseLocation;
        @JsonProperty("category")
        private String category;
        @JsonProperty("spec")
        private String spec;
        @JsonProperty("product_name")
        private String productName;
        @JsonProperty("product_code")
        private String productCode;
        /** 生管備註（修改原因）：此品號於新版本的每列備註，最多 200 字 */
        @Size(max = 200, message = "planner_remark must be at most 200 characters")
        @JsonProperty("planner_remark")
        private String plannerRemark;
        @JsonProperty("channel_quantities")
        private List<java.math.BigDecimal> channelQuantities;

        public String getWarehouseLocation() { return warehouseLocation; }
        public void setWarehouseLocation(String warehouseLocation) { this.warehouseLocation = warehouseLocation; }
        public String getCategory() { return category; }
        public void setCategory(String category) { this.category = category; }
        public String getSpec() { return spec; }
        public void setSpec(String spec) { this.spec = spec; }
        public String getProductName() { return productName; }
        public void setProductName(String productName) { this.productName = productName; }
        public String getProductCode() { return productCode; }
        public void setProductCode(String productCode) { this.productCode = productCode; }
        public String getPlannerRemark() { return plannerRemark; }
        public void setPlannerRemark(String plannerRemark) { this.plannerRemark = plannerRemark; }
        public List<java.math.BigDecimal> getChannelQuantities() { return channelQuantities; }
        public void setChannelQuantities(List<java.math.BigDecimal> channelQuantities) { this.channelQuantities = channelQuantities; }
    }
}
