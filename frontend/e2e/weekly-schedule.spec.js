// 生產週排程（/weekly-schedule）E2E：打真實後端，資料由 API／Excel 上傳建立。年份固定 2034。
import fs from 'node:fs'
import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import {
  freezeBrowserTo2034,
  week2034,
  addDays,
  weeklyRows,
  xlsxFile,
  fieldSelect,
  createLimitedUser,
  toast,
} from './support/schedule-material.js'

const FACTORY = '一廠'

/** 以 API 直接準備週排程資料 */
async function seedSchedule(api, week, items, factory = FACTORY) {
  return api.upload('/api/weekly-schedule/upload', xlsxFile(weeklyRows(items)), { week_start: week, factory })
}

function item(week, offset, qty, tag) {
  return { date: addDays(week, offset), code: uniq(tag || 'WS'), name: `品名_${tag || 'WS'}`, qty }
}

async function openPage(page, week = week2034(0), factory = FACTORY) {
  await page.goto('/weekly-schedule')
  await expect(page.getByRole('heading', { name: '生產週排程表單-匯入' })).toBeVisible()
  await expect(fieldSelect(page, '廠區').locator('option', { hasText: factory })).toHaveCount(1)
  await fieldSelect(page, '生產週').selectOption(week)
  await fieldSelect(page, '廠區').selectOption(factory)
}

test.describe('生產週排程', () => {
  let api

  test.beforeEach(async ({ page, request }) => {
    await freezeBrowserTo2034(page)
    api = await loginAs(page, request)
  })

  test('正常載入：顯示查詢區／上傳區，生產週為 2034 年、廠區來自後端', async ({ page }) => {
    await page.goto('/weekly-schedule')
    await expect(page.getByRole('heading', { name: '生產週排程表單-匯入' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '查詢區' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '上傳區' })).toBeVisible()
    // 預設生產週 = 2034 年 3 月第一個週一
    await expect(fieldSelect(page, '生產週')).toHaveValue('2034-03-06')
    const factories = await api.get('/api/weekly-schedule/factories')
    for (const f of factories) {
      await expect(fieldSelect(page, '廠區').locator('option', { hasText: f })).toHaveCount(1)
    }
    await expect(fieldSelect(page, '廠區')).toHaveValue(factories[0])
    // 尚未查詢不顯示結果區
    await expect(page.getByRole('heading', { name: '上傳結果' })).toHaveCount(0)
  })

  test('查詢：該週無資料顯示「查無資料」', async ({ page }) => {
    await openPage(page, week2034(10))
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.locator('.schedule-no-data')).toHaveText('查無資料')
    await expect(toast(page, '查無資料')).toBeVisible()
  })

  test('查詢：API 準備的資料正確顯示於表格', async ({ page }) => {
    const week = week2034(1)
    const a = item(week, 1, 120, 'QA')
    const b = item(week, 2, 80, 'QB')
    await seedSchedule(api, week, [a, b])

    await openPage(page, week)
    await page.getByRole('button', { name: '查詢', exact: true }).click()

    await expect(page.getByRole('heading', { name: '上傳結果' })).toBeVisible()
    const rowA = page.getByRole('row').filter({ hasText: a.code })
    await expect(rowA).toContainText(a.date)
    await expect(rowA).toContainText(a.name)
    await expect(rowA).toContainText('120')
    await expect(page.getByRole('row').filter({ hasText: b.code })).toContainText('80')
    await expect(page.getByText('第 1–2 筆，共 2 筆')).toBeVisible()
  })

  test('Excel 上傳成功：toast、結果表格、異動標示與上傳提示橫幅', async ({ page }) => {
    const week = week2034(2)
    const a = item(week, 0, 50, 'UA')
    const b = item(week, 3, 70, 'UB')
    await openPage(page, week)

    await page.locator('input[type=file]').setInputFiles(xlsxFile(weeklyRows([a, b]), 'schedule.xlsx'))
    await expect(page.getByText('schedule.xlsx')).toBeVisible()
    await page.getByRole('button', { name: '上傳', exact: true }).click()

    await expect(toast(page, '成功上傳 2 筆資料')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: a.code })).toContainText('50')
    await expect(page.getByRole('row').filter({ hasText: b.code })).toContainText('70')
    // 全部為新資料 → 兩列箱數格皆標示為異動
    await expect(page.locator('td.schedule-value--changed')).toHaveCount(2)
    await expect(page.getByText('生產週排程表單 有變動')).toBeVisible()

    // 以 API 驗證寫入
    const saved = await api.get('/api/weekly-schedule', { params: { week_start: week, factory: FACTORY } })
    expect(saved.map((r) => r.productCode).sort()).toEqual([a.code, b.code].sort())

    // 重新上傳（只改一筆數量）→ 只有被改動的那列標示異動
    const b2 = { ...b, qty: 99 }
    await page.locator('input[type=file]').setInputFiles(xlsxFile(weeklyRows([a, b2]), 'schedule2.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await expect(toast(page, '成功上傳 2 筆資料').last()).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: b.code })).toContainText('99')
    await expect(page.locator('td.schedule-value--changed')).toHaveCount(1)
  })

  test('上傳格式錯誤：非 .xlsx 檔被前端擋下且上傳鈕停用', async ({ page }) => {
    await openPage(page)
    await page.locator('input[type=file]').setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') })
    await expect(page.getByText('請上傳有效的 Excel 檔案 (.xlsx)')).toBeVisible()
    await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()
  })

  test('上傳格式錯誤：缺少必要欄位，後端訊息顯示於 toast 且不寫入資料', async ({ page }) => {
    const week = week2034(3)
    await openPage(page, week)
    const rows = [['生產日', '料號'], [addDays(week, 1), 'X1']]
    await page.locator('input[type=file]').setInputFiles(xlsxFile(rows, 'missing.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await expect(toast(page, 'missing required columns')).toBeVisible()
    const saved = await api.get('/api/weekly-schedule', { params: { week_start: week, factory: FACTORY } })
    expect(saved).toHaveLength(0)
  })

  test('上傳格式錯誤：資料列內容不合法（日期、負數量）顯示列號錯誤', async ({ page }) => {
    const week = week2034(3)
    await openPage(page, week)
    const rows = [
      ['生產日', '區分', '料號', '名稱', '數量', '備註'],
      ['不是日期', '成品', 'P1', 'n1', 5, null],
      [addDays(week, 1), '成品', 'P2', 'n2', -3, null],
    ]
    await page.locator('input[type=file]').setInputFiles(xlsxFile(rows, 'baddata.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await expect(toast(page, 'Row 2')).toBeVisible()
    await expect(toast(page, '數量 must be >= 0')).toBeVisible()
  })

  test('API 驗證：week_start 不是週一時回 400', async ({ request }) => {
    const { token } = await apiLogin(request)
    const res = await request.post('/api/weekly-schedule/upload', {
      headers: { Authorization: `Bearer ${token}` },
      multipart: {
        week_start: '2034-03-07',
        factory: FACTORY,
        file: xlsxFile(weeklyRows([item('2034-03-07', 0, 1)])),
      },
    })
    expect(res.status()).toBe(400)
    expect((await res.json()).message).toContain('must be a Monday')
  })

  test('編輯：修改箱數並儲存，畫面與 API 皆更新；取消則不變', async ({ page }) => {
    const week = week2034(4)
    const a = item(week, 1, 10, 'EA')
    const b = item(week, 2, 20, 'EB')
    await seedSchedule(api, week, [a, b])
    await openPage(page, week)
    await page.getByRole('button', { name: '查詢', exact: true }).click()

    const rowA = page.getByRole('row').filter({ hasText: a.code })
    await expect(rowA).toBeVisible()

    // 取消不寫入
    await page.getByRole('button', { name: '編輯', exact: true }).click()
    await rowA.getByRole('spinbutton').fill('777')
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await expect(rowA).toContainText('10')
    await expect(rowA).not.toContainText('777')

    // 儲存
    await page.getByRole('button', { name: '編輯', exact: true }).click()
    await rowA.getByRole('spinbutton').fill('15')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, '儲存成功')).toBeVisible()
    await expect(rowA).toContainText('15')
    await expect(page.getByRole('row').filter({ hasText: b.code })).toContainText('20')

    const saved = await api.get('/api/weekly-schedule', { params: { week_start: week, factory: FACTORY } })
    expect(Number(saved.find((r) => r.productCode === a.code).quantity)).toBe(15)
    expect(Number(saved.find((r) => r.productCode === b.code).quantity)).toBe(20)
  })

  test('匯出：Excel 匯出下載 CSV，檔名與內容正確', async ({ page }) => {
    const week = week2034(5)
    const a = item(week, 1, 33, 'XA')
    await seedSchedule(api, week, [a])
    await openPage(page, week)
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.getByRole('row').filter({ hasText: a.code })).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Excel 匯出' }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`生產週排程_${week}_${FACTORY}.csv`)
    const text = fs.readFileSync(await download.path(), 'utf8')
    expect(text).toContain('需求日期,品號,品名,庫位,箱數')
    expect(text).toContain(`${a.date},${a.code},${a.name}`)
    expect(text).toContain(',33')
  })

  test('範本下載：下載該廠區的 xlsx 範本', async ({ page }) => {
    await openPage(page)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '範本下載' }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`weekly_schedule_template_${FACTORY}.xlsx`)
    expect(fs.statSync(await download.path()).size).toBeGreaterThan(100)
    await expect(toast(page, '範本下載成功')).toBeVisible()
  })

  test('分頁：超過每頁筆數時可換頁，也可切換每頁筆數', async ({ page }) => {
    const week = week2034(6)
    const items = Array.from({ length: 25 }, (_, i) => ({
      date: addDays(week, i % 5),
      code: `PG${String(i).padStart(2, '0')}_${Date.now()}`,
      name: `分頁品_${i}`,
      qty: i + 1,
    }))
    await seedSchedule(api, week, items)
    await openPage(page, week)
    await page.getByRole('button', { name: '查詢', exact: true }).click()

    await expect(page.getByText('第 1–20 筆，共 25 筆')).toBeVisible()
    await expect(page.getByText('第 1 / 2 頁')).toBeVisible()
    await expect(page.locator('.schedule-table tbody tr')).toHaveCount(20)
    await page.getByRole('button', { name: '下一頁' }).click()
    await expect(page.getByText('第 2 / 2 頁')).toBeVisible()
    await expect(page.locator('.schedule-table tbody tr')).toHaveCount(5)
    await page.getByLabel('每頁筆數').selectOption('50')
    await expect(page.getByText('第 1 / 1 頁')).toBeVisible()
    await expect(page.locator('.schedule-table tbody tr')).toHaveCount(25)
  })

  test('權限：只有 view 權限的使用者看不到上傳區與編輯鈕', async ({ page, request }) => {
    const week = week2034(7)
    const a = item(week, 1, 5, 'PV')
    await seedSchedule(api, week, [a])
    const cred = await createLimitedUser(api, ['weekly_schedule.view'])
    await loginAs(page, request, cred)

    await openPage(page, week)
    await expect(page.getByRole('heading', { name: '上傳區' })).toHaveCount(0)
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.getByRole('row').filter({ hasText: a.code })).toBeVisible()
    await expect(page.getByRole('button', { name: '編輯', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Excel 匯出' })).toBeVisible()
  })

  test('權限：沒有 weekly_schedule.view 的使用者被導回首頁；API 回 403', async ({ page, request }) => {
    const cred = await createLimitedUser(api, ['semi_product.view'])
    const { token } = await apiLogin(request, cred)
    const res = await apiClient(request, token)
      .get('/api/weekly-schedule', { params: { week_start: week2034(0), factory: FACTORY } })
      .catch((e) => e)
    expect(String(res.message)).toContain('403')

    await loginAs(page, request, cred)
    await page.goto('/weekly-schedule')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '生產週排程表單-匯入' })).toHaveCount(0)
  })
})
