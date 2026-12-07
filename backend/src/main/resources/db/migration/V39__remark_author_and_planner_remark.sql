-- V39: R1 業務備註記錄填寫人與時間；生管每列備註另存（v4 第 7 頁）
ALTER TABLE sales_forecast
    ADD COLUMN remark_by BIGINT NULL AFTER remark,
    ADD COLUMN remark_at DATETIME NULL AFTER remark_by;

ALTER TABLE gift_sales_forecast
    ADD COLUMN remark_by BIGINT NULL AFTER remark,
    ADD COLUMN remark_at DATETIME NULL AFTER remark_by;

CREATE TABLE sales_forecast_planner_remark (
    id           INT          NOT NULL AUTO_INCREMENT,
    month        VARCHAR(7)   NOT NULL,
    version_no   INT          NOT NULL,
    product_code VARCHAR(50)  NOT NULL,
    remark       VARCHAR(200) NOT NULL,
    created_at   DATETIME     NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_planner_remark (month, version_no, product_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
