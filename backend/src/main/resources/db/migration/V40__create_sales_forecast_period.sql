-- V40: R2 檔期（v4 第 11 頁）：一個檔期涵蓋 1–4 個月、共用截止時間；成員月以 sales_forecast_config.period_id 標示
CREATE TABLE sales_forecast_period (
    id            INT          NOT NULL AUTO_INCREMENT,
    name          VARCHAR(50)  NOT NULL,
    start_month   VARCHAR(7)   NOT NULL,
    end_month     VARCHAR(7)   NOT NULL,
    auto_close_at DATETIME     NOT NULL,
    is_closed     BOOLEAN      NOT NULL DEFAULT FALSE,
    closed_at     DATETIME     NULL,
    created_at    DATETIME     NOT NULL,
    updated_at    DATETIME     NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_period_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE sales_forecast_config
    ADD COLUMN period_id INT NULL AFTER month,
    ADD CONSTRAINT fk_config_period FOREIGN KEY (period_id) REFERENCES sales_forecast_period (id);
