package com.sinker.app.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "sales_forecast")
public class SalesForecast implements RemarkTarget {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(nullable = false, length = 7)
    private String month;

    @Column(nullable = false, length = 50)
    private String channel;

    @Column(length = 100)
    private String category;

    @Column(length = 200)
    private String spec;

    @Column(name = "product_code", nullable = false, length = 50)
    private String productCode;

    @Column(name = "product_name", length = 200)
    private String productName;

    @Column(name = "warehouse_location", length = 50)
    private String warehouseLocation;

    @Column(nullable = false, precision = 10, scale = 2)
    private BigDecimal quantity;

    @Column(length = 65535)
    private String remark;

    /** 備註填寫人（users.id）；備註空白時為 null */
    @Column(name = "remark_by")
    private Long remarkBy;

    /** 備註填寫時間（台灣時間）；備註空白時為 null */
    @Column(name = "remark_at")
    private LocalDateTime remarkAt;

    @Column(nullable = false, length = 100)
    private String version;

    @Column(name = "form_version_no")
    private Integer formVersionNo;

    @Column(name = "is_modified", nullable = false)
    private Boolean isModified = false;

    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    public Integer getId() { return id; }
    public void setId(Integer id) { this.id = id; }

    public String getMonth() { return month; }
    public void setMonth(String month) { this.month = month; }

    public String getChannel() { return channel; }
    public void setChannel(String channel) { this.channel = channel; }

    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }

    public String getSpec() { return spec; }
    public void setSpec(String spec) { this.spec = spec; }

    public String getProductCode() { return productCode; }
    public void setProductCode(String productCode) { this.productCode = productCode; }

    public String getProductName() { return productName; }
    public void setProductName(String productName) { this.productName = productName; }

    public String getWarehouseLocation() { return warehouseLocation; }
    public void setWarehouseLocation(String warehouseLocation) { this.warehouseLocation = warehouseLocation; }

    public BigDecimal getQuantity() { return quantity; }
    public void setQuantity(BigDecimal quantity) { this.quantity = quantity; }

    public String getRemark() { return remark; }
    public void setRemark(String remark) { this.remark = remark; }
    public Long getRemarkBy() { return remarkBy; }
    public void setRemarkBy(Long remarkBy) { this.remarkBy = remarkBy; }
    public LocalDateTime getRemarkAt() { return remarkAt; }
    public void setRemarkAt(LocalDateTime remarkAt) { this.remarkAt = remarkAt; }

    public String getVersion() { return version; }
    public void setVersion(String version) { this.version = version; }

    public Integer getFormVersionNo() { return formVersionNo; }
    public void setFormVersionNo(Integer formVersionNo) { this.formVersionNo = formVersionNo; }

    public Boolean getIsModified() { return isModified; }
    public void setIsModified(Boolean isModified) { this.isModified = isModified; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
