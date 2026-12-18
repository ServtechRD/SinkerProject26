// 半成品提前採購設定（/semi-product、/semi-product/import）E2E：打真實後端。
// 注意：半成品設定是全表覆蓋（上傳會 TRUNCATE），因此每個測試都先以 API 上傳自己的資料。
import fs from 'node:fs'
import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import { mockApi } from './support/mock.js'
import { SEMI_HEADER, xlsxFile, createLimitedUser, toast } from './support/schedule-material.js'

/** items：[{ code, name, days }]，以 API 上傳覆蓋整張表 */
async function seedSemi(api, items) {
  await api.upload('/api/semi-product/upload', xlsxFile([SEMI_HEADER, ...items.map((i) => [i.code, i.name, i.days])]))
  return api.get('/api/semi-product')
}

function mk(n, tag = 'SP') {
  return Array.from({ length: n }, (_, i) => ({ code: uniq(tag), name: `半成品_${tag}_${i}`, days: i + 2 }))
}

const confirmUpload = (page) =>
  page.getByRole('alertdialog').getByRole('button', { name: '確認', exact: true }).click()

test.describe('半成品設定（/semi-product）', () => {
  let api

  test.beforeEach(async ({ page, request }) => {
    api = await loginAs(page, request)
  })

  test('正常載入：表格顯示 API 準備的半成品資料', async ({ page }) => {
    const items = mk(2)
    await seedSemi(api, items)
    await page.goto('/semi-product')
    await expect(page.getByRole('heading', { name: '半成品提前採購設定' })).toBeVisible()
    for (const it of items) {
      const row = page.getByRole('row').filter({ hasText: it.code })
      await expect(row).toContainText(it.name)
      await expect(row).toContainText(String(it.days))
    }
  })

  test('空資料：無半成品時顯示「尚無半成品資料」（以 mock 造出空表）', async ({ page }) => {
    // 上傳不允許空檔，真實後端無法穩定造出空表，故攔截清單 API
    await mockApi(page, { 'GET /api/semi-product': [] })
    await page.goto('/semi-product')
    await expect(page.getByText('尚無半成品資料')).toBeVisible()
  })

  test('Excel 上傳成功：確認對話框後覆蓋全部既有資料', async ({ page }) => {
    const old = mk(2, 'OLD')
    await seedSemi(api, old)
    const fresh = mk(3, 'NEW')

    await page.goto('/semi-product')
    await page.locator('input[type=file]').setInputFiles(
      xlsxFile([SEMI_HEADER, ...fresh.map((i) => [i.code, i.name, i.days])], 'semi.xlsx')
    )
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText('上傳檔案將會取代所有現有的半成品設定資料')
    await confirmUpload(page)

    await expect(toast(page, '成功上傳 3 筆半成品資料')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: fresh[0].code })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: old[0].code })).toHaveCount(0)
    const saved = await api.get('/api/semi-product')
    expect(saved.map((p) => p.productCode).sort()).toEqual(fresh.map((p) => p.code).sort())
  })

  test('Excel 上傳：在確認對話框按取消不會上傳', async ({ page }) => {
    const old = mk(1, 'KEEP')
    await seedSemi(api, old)
    await page.goto('/semi-product')
    await page.locator('input[type=file]').setInputFiles(xlsxFile([SEMI_HEADER, ['NEWX', 'n', 3]], 'semi.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    const saved = await api.get('/api/semi-product')
    expect(saved.map((p) => p.productCode)).toEqual([old[0].code])
  })

  test('上傳格式錯誤：此頁只收 .xlsx，csv 被擋下', async ({ page }) => {
    await seedSemi(api, mk(1))
    await page.goto('/semi-product')
    await page.locator('input[type=file]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('品號,品名,提前日數\nA,a,1') })
    await expect(page.locator('.file-dropzone-error')).toHaveText('僅支援 .xlsx 檔案')
    await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()
  })

  test('上傳內容錯誤：提前日數非數字，顯示後端列號錯誤且既有資料不變', async ({ page }) => {
    const old = mk(1, 'SAFE')
    await seedSemi(api, old)
    await page.goto('/semi-product')
    await page.locator('input[type=file]').setInputFiles(xlsxFile([SEMI_HEADER, ['A1', 'a1', 'abc']], 'bad.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await confirmUpload(page)
    await expect(toast(page, 'Row 2')).toBeVisible()
    const saved = await api.get('/api/semi-product')
    expect(saved.map((p) => p.productCode)).toEqual([old[0].code])
  })

  test('行內編輯：修改提前日數按 Enter 儲存，API 同步更新', async ({ page }) => {
    const [it] = await seedSemi(api, [{ code: uniq('ED'), name: '編輯用', days: 3 }])
    await page.goto('/semi-product')
    const row = page.getByRole('row').filter({ hasText: it.productCode })
    await row.getByRole('button', { name: '編輯提前日數，當前值：3' }).click()
    const input = row.getByLabel('編輯提前日數')
    await input.fill('9')
    await input.press('Enter')
    await expect(toast(page, '提前日數更新成功')).toBeVisible()
    await expect(row.getByRole('button', { name: '編輯提前日數，當前值：9' })).toBeVisible()
    const saved = await api.get('/api/semi-product')
    expect(saved.find((p) => p.id === it.id).advanceDays).toBe(9)
  })

  test('行內編輯驗證：0 與空值顯示錯誤，Esc 取消後資料不變', async ({ page }) => {
    const [it] = await seedSemi(api, [{ code: uniq('EV'), name: '驗證用', days: 4 }])
    await page.goto('/semi-product')
    const row = page.getByRole('row').filter({ hasText: it.productCode })
    await row.getByRole('button', { name: '編輯提前日數，當前值：4' }).click()
    const input = row.getByLabel('編輯提前日數')
    await input.fill('0')
    await input.press('Enter')
    await expect(row.getByText('提前日數必須為正整數')).toBeVisible()
    await input.fill('')
    await input.press('Enter')
    await expect(row.getByText('提前日數不可為空')).toBeVisible()
    await input.fill('abc')
    await input.press('Enter')
    await expect(row.getByText('請輸入有效的數字')).toBeVisible()
    await input.press('Escape')
    await expect(row.getByRole('button', { name: '編輯提前日數，當前值：4' })).toBeVisible()
    const saved = await api.get('/api/semi-product')
    expect(saved.find((p) => p.id === it.id).advanceDays).toBe(4)
  })

  test('範本下載：下載 semi_product_template.xlsx', async ({ page }) => {
    await seedSemi(api, mk(1))
    await page.goto('/semi-product')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '下載範本' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('semi_product_template.xlsx')
    expect(fs.statSync(await download.path()).size).toBeGreaterThan(100)
  })
})

test.describe('半成品設定表單-匯入（/semi-product/import）', () => {
  let api

  test.beforeEach(async ({ page, request }) => {
    api = await loginAs(page, request)
  })

  test('正常載入：標題、上傳區、目前設定表格', async ({ page }) => {
    const items = mk(2)
    await seedSemi(api, items)
    await page.goto('/semi-product/import')
    await expect(page.getByRole('heading', { name: '半成品提前採購設定表單-匯入' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '上傳區' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '目前半成品提前採購設定' })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: items[0].code })).toContainText(String(items[0].days))
    await expect(page.getByRole('row').filter({ hasText: items[1].code })).toContainText(String(items[1].days))
  })

  test('CSV 上傳成功：此頁可收 .csv 並覆蓋資料', async ({ page }) => {
    await seedSemi(api, mk(1, 'BEFORE'))
    const a = uniq('CS')
    const b = uniq('CS')
    await page.goto('/semi-product/import')
    await page.locator('input[type=file]').setInputFiles({
      name: 'semi.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(`品號,品名,提前日數\n${a},甲,3\n${b},乙,5\n`),
    })
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await confirmUpload(page)
    await expect(toast(page, '成功上傳 2 筆半成品資料')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: a })).toContainText('3')
    await expect(page.getByRole('row').filter({ hasText: b })).toContainText('5')
    expect(await api.get('/api/semi-product')).toHaveLength(2)
  })

  test('Excel 上傳成功', async ({ page }) => {
    await seedSemi(api, mk(1, 'BEFORE'))
    const fresh = mk(2, 'XL')
    await page.goto('/semi-product/import')
    await page.locator('input[type=file]').setInputFiles(
      xlsxFile([SEMI_HEADER, ...fresh.map((i) => [i.code, i.name, i.days])], 'semi.xlsx')
    )
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await confirmUpload(page)
    await expect(toast(page, '成功上傳 2 筆半成品資料')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: fresh[1].code })).toBeVisible()
  })

  test('上傳格式錯誤：不支援的副檔名、CSV 欄位不足、提前日數非正整數', async ({ page }) => {
    const old = mk(1, 'STAY')
    await seedSemi(api, old)
    await page.goto('/semi-product/import')

    // 前端擋副檔名
    await page.locator('input[type=file]').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
    await expect(page.locator('.file-dropzone-error')).toHaveText('僅支援 .csv 或 .xlsx 檔案')
    await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()

    // 後端：欄位不足
    await page.locator('input[type=file]').setInputFiles({ name: 'few.csv', mimeType: 'text/csv', buffer: Buffer.from('品號,品名,提前日數\nA,a\n') })
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await confirmUpload(page)
    await expect(toast(page, 'expected 3 columns')).toBeVisible()

    // 後端：提前日數為 0
    await page.getByRole('button', { name: '移除檔案' }).click()
    await page.locator('input[type=file]').setInputFiles({ name: 'zero.csv', mimeType: 'text/csv', buffer: Buffer.from('品號,品名,提前日數\nA,a,0\n') })
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await confirmUpload(page)
    await expect(toast(page, 'advance_days must be positive')).toBeVisible()

    const saved = await api.get('/api/semi-product')
    expect(saved.map((p) => p.productCode)).toEqual([old[0].code])
  })

  test('全部編輯：修改多筆後儲存，API 同步更新', async ({ page }) => {
    const items = await seedSemi(api, mk(2, 'ALL'))
    await page.goto('/semi-product/import')
    await page.getByRole('button', { name: '編輯', exact: true }).click()
    const inputs = page.getByLabel('編輯提前日數')
    await expect(inputs).toHaveCount(2)
    await inputs.nth(0).fill('11')
    await inputs.nth(1).fill('12')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, '提前日數更新成功')).toBeVisible()
    const saved = await api.get('/api/semi-product')
    expect(saved.map((p) => p.advanceDays).sort()).toEqual([11, 12])
    expect(saved.map((p) => p.id).sort()).toEqual(items.map((p) => p.id).sort())
  })

  test('全部編輯驗證：空值與 0 擋下；未變更顯示「沒有變更」；取消還原', async ({ page }) => {
    const items = await seedSemi(api, mk(1, 'VAL'))
    await page.goto('/semi-product/import')

    await page.getByRole('button', { name: '編輯', exact: true }).click()
    const input = page.getByLabel('編輯提前日數')
    await input.fill('')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, '提前日數不可為空')).toBeVisible()
    await expect(page.locator('.edit-error')).toHaveText('提前日數不可為空')
    await input.fill('0')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(page.locator('.edit-error')).toHaveText('提前日數必須為正整數')

    // 還原成原值再存 → 沒有變更
    await input.fill(String(items[0].advanceDays))
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(toast(page, '沒有變更')).toBeVisible()

    // 取消
    await page.getByRole('button', { name: '編輯', exact: true }).click()
    await page.getByLabel('編輯提前日數').fill('88')
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await expect(page.getByLabel('編輯提前日數')).toHaveCount(0)
    expect((await api.get('/api/semi-product'))[0].advanceDays).toBe(items[0].advanceDays)
  })

  test('匯出：Excel 匯出 (CSV) 下載檔名與內容正確', async ({ page }) => {
    const items = mk(2, 'EXP')
    await seedSemi(api, items)
    await page.goto('/semi-product/import')
    await expect(page.getByRole('row').filter({ hasText: items[0].code })).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Excel 匯出 (CSV)' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('半成品提前採購設定.csv')
    const text = fs.readFileSync(await download.path(), 'utf8')
    expect(text).toContain('品號,品名,提前日數')
    for (const it of items) expect(text).toContain(`${it.code},${it.name},${it.days}`)
  })

  test('範本下載與重新整理：重新整理會載入 API 後來更新的資料', async ({ page }) => {
    const first = mk(1, 'R1')
    await seedSemi(api, first)
    await page.goto('/semi-product/import')
    await expect(page.getByRole('row').filter({ hasText: first[0].code })).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '範本下載' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('semi_product_template.xlsx')

    const second = mk(1, 'R2')
    await seedSemi(api, second)
    await page.getByRole('button', { name: '重新整理' }).click()
    await expect(page.getByRole('row').filter({ hasText: second[0].code })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: first[0].code })).toHaveCount(0)
  })

  test('權限：只有 view 權限看不到上傳鈕與編輯鈕；沒有 view 權限被導回首頁', async ({ page, request }) => {
    await seedSemi(api, mk(1, 'PERM'))
    const viewOnly = await createLimitedUser(api, ['semi_product.view'])
    await loginAs(page, request, viewOnly)
    await page.goto('/semi-product/import')
    await expect(page.getByRole('heading', { name: '半成品提前採購設定表單-匯入' })).toBeVisible()
    await expect(page.getByRole('button', { name: '上傳', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '編輯', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Excel 匯出 (CSV)' })).toBeVisible()

    const none = await createLimitedUser(api, ['weekly_schedule.view'])
    const { token } = await apiLogin(request, none)
    const res = await apiClient(request, token).get('/api/semi-product').catch((e) => e)
    expect(String(res.message)).toContain('403')
    await loginAs(page, request, none)
    await page.goto('/semi-product/import')
    await expect(page).toHaveURL(/\/$/)
  })
})
