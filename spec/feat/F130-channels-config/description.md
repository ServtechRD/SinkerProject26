# F130 通路改為 14 個（設定檔＋API）（R3）

設計文件：`docs/superpowers/specs/2026-12-07-r3-channels-config-design.md`
需求來源：成偉銷售預估平台第一階段調整 v4（2026-12-01），R3（PDF 第 2、3、15、20 頁）。

## 目標
通路改為 14 個並依成偉提供的順序排列；取消通路自主維護，清單改由設定檔 `app.channels` 提供，後端與前端都只從這一處取得。之後通路新增或更名由科智報價處理（改設定檔＋Flyway 遷移）。

## 範圍
- `application.yml` 新增 `app.channels`（14 個，順序見設計文件）；`ChannelProperties` 啟動驗證（非空、不重複、無空白名稱）。
- `GET /api/channels`（登入即可）。
- 7 個後端 service 的寫死通路清單改讀 `ChannelProperties`；上傳、補登、使用者通路歸屬驗證比對設定。
- 銷售預估量整合頁：`IntegrationRowDTO` 12 個固定通路欄位改為 `channelQuantities`，前端依通路清單動態產生欄位（順帶修正前端鍵名與後端不符、通路欄位全顯示 0.00 的既有缺陷）。
- 前端新增 `api/channels.js`（快取），上傳頁、禮品上傳頁、整合頁、使用者新增／編輯頁改用它。
- Flyway V37：清空預估相關 8 張表；`sales_channels_users` 改名、拆分通路兩個都給、刪舊名稱。
- 測試、e2e、測試 Excel 產生腳本改用新名稱。

## 使用者已確認的決策（2026-12-07）
- 清單用設定檔（`application.yml`），不做通路管理畫面與資料表。
- 既有預估資料皆為測試資料，遷移時清空（方案 C）。
- 業務通路歸屬保留並轉換：改名照新名、拆分的兩個都給（方案 A）。

## 不在範圍
R1 備註、R2 檔期、通路代碼化、整合頁匯出 Excel 後端端點缺失（另案）。
