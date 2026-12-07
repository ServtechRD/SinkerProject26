package com.sinker.app.dto.forecast;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;

public class IntegrationRowDTO {

    private String warehouseLocation;
    private String category;
    private String spec;
    private String productName;
    private String productCode;

    /** 各通路數量，鍵依設定檔 app.channels 順序 */
    private Map<String, BigDecimal> channelQuantities = new LinkedHashMap<>();

    private BigDecimal originalSubtotal = BigDecimal.ZERO;
    private BigDecimal difference = BigDecimal.ZERO;
    private String remarks;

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

    public Map<String, BigDecimal> getChannelQuantities() { return channelQuantities; }
    public void setChannelQuantities(Map<String, BigDecimal> channelQuantities) { this.channelQuantities = channelQuantities; }

    public BigDecimal getOriginalSubtotal() { return originalSubtotal; }
    public void setOriginalSubtotal(BigDecimal originalSubtotal) { this.originalSubtotal = originalSubtotal; }

    public BigDecimal getDifference() { return difference; }
    public void setDifference(BigDecimal difference) { this.difference = difference; }

    public String getRemarks() { return remarks; }
    public void setRemarks(String remarks) { this.remarks = remarks; }
}
