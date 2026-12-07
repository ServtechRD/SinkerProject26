package com.sinker.app.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/** 生管每列備註：某月某生管版本某品號一則（v4 R1「生管備註（修改原因）」） */
@Entity
@Table(name = "sales_forecast_planner_remark")
public class SalesForecastPlannerRemark {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(nullable = false, length = 7)
    private String month;

    @Column(name = "version_no", nullable = false)
    private Integer versionNo;

    @Column(name = "product_code", nullable = false, length = 50)
    private String productCode;

    @Column(nullable = false, length = 200)
    private String remark;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    public Integer getId() { return id; }
    public String getMonth() { return month; }
    public void setMonth(String month) { this.month = month; }
    public Integer getVersionNo() { return versionNo; }
    public void setVersionNo(Integer versionNo) { this.versionNo = versionNo; }
    public String getProductCode() { return productCode; }
    public void setProductCode(String productCode) { this.productCode = productCode; }
    public String getRemark() { return remark; }
    public void setRemark(String remark) { this.remark = remark; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
}
