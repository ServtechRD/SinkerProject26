import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import { loginAs } from './support/api.js'
import {
  CHANNEL, PRODUCTS, ensureMonth, ensurePeriod, csvFile, xlsxFile,
} from './support/forecast-upload.js'

// 銷售預估量／禮品銷售預估量表單上傳：兩頁流程相同，以同一組案例各跑一次（年份 2031）
const KINDS = [
  {
    key: 'sales',
    path: '/sales-forecast/upload',
    h1: '銷售預估量表單上傳',
    api: '/api/sales-forecast',
    templatePrefix: '銷售預估量上傳範本_',
    csvPrefix: 'sales_forecast_',
  },
  {
    key: 'gift',
    path: '/gift-sales-forecast/upload',
    h1: '禮品銷售預估量表單上傳',
    api: '/api/gift-sales-forecast',
    templatePrefix: '禮品銷售預估量上傳範本_',
    csvPrefix: 'gift_sales_forecast_',
  },
]

const PERIOD_NAME = 'E2E檔期2031'
const PERIOD_MONTHS = ['203107', '203108', '203109']
const single = (m) => `${m.slice(0, 4)}-${m.slice(4)}（單月）`

/** 單月上傳列：品號 + 單月箱數與備註 */
const rowsOf = (list) => list.map(([code, qty, remark]) => ({ code, cells: [[qty, remark ?? '']] }))

/** 依品號找資料列（品號欄完全相符，避免 133AN001 誤中 133AN001A） */
const rowByCode = (page, code) =>
  page.getByRole('row').filter({ has: page.getByRole('cell', { name: code, exact: true }) })

async function pickPeriod(page, keyword, label) {
  await page.getByRole('combobox', { name: '*預估期間' }).fill(keyword)
  await page.getByRole('option', { name: label }).click()
}

async function query(page, keyword, label) {
  await pickPeriod(page, keyword, label)
  await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
  await page.getByRole('button', { name: '查詢', exact: true }).click()
}

for (const k of KINDS) {
  test.describe(`${k.h1}（${k.key}）`, () => {
    let api

    test.beforeEach(async ({ page, request }) => {
      api = await loginAs(page, request)
    })

    /** 以 API 上傳重設某單月資料，回傳 /api 查到的列表 */
    async function resetMonth(month, list) {
      await ensureMonth(api, month)
      await api.upload(`${k.api}/upload`, csvFile('reset.csv', [month], rowsOf(list)), {
        periodRef: `M:${month}`, channel: CHANNEL,
      })
    }
    const listMonth = (month) => api.get(k.api, { params: { month, channel: CHANNEL } })

    async function open(page) {
      await page.goto(k.path)
      await expect(page.getByRole('heading', { level: 1, name: k.h1 })).toBeVisible()
      await expect(page.getByRole('combobox', { name: '*預估期間' })).toBeVisible()
    }

    test('單月 CSV 上傳成功，筆數與畫面資料正確，並可匯出 CSV', async ({ page }) => {
      const month = '203101'
      await ensureMonth(api, month)
      const master = await api.get('/api/products', { params: { code: PRODUCTS[0] } })
      await open(page)
      await pickPeriod(page, '2031-01', single(month))
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      await expect(page.getByText(`預估期間：${single(month)}　銷售預估量通路：${CHANNEL}`)).toBeVisible()

      await page.locator('#file-input').setInputFiles(csvFile('u.csv', [month], rowsOf([
        [PRODUCTS[0], 10, '第一列備註'], [PRODUCTS[1], 20], [PRODUCTS[2], 30, 'a,b "c"'],
      ])))
      await expect(page.getByText('u.csv')).toBeVisible()
      await page.getByRole('button', { name: '上傳', exact: true }).click()

      await expect(page.getByText('成功上傳 3 筆資料')).toBeVisible()
      await expect(page.getByText('第 1–3 筆，共 3 筆')).toBeVisible()
      const r1 = rowByCode(page, PRODUCTS[0])
      await expect(r1).toContainText(master.name)
      await expect(r1).toContainText(master.categoryName)
      await expect(r1.getByRole('cell').nth(5)).toHaveText('10')
      await expect(r1.getByRole('cell').nth(6)).toHaveText('第一列備註')
      await expect(rowByCode(page, PRODUCTS[1]).getByRole('cell').nth(5)).toHaveText('20')
      await expect(rowByCode(page, PRODUCTS[2]).getByRole('cell').nth(6)).toHaveText('a,b "c"')

      // 後端資料一致
      const data = await listMonth(month)
      expect(data).toHaveLength(3)
      expect(data.map((d) => Number(d.quantity)).sort((a, b) => a - b)).toEqual([10, 20, 30])

      // 匯出 CSV
      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: '匯出 Excel (CSV)' }).click(),
      ])
      expect(dl.suggestedFilename()).toBe(`${k.csvPrefix}${month}_${CHANNEL}.csv`)
      const text = fs.readFileSync(await dl.path(), 'utf8')
      expect(text).toContain('品號')
      expect(text).toContain(PRODUCTS[2])
    })

    test('單月 Excel (.xlsx) 上傳成功，重新上傳會整批覆蓋舊資料', async ({ page }) => {
      const month = '203102'
      // 先塞 3 筆舊資料，再用 Excel 上傳 2 筆，結果應只剩 2 筆
      await resetMonth(month, [[PRODUCTS[0], 1], [PRODUCTS[1], 2], [PRODUCTS[2], 3]])
      await open(page)
      await pickPeriod(page, '2031-02', single(month))
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      await page.locator('#file-input').setInputFiles(xlsxFile('u.xlsx', [month], [
        { code: PRODUCTS[0], cells: [[100, 'excel備註']] },
        { code: PRODUCTS[1], cells: [[200, '']] },
      ]))
      await page.getByRole('button', { name: '上傳', exact: true }).click()

      await expect(page.getByText('成功上傳 2 筆資料')).toBeVisible()
      await expect(page.getByText('第 1–2 筆，共 2 筆')).toBeVisible()
      await expect(rowByCode(page, PRODUCTS[0]).getByRole('cell').nth(5)).toHaveText('100')
      await expect(rowByCode(page, PRODUCTS[0]).getByRole('cell').nth(6)).toHaveText('excel備註')
      await expect(rowByCode(page, PRODUCTS[2])).toHaveCount(0)
      expect(await listMonth(month)).toHaveLength(2)
    })

    test('查詢、新增品項、編輯品項（含驗證）與刪除後重新查詢', async ({ page }) => {
      const month = '203103'
      await resetMonth(month, [[PRODUCTS[0], 5, '舊備註'], [PRODUCTS[1], 6]])
      const added = await api.get('/api/products', { params: { code: PRODUCTS[2] } })
      await open(page)
      await query(page, '2031-03', single(month))
      await expect(page.getByText('第 1–2 筆，共 2 筆')).toBeVisible()

      // 新增：未選品號先驗證，再選品號
      await page.getByRole('button', { name: '新增項目' }).click()
      const add = page.getByRole('dialog', { name: '新增項目' })
      await add.getByRole('button', { name: '儲存' }).click()
      await expect(add.getByText('未正確選到品號，無法新增')).toBeVisible()
      await add.getByLabel('品號').fill(PRODUCTS[2])
      await add.locator('.add-item-dropdown-item').filter({ has: page.getByText(PRODUCTS[2], { exact: true }) }).click()
      await expect(add.getByLabel('品名')).toHaveValue(added.name)
      await add.getByLabel('箱數小計').fill('12')
      await add.getByLabel('備註（選填，200 字內）').fill('新增備註')
      await add.getByRole('button', { name: '儲存' }).click()
      await expect(page.getByText('項目已新增')).toBeVisible()
      await expect(page.getByText('第 1–3 筆，共 3 筆')).toBeVisible()
      const addedRow = rowByCode(page, PRODUCTS[2])
      await expect(addedRow.getByRole('cell').nth(5)).toHaveText('12')
      await expect(addedRow.getByRole('cell').nth(6)).toHaveText('新增備註')

      // 編輯：負數與備註 200 字上限
      await rowByCode(page, PRODUCTS[0]).getByRole('button', { name: '編輯' }).click()
      const edit = page.getByRole('dialog', { name: '編輯項目' })
      await edit.getByLabel('箱數小計').fill('-1')
      await edit.getByRole('button', { name: '儲存' }).click()
      await expect(edit.getByText('箱數小計不可為負數')).toBeVisible()
      const remark = edit.getByLabel('備註（選填，200 字內）')
      await remark.clear()
      await remark.pressSequentially('a'.repeat(250))
      await expect(edit.getByText('200 / 200')).toBeVisible()
      await expect(remark).toHaveValue('a'.repeat(200))
      // 改成合法值後儲存
      await edit.getByLabel('箱數小計').fill('77')
      await remark.clear()
      await remark.fill('改過的備註')
      await edit.getByRole('button', { name: '儲存' }).click()
      await expect(page.getByText('已儲存')).toBeVisible()
      const r1 = rowByCode(page, PRODUCTS[0])
      await expect(r1.getByRole('cell').nth(5)).toHaveText('77')
      await expect(r1.getByRole('cell').nth(6)).toHaveText('改過的備註')

      // 取消編輯不變更
      await rowByCode(page, PRODUCTS[1]).getByRole('button', { name: '編輯' }).click()
      await page.getByRole('dialog', { name: '編輯項目' }).getByRole('button', { name: '取消' }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)

      // 後端資料正確；刪除（頁面無刪除鈕，走 API）後重新查詢
      const data = await listMonth(month)
      expect(data).toHaveLength(3)
      const target = data.find((d) => d.product_code === PRODUCTS[2])
      expect(Number(target.quantity)).toBe(12)
      await api.delete(`${k.api}/${target.id}`)
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await expect(page.getByText('第 1–2 筆，共 2 筆')).toBeVisible()
      await expect(rowByCode(page, PRODUCTS[2])).toHaveCount(0)
    })

    test('上傳驗證：備註超過 200 字、品號不存在、範本月份不符、副檔名不符', async ({ page }) => {
      const month = '203104'
      await resetMonth(month, [[PRODUCTS[0], 9]])
      await open(page)
      await pickPeriod(page, '2031-04', single(month))
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      const upload = page.getByRole('button', { name: '上傳', exact: true })

      // 備註 201 字
      await page.locator('#file-input').setInputFiles(csvFile('long.csv', [month], rowsOf([[PRODUCTS[0], 1, 'x'.repeat(201)]])))
      await upload.click()
      await expect(page.getByText('備註超過 200 字')).toBeVisible()

      // 品號不存在（檔案仍留在畫面，可移除後重選）
      await page.getByRole('button', { name: '移除檔案' }).click()
      await page.locator('#file-input').setInputFiles(csvFile('bad.csv', [month], rowsOf([['NOTEXIST999', 1]])))
      await upload.click()
      await expect(page.getByText('以下品號不存在於系統中，無法上傳：NOTEXIST999')).toBeVisible()

      // 範本月份與所選期間不符
      await page.getByRole('button', { name: '移除檔案' }).click()
      await page.locator('#file-input').setInputFiles(csvFile('wrong.csv', ['203112'], rowsOf([[PRODUCTS[0], 1]])))
      await upload.click()
      await expect(page.getByText('範本月份與所選預估期間不符')).toBeVisible()

      // 副檔名不符：直接顯示錯誤，上傳鈕不可按
      await page.getByRole('button', { name: '移除檔案' }).click()
      await page.locator('#file-input').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
      await expect(page.getByText('請上傳 Excel (.xlsx) 或 CSV 檔案')).toBeVisible()
      await expect(upload).toBeDisabled()

      // 驗證失敗都不會動到既有資料
      const data = await listMonth(month)
      expect(data).toHaveLength(1)
      expect(Number(data[0].quantity)).toBe(9)
    })

    test('未選期間／通路時的提示與按鈕狀態', async ({ page }) => {
      await ensureMonth(api, '203101')
      await open(page)
      const channel = page.getByLabel('*銷售預估量通路')
      const queryBtn = page.getByRole('button', { name: '查詢', exact: true })
      await expect(page.getByText('預估期間：—　銷售預估量通路：—')).toBeVisible()
      await expect(channel).toBeDisabled()
      await expect(queryBtn).toBeDisabled()
      await expect(page.getByRole('button', { name: '下載 Excel 範本' })).toBeDisabled()
      await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()
      await expect(page.getByText('請在上方選擇月份與通路並點擊「查詢」後顯示結果。')).toBeVisible()

      // 只選期間：通路可選，但查詢、範本、上傳仍不可按
      await pickPeriod(page, '2031-01', single('203101'))
      await expect(channel).toBeEnabled()
      await expect(queryBtn).toBeDisabled()
      await expect(page.getByRole('button', { name: '下載 Excel 範本' })).toBeDisabled()
      await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()

      // 選了通路但尚未選檔案：可查詢、可下載範本，上傳仍不可按
      await channel.selectOption(CHANNEL)
      await expect(queryBtn).toBeEnabled()
      await expect(page.getByRole('button', { name: '下載 Excel 範本' })).toBeEnabled()
      await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()

      // 換期間會重設通路
      await pickPeriod(page, '2031-02', single('203102'))
      await expect(channel).toHaveValue('')
    })

    test('預估期間為關鍵字查詢：聚焦不列選單、輸入 2031 才列出、可點選與方向鍵 + Enter', async ({ page }) => {
      for (const m of ['203101', '203102', '203103', '203104', '203105', '203106']) await ensureMonth(api, m)
      const periodRef = await ensurePeriod(api, PERIOD_NAME, PERIOD_MONTHS[0], PERIOD_MONTHS[2])
      expect(periodRef).toMatch(/^P:\d+$/)
      await resetMonth('203105', [[PRODUCTS[0], 8], [PRODUCTS[1], 9]])
      await open(page)
      const box = page.getByRole('combobox', { name: '*預估期間' })

      // 聚焦時不列出選單
      await box.focus()
      await expect(page.getByRole('listbox')).toHaveCount(0)
      await expect(box).toHaveAttribute('aria-expanded', 'false')

      // 輸入 2031：列出單月與檔期
      await box.fill('2031')
      await expect(page.getByRole('listbox')).toBeVisible()
      await expect(page.getByRole('option', { name: single('203101') })).toBeVisible()
      await expect(page.getByRole('option', { name: single('203106') })).toBeVisible()
      await expect(page.getByRole('option', { name: new RegExp(`\\[檔期\\] ${PERIOD_NAME}（2031/07–2031/09）`) })).toBeVisible()
      // 檔期成員月不單獨列出
      await expect(page.getByRole('option', { name: single('203107') })).toHaveCount(0)

      // 查無符合
      await box.fill('9999')
      await expect(page.getByText('無符合項目')).toBeVisible()
      // 全清掉後選單收起
      await box.fill('')
      await expect(page.getByRole('listbox')).toHaveCount(0)

      // 方向鍵 + Enter：2031-0x 依月份新到舊排序（06,05,04...），往下兩次選 2031-04
      await box.fill('2031-0')
      await expect(page.getByRole('option', { name: single('203106') })).toHaveAttribute('aria-selected', 'true')
      await box.press('ArrowDown')
      await box.press('ArrowDown')
      await expect(page.getByRole('option', { name: single('203104') })).toHaveAttribute('aria-selected', 'true')
      await box.press('ArrowUp')
      await box.press('Enter')
      await expect(box).toHaveValue(single('203105'))
      await expect(page.getByRole('listbox')).toHaveCount(0)

      // 選定後查詢顯示正確期間與資料
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      await page.getByRole('button', { name: '查詢', exact: true }).click()
      await expect(page.getByText(`預估期間：${single('203105')}`)).toBeVisible()
      await expect(page.getByText('第 1–2 筆，共 2 筆')).toBeVisible()
      await expect(rowByCode(page, PRODUCTS[1]).getByRole('cell').nth(5)).toHaveText('9')

      // Escape 可關閉選單；點選項目也可選定
      await box.fill('2031-01')
      await expect(page.getByRole('listbox')).toBeVisible()
      await box.press('Escape')
      await expect(page.getByRole('listbox')).toHaveCount(0)
      await box.fill('2031-01')
      await page.getByRole('option', { name: single('203101') }).click()
      await expect(box).toHaveValue(single('203101'))
    })

    test('下載上傳範本：單月與檔期檔名正確且為 xlsx', async ({ page }) => {
      await ensureMonth(api, '203105')
      await ensurePeriod(api, PERIOD_NAME, PERIOD_MONTHS[0], PERIOD_MONTHS[2])
      await open(page)

      await pickPeriod(page, '2031-05', single('203105'))
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      let [dl] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: '下載 Excel 範本' }).click(),
      ])
      expect(dl.suggestedFilename()).toBe(`${k.templatePrefix}${CHANNEL}_203105單月.xlsx`)
      // xlsx 為 zip，開頭 PK
      expect(fs.readFileSync(await dl.path()).subarray(0, 2).toString()).toBe('PK')
      await expect(page.getByText('範本下載成功')).toBeVisible()

      // 檔期
      await pickPeriod(page, '2031', new RegExp(`\\[檔期\\] ${PERIOD_NAME}`))
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      ;[dl] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: '下載 Excel 範本' }).click(),
      ])
      expect(dl.suggestedFilename()).toContain(`${k.templatePrefix}${CHANNEL}_`)
      expect(dl.suggestedFilename()).toContain(PERIOD_NAME)
      expect(dl.suggestedFilename().endsWith('.xlsx')).toBe(true)
    })

    test('檔期上傳顯示全部月份與檔期合計，可編輯與新增品項', async ({ page }) => {
      const periodRef = await ensurePeriod(api, PERIOD_NAME, PERIOD_MONTHS[0], PERIOD_MONTHS[2])
      const periodLabel = new RegExp(`\\[檔期\\] ${PERIOD_NAME}（2031/07–2031/09）`)
      // 先用 API 設定舊資料（3 月 × 2 品），確保重跑時起點一致
      await api.upload(`${k.api}/upload`, csvFile('reset.csv', PERIOD_MONTHS, [
        { code: PRODUCTS[0], cells: [[1, ''], [1, ''], [1, '']] },
        { code: PRODUCTS[1], cells: [[1, ''], [1, ''], [1, '']] },
      ]), { periodRef, channel: CHANNEL })
      await open(page)
      await pickPeriod(page, '2031', periodLabel)
      await page.getByLabel('*銷售預估量通路').selectOption(CHANNEL)
      await expect(page.getByText('請在上方選擇預估期間與通路並點擊「查詢」後顯示結果。')).toBeVisible()

      // Excel 上傳：3 品 × 3 月 = 9 筆
      await page.locator('#file-input').setInputFiles(xlsxFile('period.xlsx', PERIOD_MONTHS, [
        { code: PRODUCTS[0], cells: [[10, '七月備註'], [20, ''], [30, '']] },
        { code: PRODUCTS[1], cells: [[1, ''], [2, ''], [3, '九月備註']] },
        { code: PRODUCTS[2], cells: [[0, ''], [0, ''], [5, '']] },
      ]))
      await page.getByRole('button', { name: '上傳', exact: true }).click()
      await expect(page.getByText('成功上傳 9 筆資料')).toBeVisible()

      // 表頭含全部月份與檔期合計
      for (const m of ['2031/07', '2031/08', '2031/09']) {
        await expect(page.getByRole('columnheader', { name: `${m} 箱數` })).toBeVisible()
        await expect(page.getByRole('columnheader', { name: `${m} 備註` })).toBeVisible()
      }
      await expect(page.getByRole('columnheader', { name: '檔期合計' })).toBeVisible()
      const r1 = rowByCode(page, PRODUCTS[0])
      await expect(r1.getByRole('cell').nth(2)).toHaveText('10')
      await expect(r1.getByRole('cell').nth(3)).toHaveText('七月備註')
      await expect(r1.getByRole('cell').nth(8)).toHaveText('60')
      await expect(rowByCode(page, PRODUCTS[1]).getByRole('cell').nth(8)).toHaveText('6')
      await expect(rowByCode(page, PRODUCTS[1]).getByRole('cell').nth(7)).toHaveText('九月備註')
      await expect(rowByCode(page, PRODUCTS[2]).getByRole('cell').nth(8)).toHaveText('5')

      // 編輯：改 2031/08 箱數 20 → 25，合計變 65
      await r1.getByRole('button', { name: '編輯' }).click()
      const edit = page.getByRole('dialog', { name: '編輯項目' })
      await edit.getByLabel('2031/08 箱數').fill('25')
      await edit.getByRole('button', { name: '儲存' }).click()
      await expect(page.getByText('已儲存')).toBeVisible()
      await expect(rowByCode(page, PRODUCTS[0]).getByRole('cell').nth(8)).toHaveText('65')

      // 沒有變更時：提示後關閉
      await rowByCode(page, PRODUCTS[0]).getByRole('button', { name: '編輯' }).click()
      await page.getByRole('dialog', { name: '編輯項目' }).getByRole('button', { name: '儲存' }).click()
      await expect(page.getByText('沒有變更')).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)

      // 新增：用新品號，查無品號先擋
      const fresh = '133AN003'
      await page.getByRole('button', { name: '新增項目' }).click()
      const add = page.getByRole('dialog', { name: '新增項目' })
      await add.getByRole('button', { name: '儲存' }).click()
      await expect(add.getByText('請輸入品號')).toBeVisible()
      await add.getByLabel('品號').fill(fresh)
      await add.locator('.add-item-dropdown-item').filter({ has: page.getByText(fresh, { exact: true }) }).click()
      await add.getByLabel('2031/07 箱數').fill('4')
      await add.getByLabel('2031/09 箱數').fill('6')
      await add.getByLabel('2031/09 備註').fill('新增九月')
      await add.getByRole('button', { name: '儲存' }).click()
      await expect(page.getByText('已儲存')).toBeVisible()
      const nr = rowByCode(page, fresh)
      await expect(nr.getByRole('cell').nth(2)).toHaveText('4')
      await expect(nr.getByRole('cell').nth(7)).toHaveText('新增九月')
      await expect(nr.getByRole('cell').nth(8)).toHaveText('10')

      // 後端資料一致：期間 grid 的檔期合計
      const grid = await api.get(`${k.api}/period-grid`, { params: { periodRef, channel: CHANNEL } })
      expect(grid.months).toEqual(PERIOD_MONTHS)
      const total = (code) => grid.rows.find((r) => r.product_code === code).total
      expect(Number(total(PRODUCTS[0]))).toBe(65)
      expect(Number(total(fresh))).toBe(10)
    })

    test('已結束新增的月份：顯示唯讀提示且不可上傳', async ({ page }) => {
      const month = '203106'
      await ensureMonth(api, month)
      const cfg = (await api.get('/api/sales-forecast/config')).find((c) => c.month === month)
      if (!cfg.isClosed) await api.put(`/api/sales-forecast/config/${cfg.id}`, { isClosed: true })
      await open(page)
      await query(page, '2031-06', single(month))
      await expect(page.getByText('該月份已結束新增設定，無法上傳。')).toBeVisible()
      await expect(page.getByText('該月份已結束新增設定，僅可檢視不可編輯與新增。')).toBeVisible()
      await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()
      await expect(page.getByRole('button', { name: '新增項目' })).toHaveCount(0)
      // 後端同樣拒絕
      await expect(api.upload(`${k.api}/upload`, csvFile('x.csv', [month], rowsOf([[PRODUCTS[0], 1]])), {
        periodRef: `M:${month}`, channel: CHANNEL,
      })).rejects.toThrow(/403/)
    })
  })
}
