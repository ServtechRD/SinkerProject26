// 物料需求（/material-demand）與物料需求數量表單（/material-demand/form）E2E。年份固定 2034。
// 資料來源：週排程上傳後由後端（PDCA 關閉時為本機 stub）算出物料需求；或以 material-demand 上傳 API 直接準備。
// 外部 ERP 已關閉：「送出至天心ERP」以 mockApi 攔截並驗證送出的參數與成功／失敗提示。
import fs from 'node:fs'
import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import { mockApi, respond } from './support/mock.js'
import {
  DEMAND_HEADER,
  freezeBrowserTo2034,
  week2034,
  addDays,
  weeklyRows,
  xlsxFile,
  fieldSelect,
  pickWeekInPicker,
  createLimitedUser,
  toast,
} from './support/schedule-material.js'

const FACTORY = '一廠'

/** items：{ code, name, demandDate, stock, delivery, demand, purchase } → 物料需求 Excel（預計庫存量由後端計算） */
function demandXlsx(items, name = 'demand.xlsx') {
  const rows = items.map((i) => [
    i.code, i.name, 'KG', '2034-02-20', i.demandDate, i.stock ?? 0, '2034-03-08', i.delivery ?? 0, i.demand ?? 0, null, i.purchase ?? 0,
  ])
  return xlsxFile([DEMAND_HEADER, ...rows], name)
}

async function seedDemand(api, week, items, factory = FACTORY) {
  await api.upload('/api/material-demand/upload', demandXlsx(items), { week_start: week, factory })
  return api.get('/api/material-demand', { params: { week_start: week, factory } })
}

function demandItem(week, i, extra = {}) {
  return { code: uniq('MD'), name: `物料_${i}`, demandDate: addDays(week, 1 + (i % 5)), stock: 100, delivery: 20, demand: 70, purchase: 5, ...extra }
}

async function openForm(page, week, factory = FACTORY) {
  await page.goto('/material-demand/form')
  await expect(page.getByRole('heading', { name: '物料需求數量表單' })).toBeVisible()
  await expect(fieldSelect(page, '廠區').locator('option', { hasText: factory })).toHaveCount(1)
  await fieldSelect(page, '生產週').selectOption(week)
  await fieldSelect(page, '廠區').selectOption(factory)
}

const query = (page) => page.getByRole('button', { name: '查詢', exact: true }).click()

test.describe('物料需求（/material-demand）：依週排程計算結果', () => {
  let api

  test.beforeEach(async ({ page, request }) => {
    await freezeBrowserTo2034(page)
    api = await loginAs(page, request)
  })

  test('正常載入：預設為本週（2034-02-27）、廠區 F1，無資料時顯示空狀態', async ({ page }) => {
    await page.goto('/material-demand')
    await expect(page.getByRole('heading', { name: '物料需求', exact: true })).toBeVisible()
    await expect(page.getByText('週次 2034-02-27 和工廠 F1 無物料需求資料')).toBeVisible()
    await expect(page.locator('#factory-select option')).toHaveText(['F1', 'F2', 'F3'])
  })

  test('週排程上傳後自動算出物料需求，頁面顯示計算結果；改排程後重算', async ({ page }) => {
    // 此頁廠區寫死 F1/F2/F3，故以 F2 上傳週排程（後端接受任意廠區字串）
    const week = week2034(1)
    const factory = 'F2'
    const d1 = addDays(week, 1)
    const d2 = addDays(week, 3)
    const items = [
      { date: d1, code: uniq('PA'), name: '成品A', qty: 100 },
      { date: d2, code: uniq('PB'), name: '成品B', qty: 200 },
    ]
    await api.upload('/api/weekly-schedule/upload', xlsxFile(weeklyRows(items)), { week_start: week, factory })

    // 週排程上傳後由後端非同步算物料需求：每筆排程 3 列（需求量 = 數量 × 0.15 × (1 + 0.2i)）
    await expect
      .poll(async () => (await api.get('/api/material-demand', { params: { week_start: week, factory } })).length, { timeout: 15000 })
      .toBe(6)

    await page.goto('/material-demand')
    await pickWeekInPicker(page, week)
    await page.locator('#factory-select').selectOption(factory)

    await expect(page.getByText('總計: 6 筆物料需求')).toBeVisible()
    // 成品A（100）：需求 15 / 18 / 21、預期交付 = 需求 × 0.4，預估庫存 = 現有庫存(0) + 預交量 − 需求量 = 6 − 15 = -9
    const rowsA = page.getByRole('row').filter({ hasText: d1 })
    await expect(rowsA).toHaveCount(3)
    await expect(rowsA.filter({ hasText: '15.00' })).toContainText('AA08C')
    await expect(rowsA.filter({ hasText: '15.00' })).toContainText('6.00')
    await expect(rowsA.filter({ hasText: '15.00' })).toContainText('-9.00')
    await expect(rowsA.filter({ hasText: '18.00' })).toBeVisible()
    await expect(rowsA.filter({ hasText: '21.00' })).toBeVisible()
    // 成品B（200）：需求 30 / 36 / 42
    const rowsB = page.getByRole('row').filter({ hasText: d2 })
    await expect(rowsB.filter({ hasText: '30.00' })).toBeVisible()
    await expect(rowsB.filter({ hasText: '36.00' })).toBeVisible()
    await expect(rowsB.filter({ hasText: '42.00' })).toBeVisible()
    // 預估庫存小於需求量的列會標示 low-inventory
    await expect(page.locator('tr.low-inventory')).toHaveCount(6)

    // 修改週排程數量 → 重新計算
    items[0].qty = 300
    await api.upload('/api/weekly-schedule/upload', xlsxFile(weeklyRows(items)), { week_start: week, factory })
    await expect
      .poll(async () => {
        const rows = await api.get('/api/material-demand', { params: { week_start: week, factory } })
        return rows.some((r) => Number(r.demandQuantity) === 45)
      }, { timeout: 15000 })
      .toBe(true)
    await page.reload()
    await pickWeekInPicker(page, week)
    await page.locator('#factory-select').selectOption(factory)
    await expect(rowsA.filter({ hasText: '45.00' })).toBeVisible()
    await expect(rowsA.filter({ hasText: '15.00' })).toHaveCount(0)
  })

  test('切換工廠：沒有資料的工廠顯示空狀態', async ({ page }) => {
    await page.goto('/material-demand')
    await page.locator('#factory-select').selectOption('F3')
    await expect(page.getByText('週次 2034-02-27 和工廠 F3 無物料需求資料')).toBeVisible()
  })

  test('權限：沒有 material_demand.view 的使用者被導回首頁，API 回 403', async ({ page, request }) => {
    const cred = await createLimitedUser(api, ['weekly_schedule.view'])
    const { token } = await apiLogin(request, cred)
    const res = await apiClient(request, token)
      .get('/api/material-demand', { params: { week_start: week2034(0), factory: FACTORY } })
      .catch((e) => e)
    expect(String(res.message)).toContain('403')
    await loginAs(page, request, cred)
    await page.goto('/material-demand')
    await expect(page).toHaveURL(/\/$/)
  })

  // 程式 bug：此頁與採購頁的廠區選單寫死 F1/F2/F3，但週排程／物料需求資料實際使用的廠區是後端回傳的「一廠／二廠／三廠」，
  // 因此使用者正常上傳的週排程算出的物料需求，在此頁永遠查不到。（MaterialDemandPage.jsx:8 FACTORIES）
  test.fixme('廠區選單應與後端廠區（一廠／二廠／三廠）一致', async ({ page }) => {
    await page.goto('/material-demand')
    await expect(page.locator('#factory-select option', { hasText: '一廠' })).toHaveCount(1)
  })
})

test.describe('物料需求數量表單（/material-demand/form）', () => {
  let api

  test.beforeEach(async ({ page, request }) => {
    await freezeBrowserTo2034(page)
    api = await loginAs(page, request)
  })

  test('正常載入：生產週為 2034 年、廠區來自後端；未查詢不顯示結果', async ({ page }) => {
    await page.goto('/material-demand/form')
    await expect(page.getByRole('heading', { name: '物料需求數量表單' })).toBeVisible()
    await expect(fieldSelect(page, '生產週')).toHaveValue('2034-03-06')
    for (const f of await api.get('/api/weekly-schedule/factories')) {
      await expect(fieldSelect(page, '廠區').locator('option', { hasText: f })).toHaveCount(1)
    }
    await expect(page.getByRole('heading', { name: '物料需求數量表單 結果' })).toHaveCount(0)
  })

  test('查詢：沒有資料顯示「查無資料」', async ({ page }) => {
    await openForm(page, week2034(20))
    await query(page)
    await expect(page.locator('.material-demand-empty')).toHaveText('查無資料')
    await expect(page.getByRole('button', { name: 'Excel 匯出 (CSV)' })).toBeDisabled()
  })

  test('查詢：API 上傳的資料顯示正確，預計庫存量 = 現有庫存 + 預交量 − 需求量', async ({ page }) => {
    const week = week2034(1)
    const a = demandItem(week, 0, { stock: 100, delivery: 20, demand: 70, purchase: 5 })
    const b = demandItem(week, 1, { stock: 10, delivery: 0, demand: 40, purchase: 0 })
    await seedDemand(api, week, [a, b])

    await openForm(page, week)
    await query(page)
    const rowA = page.getByRole('row').filter({ hasText: a.code })
    await expect(rowA).toContainText(a.name)
    await expect(rowA).toContainText(a.demandDate)
    await expect(rowA.getByRole('cell').nth(5)).toHaveText('100')
    await expect(rowA.getByRole('cell').nth(9)).toHaveText('20')
    await expect(rowA.getByRole('cell').nth(10)).toHaveText('70')
    await expect(rowA.getByRole('cell').nth(11)).toHaveText('50')
    await expect(rowA.getByRole('cell').nth(12)).toHaveText('5')
    // 預計庫存量可為負：10 + 0 − 40
    await expect(page.getByRole('row').filter({ hasText: b.code }).getByRole('cell').nth(11)).toHaveText('-30')
    await expect(page.getByText('共 2 筆')).toBeVisible()
    // 上傳會把該週標記為待審核，故有最後編輯儲存時間
    await expect(page.locator('.material-demand-last-edit-saved')).not.toContainText('—')
  })

  test('透過網址參數 week_start／factory 自動查詢', async ({ page }) => {
    const week = week2034(2)
    const a = demandItem(week, 0)
    await seedDemand(api, week, [a])
    await page.goto(`/material-demand/form?week_start=${week}&factory=${encodeURIComponent(FACTORY)}`)
    await expect(page.getByRole('row').filter({ hasText: a.code })).toBeVisible()
    await expect(fieldSelect(page, '廠區')).toHaveValue(FACTORY)
  })

  test('編輯採購量：儲存後畫面與 API 更新；負數被擋；取消不寫入', async ({ page }) => {
    const week = week2034(3)
    const a = demandItem(week, 0, { purchase: 5 })
    const [saved] = await seedDemand(api, week, [a])
    await openForm(page, week)
    await query(page)
    const row = page.getByRole('row').filter({ hasText: a.code })
    const cell = () => row.getByRole('cell').nth(12)

    // 取消
    await page.getByRole('button', { name: '編輯', exact: true }).click()
    await cell().getByRole('textbox').fill('999')
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await expect(cell()).toHaveText('5')

    // 負數
    await page.getByRole('button', { name: '編輯', exact: true }).click()
    await cell().getByRole('textbox').fill('-1')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, '採購量不可為負')).toBeVisible()

    // 儲存
    await cell().getByRole('textbox').fill('12.5')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, '儲存成功')).toBeVisible()
    await expect(cell()).toHaveText('12.5')
    const after = await api.get('/api/material-demand', { params: { week_start: week, factory: FACTORY } })
    expect(Number(after.find((r) => r.id === saved.id).purchaseQuantity)).toBe(12.5)
  })

  test('匯出：Excel 匯出 (CSV) 檔名與內容正確', async ({ page }) => {
    const week = week2034(4)
    const a = demandItem(week, 0, { stock: 100, delivery: 20, demand: 70, purchase: 5 })
    await seedDemand(api, week, [a])
    await openForm(page, week)
    await query(page)
    await expect(page.getByRole('row').filter({ hasText: a.code })).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Excel 匯出 (CSV)' }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`物料需求數量_${week}_${FACTORY}.csv`)
    const text = fs.readFileSync(await download.path(), 'utf8')
    expect(text).toContain('品號,品名,單位,上次進貨日,需求日,現有庫存')
    expect(text).toContain(`${a.code},${a.name},KG,2034-02-20,${a.demandDate},100`)
    expect(text).toContain(',20,70,50,5')
  })

  test('分頁：25 筆資料分兩頁，可切換每頁筆數', async ({ page }) => {
    const week = week2034(5)
    const items = Array.from({ length: 25 }, (_, i) => demandItem(week, i))
    await seedDemand(api, week, items)
    await openForm(page, week)
    await query(page)
    await expect(page.getByText('第 1 / 2 頁')).toBeVisible()
    await expect(page.locator('.material-demand-table tbody tr')).toHaveCount(20)
    await page.getByRole('button', { name: '下一頁' }).click()
    await expect(page.getByText('第 2 / 2 頁')).toBeVisible()
    await expect(page.locator('.material-demand-table tbody tr')).toHaveCount(5)
    await page.locator('.form-select--sm').selectOption('50')
    await expect(page.getByText('第 1 / 1 頁')).toBeVisible()
    await expect(page.locator('.material-demand-table tbody tr')).toHaveCount(25)
  })

  test('審核流程：待審核 → 審核完成後才出現「送出至天心ERP」', async ({ page }) => {
    const week = week2034(6)
    await seedDemand(api, week, [demandItem(week, 0)])
    await openForm(page, week)
    await query(page)

    await expect(page.getByRole('button', { name: '審核', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '退回', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /送出至天心ERP/ })).toHaveCount(0)

    await page.getByRole('button', { name: '審核', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText('確定標記為審核完成')
    await page.getByRole('alertdialog').getByRole('button', { name: '確認', exact: true }).click()
    await expect(toast(page, '已審核完成')).toBeVisible()
    await expect(page.getByRole('button', { name: /送出至天心ERP/ })).toBeVisible()
    await expect(page.getByRole('button', { name: '審核', exact: true })).toHaveCount(0)

    const meta = await api.get('/api/material-demand/last-edit-saved-at', { params: { week_start: week, factory: FACTORY } })
    expect(Number(meta.reviewStatus)).toBe(1)
  })

  test('退回流程：退回後審核／送出鈕都消失', async ({ page }) => {
    const week = week2034(7)
    await seedDemand(api, week, [demandItem(week, 0)])
    await openForm(page, week)
    await query(page)
    await page.getByRole('button', { name: '退回', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText('確定退回')
    await page.getByRole('alertdialog').getByRole('button', { name: '確認退回' }).click()
    await expect(toast(page, '已退回')).toBeVisible()
    await expect(page.getByRole('button', { name: '審核', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /送出至天心ERP/ })).toHaveCount(0)
    const meta = await api.get('/api/material-demand/last-edit-saved-at', { params: { week_start: week, factory: FACTORY } })
    expect(Number(meta.reviewStatus)).toBe(2)
  })

  test('送出至天心ERP（mock ERP）：選廠商後送出，驗證參數與成功提示', async ({ page }) => {
    const week = week2034(8)
    await seedDemand(api, week, [demandItem(week, 0)])
    await api.post('/api/material-demand/review-approve', null, { params: { week_start: week, factory: FACTORY } })
    // 外部 ERP 已關閉，攔截送出請求
    const calls = await mockApi(page, { 'POST /api/material-demand/confirm-send-erp': { message: 'Confirm send ERP successful' } })

    await openForm(page, week)
    await query(page)
    await page.getByRole('button', { name: /送出至天心ERP/ }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toContainText('請選擇廠商')
    // 未選廠商時確認鈕停用
    await expect(dialog.getByRole('button', { name: '確認', exact: true })).toBeDisabled()
    await dialog.getByRole('combobox').selectOption('V001')
    await dialog.getByRole('button', { name: '確認', exact: true }).click()

    await expect(toast(page, '已送ERP')).toBeVisible()
    expect(calls).toHaveLength(1)
    const params = new URLSearchParams(calls[0].search)
    expect(params.get('week_start')).toBe(week)
    expect(params.get('factory')).toBe(FACTORY)
    expect(params.get('vendorCode')).toBe('V001')
  })

  test('送出至天心ERP（mock ERP 失敗）：顯示後端錯誤訊息，仍留在審核完成狀態', async ({ page }) => {
    const week = week2034(9)
    await seedDemand(api, week, [demandItem(week, 0)])
    await api.post('/api/material-demand/review-approve', null, { params: { week_start: week, factory: FACTORY } })
    const calls = await mockApi(page, {
      'POST /api/material-demand/confirm-send-erp': respond(502, { message: 'ERP 連線失敗（e2e mock）' }),
    })

    await openForm(page, week)
    await query(page)
    await page.getByRole('button', { name: /送出至天心ERP/ }).click()
    await page.getByRole('alertdialog').getByRole('combobox').selectOption('V002')
    await page.getByRole('alertdialog').getByRole('button', { name: '確認', exact: true }).click()

    await expect(toast(page, 'ERP 連線失敗（e2e mock）')).toBeVisible()
    expect(new URLSearchParams(calls[0].search).get('vendorCode')).toBe('V002')
    await expect(page.getByRole('button', { name: /送出至天心ERP/ })).toBeVisible()
  })

  test('API 驗證：物料需求 Excel 欄位不足或資料列不合法時回 400 並列出原因', async ({ request }) => {
    const { token } = await apiLogin(request)
    const post = (file) =>
      request.post('/api/material-demand/upload', {
        headers: { Authorization: `Bearer ${token}` },
        multipart: { week_start: week2034(30), factory: FACTORY, file },
      })

    const few = await post(xlsxFile([['品號', '品名'], ['A', 'a']]))
    expect(few.status()).toBe(400)
    expect(JSON.stringify(await few.json())).toContain('11 columns')

    const bad = await post(xlsxFile([DEMAND_HEADER, [null, 'n', 'KG', null, '2034-03-10', 1, null, 1, 1, null, 1]]))
    expect(bad.status()).toBe(400)
    expect(JSON.stringify(await bad.json())).toContain('品號 is required')

    const notXlsx = await post({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('x') })
    expect(notXlsx.status()).toBe(400)
  })

  test('權限：只有 view 權限看不到編輯／審核；沒有 view 權限被導回首頁', async ({ page, request }) => {
    const week = week2034(10)
    await seedDemand(api, week, [demandItem(week, 0)])
    const viewOnly = await createLimitedUser(api, ['material_demand.view'])
    await loginAs(page, request, viewOnly)
    await openForm(page, week)
    await query(page)
    await expect(page.getByRole('cell', { name: '物料_0' })).toBeVisible()
    await expect(page.getByRole('button', { name: '編輯', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '審核', exact: true })).toHaveCount(0)

    const none = await createLimitedUser(api, ['semi_product.view'])
    await loginAs(page, request, none)
    await page.goto('/material-demand/form')
    await expect(page).toHaveURL(/\/$/)
  })
})
