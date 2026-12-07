-- V37: v4 通路調整為 14 個（R3）
-- 系統未上線，既有預估資料皆為測試資料（使用者 2026-12-07 確認），清空後以新通路名稱重新上傳。
DELETE FROM sales_forecast_reopen_window;
DELETE FROM sales_forecast_form_log;
DELETE FROM sales_forecast_form_version;
DELETE FROM sales_forecast_version_reason;
DELETE FROM sales_forecast;
DELETE FROM gift_sales_forecast_version_reason;
DELETE FROM gift_sales_forecast;
DELETE FROM production_plan;

-- 業務通路歸屬：拆分的通路兩個都給、更名照新名稱，最後刪除舊名稱
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '全聯' FROM sales_channels_users WHERE channel = 'PX + 大全聯';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '大全聯' FROM sales_channels_users WHERE channel = 'PX + 大全聯';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '萊爾富' FROM sales_channels_users WHERE channel = 'Ok+萊爾富';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, 'OK便利' FROM sales_channels_users WHERE channel = 'Ok+萊爾富';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '康達盛通' FROM sales_channels_users WHERE channel = '家樂福';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '經銷' FROM sales_channels_users WHERE channel = '市面經銷';
INSERT IGNORE INTO sales_channels_users (user_id, channel)
SELECT user_id, '美廉社' FROM sales_channels_users WHERE channel = '美聯社';

DELETE FROM sales_channels_users
WHERE channel IN ('PX + 大全聯', 'Ok+萊爾富', '家樂福', '市面經銷', '美聯社');
