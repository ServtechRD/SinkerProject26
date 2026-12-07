# Acceptance Criteria - F130

## Functional
1) `GET /api/channels` 依序回傳：經銷、康達盛通、愛買、楓康、美廉社、康是美、全聯、大全聯、電商、7-11、全家、萊爾富、OK便利、好市多；未登入回 401。
2) `app.channels` 為空、有重複或有空白名稱時，應用程式啟動失敗。
3) 業務上傳頁、禮品上傳頁的通路下拉為上述 14 個且同順序。
4) 使用者新增／編輯頁的通路勾選清單為上述 14 個且同順序。
5) 生管「銷售預估量表單」與「生產表單」的通路欄位為 14 個且同順序。
6) 銷售預估量整合頁通路欄位為 14 個且同順序，數值與該通路上傳量一致。
7) 以舊名稱（例：家樂福、PX + 大全聯）上傳、開放補登或設為使用者通路，回 400。
8) 遷移後：
   - `sales_forecast`、`sales_forecast_version_reason`、`gift_sales_forecast`、`gift_sales_forecast_version_reason`、`sales_forecast_form_version`、`sales_forecast_reopen_window`、`sales_forecast_form_log`、`production_plan` 皆為空。
   - `sales` 帳號擁有 14 個通路。
   - 原擁有「PX + 大全聯」者擁有「全聯」「大全聯」；原擁有「Ok+萊爾富」者擁有「萊爾富」「OK便利」；家樂福→康達盛通、市面經銷→經銷、美聯社→美廉社。
   - 資料庫不再有任何舊通路名稱；`sales_forecast_config`、主檔、使用者、角色權限不變。
   - V38：`inventory_sales_forecast` 為空。

## Build / Test
9) `ChannelProperties` 單元測試：正常清單、空清單、重複、空白名稱。
10) `ChannelController` 整合測試：回傳順序、401。
11) 遷移整合測試：預先寫入舊名稱歸屬與預估資料，遷移後驗證第 8 項。
12) `ForecastIntegrationService` 單元測試：`channelQuantities` 14 鍵依序、累加正確。
13) 前端測試：`api/channels.js` 快取與失敗重試；上傳頁、使用者頁、整合頁依 `getChannels()` 渲染。
14) 後端、前端全套測試與基線相比無新增失敗；改動檔案 ESLint 無新增 error。
