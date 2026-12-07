package com.sinker.app.dto.forecast;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

public class UpdateForecastRequest {

    @NotNull(message = "quantity is required")
    @DecimalMin(value = "0", message = "quantity must be >= 0")
    private BigDecimal quantity;

    @Size(max = 200, message = "remark must be at most 200 characters")
    private String remark;

    public String getRemark() { return remark; }
    public void setRemark(String remark) { this.remark = remark; }

    public BigDecimal getQuantity() { return quantity; }
    public void setQuantity(BigDecimal quantity) { this.quantity = quantity; }
}
