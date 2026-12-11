# 銷售預估平台 第一階段系統調整 — 計劃書

- 來源：`成偉_銷售預估平台_第一階段調整_需求確認.pptx`（2026.10）
- 建立日期：2026-11-11
- 範圍：R1–R4，不含 PPT 第 22 頁的 8 項待確認事項
- 路徑縮寫：
  - `BE/` = `backend/src/main/java/com/sinker/app/`
  - `MIG/` = `backend/src/main/resources/db/migration/`
  - `FE/` = `frontend/src/`
- 標記：🆕 新增檔案　✏️ 修改既有檔案
- 新增檔案的檔名是暫定；Flyway 版號（V35 起）依實際合併順序編號

## 執行順序

1. 收尾進行中的 F126（R1-3）、F127（R2-3 基本版）
2. R1 其餘項目
3. R3-1、R3-2 通路代碼化（其他項目會用到通路代碼，所以先做）
4. R4、R3-3～R3-5、R2-1～R2-4，三組可並行

---

## R1 備註跨通路顯示

### R1-1 範本加「備註」欄

| 檔案 | 修改內容 |
|---|---|
| ✏️ `BE/service/ExcelTemplateService.java` | 單月範本（Excel／CSV）最後一欄加「備註」 |
| ✏️ `BE/service/ExcelParserService.java` | 解析備註欄，上限 200 字 |
| ✏️ `scripts/generate_upload_excels.py`、`scripts/gen-test-excels.sh` | 測試範本加備註欄 |
