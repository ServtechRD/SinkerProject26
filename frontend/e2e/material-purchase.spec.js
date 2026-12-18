// 物料採購數量表單（/material-purchase/form）與物料採購規劃（/material-purchase）E2E。年份固定 2034。
// 外部 ERP 已關閉：「觸發 ERP」以 mockApi 攔截，驗證送出的請求與成功／失敗提示。
import fs from 'node:fs'
import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import { mockApi, respond } from './support/mock.js'
import {
  PURCHASE_HEADER,
  freezeBrowserTo2034,
  week2034,
  xlsxFile,
  fieldSelect,
  pickWeekInPicker,
  createLimitedUser,
  toast,
} from './support/schedule-material.js'

const FACTORY = '一廠'

/** items：{ code, name, qty, semiName, semiCode, kg, basket, boxes, barrels } */
function purchaseXlsx(items, name = 'purchase.xlsx') {
  return xlsxFile(
    [PURCHASE_HEADER, ...items.map((i) => [i.code, i.name, i.qty, i.semiName ?? '', i.semiCode ?? '', i.kg ?? 0, i.basket ?? 0, i.boxes ?? 0, i.barrels ?? 0])],
    name
  )
}

async function seedPurchase(api, week, items, factory = FACTORY) {
  await api.upload('/api/material-purchase/upload', purchaseXlsx(items), { week_start: week, factory })
  return api.get('/api/material-purchase', { params: { week_start: week, factory } })
}

function item(tag, extra = {}) {
  return { code: uniq(tag), name: `採購品_${tag}`, qty: 40, semiName: '半成品X', semiCode: 'SX01', kg: 12.5, basket: 8, boxes: 4, barrels: 10, ...extra }
}

async function openForm(page, week, factory = FACTORY) {
  await page.goto('/material-purchase/form')
  await expect(page.getByRole('heading', { name: '物料採購數量表單' })).toBeVisible()
  await expect(fieldSelect(page, '廠區').locator('option', { hasText: factory })).toHaveCount(1)
  await fieldSelect(page, '生產週').selectOption(week)
  await fieldSelect(page, '廠區').selectOption(factory)
}

const query = (page) => page.getByRole('button', { name: '查詢', exact: true }).click()

test.describe('物料採購數量表單（/material-purchase/form）', () => {
  let api

  test.beforeEach(async ({ page, request }) => {
    await freezeBrowserTo2034(page)
    api = await loginAs(page, request)
  })

  test('正常載入：2034 年生產週、廠區、上傳區；未查詢不顯示結果', async ({ page }) => {
    await page.goto('/material-purchase/form')
    await expect(page.getByRole('heading', { name: '物料採購數量表單' })).toBeVisible()
    await expect(fieldSelect(page, '生產週')).toHaveValue('2034-03-06')
    await expect(page.getByRole('heading', { name: '上傳區' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '上傳結果' })).toHaveCount(0)
  })

  test('查詢：沒有資料顯示「查無資料」', async ({ page }) => {
    await openForm(page, week2034(20))
    await query(page)
    await expect(page.locator('.material-purchase-empty')).toHaveText('查無資料')
    await expect(page.getByRole('button', { name: 'Excel 匯出 (CSV)' })).toBeDisabled()
  })

  test('Excel 上傳成功：toast、結果表格與 API 資料一致', async ({ page }) => {
    const week = week2034(1)
    const a = item('UA', { qty: 40, kg: 12.5, basket: 8, boxes: 4, barrels: 10 })
    const b = item('UB', { qty: 25, semiName: '', semiCode: '', kg: 0, basket: 0, boxes: 0, barrels: 0 })
    await openForm(page, week)
    await page.locator('input[type=file]').setInputFiles(purchaseXlsx([a, b], 'purchase.xlsx'))
    await expect(page.getByText('purchase.xlsx')).toBeVisible()
    await page.getByRole('button', { name: '上傳', exact: true }).click()

    await expect(toast(page, '成功上傳 2 筆資料')).toBeVisible()
    const rowA = page.getByRole('row').filter({ hasText: a.code })
    await expect(rowA).toContainText(a.name)
    await expect(rowA).toContainText('半成品X')
    await expect(rowA.getByRole('cell').nth(5)).toHaveText('12.5')
    await expect(rowA.getByRole('cell').nth(8)).toHaveText('10')
    await expect(page.getByRole('row').filter({ hasText: b.code })).toContainText('25')

    const saved = await api.get('/api/material-purchase', { params: { week_start: week, factory: FACTORY } })
    expect(saved.map((r) => r.productCode).sort()).toEqual([a.code, b.code].sort())
    expect(Number(saved.find((r) => r.productCode === a.code).kgPerBox)).toBe(12.5)
  })

  test('上傳格式錯誤：非 .xlsx 被前端擋下；缺欄位與資料列錯誤由後端回報且不寫入', async ({ page }) => {
    const week = week2034(2)
    await openForm(page, week)

    await page.locator('input[type=file]').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
    await expect(page.locator('.file-dropzone-error')).toHaveText('請上傳 .xlsx 檔案')
    await expect(page.getByRole('button', { name: '上傳', exact: true })).toBeDisabled()

    // 欄位不足
    await page.locator('input[type=file]').setInputFiles(xlsxFile([['品號', '品名'], ['A', 'a']], 'few.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await expect(toast(page, '9 columns')).toBeVisible()
    await page.getByRole('button', { name: '移除檔案' }).click()

    // 資料列錯誤：品號空白、籃數非數字
    const bad = [
      PURCHASE_HEADER,
      [null, '無品號', 1, '', '', 1, 1, 1, 1],
      ['P2', '籃數錯', 1, '', '', 1, 'abc', 1, 1],
    ]
    await page.locator('input[type=file]').setInputFiles(xlsxFile(bad, 'bad.xlsx'))
    await page.getByRole('button', { name: '上傳', exact: true }).click()
    await expect(toast(page, 'Row 2: 品號 is required')).toBeVisible()
    await expect(toast(page, 'Row 3: 籃數 must be a number')).toBeVisible()

    const saved = await api.get('/api/material-purchase', { params: { week_start: week, factory: FACTORY } })
    expect(saved).toHaveLength(0)
  })

  test('編輯：修改一列的公斤／籃數／箱桶／桶數並儲存；負數被擋；取消不寫入', async ({ page }) => {
    const week = week2034(3)
    const a = item('ED')
    const b = item('EE')
    await seedPurchase(api, week, [a, b])
    await openForm(page, week)
    await query(page)
    const row = page.getByRole('row').filter({ hasText: a.code })
    await expect(row).toBeVisible()

    // 取消
    await row.getByRole('button', { name: '編輯' }).click()
    await row.getByRole('textbox').first().fill('999')
    await row.getByRole('button', { name: '取消' }).click()
    await expect(row.getByRole('cell').nth(5)).toHaveText('12.5')

    // 負數
    await row.getByRole('button', { name: '編輯' }).click()
    await row.getByRole('textbox').first().fill('-2')
    await row.getByRole('button', { name: '儲存' }).click()
    await expect(toast(page, '公斤/箱不可為負')).toBeVisible()

    // 儲存四個欄位
    const boxes = row.getByRole('textbox')
    await boxes.nth(0).fill('20.5')
    await boxes.nth(1).fill('6')
    await boxes.nth(2).fill('3')
    await boxes.nth(3).fill('15')
    await row.getByRole('button', { name: '儲存' }).click()
    await expect(toast(page, '儲存成功')).toBeVisible()
    await expect(row.getByRole('cell').nth(5)).toHaveText('20.5')
    await expect(row.getByRole('cell').nth(8)).toHaveText('15')
    // 另一列不受影響
    await expect(page.getByRole('row').filter({ hasText: b.code }).getByRole('cell').nth(5)).toHaveText('12.5')

    const saved = await api.get('/api/material-purchase', { params: { week_start: week, factory: FACTORY } })
    const sa = saved.find((r) => r.productCode === a.code)
    expect([Number(sa.kgPerBox), Number(sa.basketQuantity), Number(sa.boxesPerBarrel), Number(sa.requiredBarrels)]).toEqual([20.5, 6, 3, 15])
  })

  test('匯出：Excel 匯出 (CSV) 檔名與內容正確', async ({ page }) => {
    const week = week2034(4)
    const a = item('XP')
    await seedPurchase(api, week, [a])
    await openForm(page, week)
    await query(page)
    await expect(page.getByRole('row').filter({ hasText: a.code })).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Excel 匯出 (CSV)' }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`物料採購數量_${week}_${FACTORY}.csv`)
    const text = fs.readFileSync(await download.path(), 'utf8')
    expect(text).toContain('品號,品名,箱數小計,半成品名稱,半成品編號,公斤/箱,籃數,箱/桶,所需桶數')
    expect(text).toContain(`${a.code},${a.name},40,半成品X,SX01,12.5,8,4,10`)
  })

  test('範本下載：下載該廠區的 xlsx 範本', async ({ page }) => {
    await openForm(page, week2034(0))
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '範本下載' }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`material_purchase_template_${FACTORY}.xlsx`)
    expect(fs.statSync(await download.path()).size).toBeGreaterThan(100)
  })

  test('權限：只有 view 權限看不到上傳區與編輯欄；沒有 view 權限被導回首頁', async ({ page, request }) => {
    const week = week2034(5)
    const a = item('PV')
    await seedPurchase(api, week, [a])
    const viewOnly = await createLimitedUser(api, ['material_purchase.view'])
    await loginAs(page, request, viewOnly)
    await openForm(page, week)
    await expect(page.getByRole('heading', { name: '上傳區' })).toHaveCount(0)
    await query(page)
    await expect(page.getByRole('row').filter({ hasText: a.code })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: '操作' })).toHaveCount(0)

    const none = await createLimitedUser(api, ['semi_product.view'])
    const { token } = await apiLogin(request, none)
    const res = await apiClient(request, token)
      .get('/api/material-purchase', { params: { week_start: week, factory: FACTORY } })
      .catch((e) => e)
    expect(String(res.message)).toContain('403')
    await loginAs(page, request, none)
    await page.goto('/material-purchase/form')
    await expect(page).toHaveURL(/\/$/)
  })
})

test.describe('物料採購規劃（/material-purchase）', () => {
  let api
  // 此頁廠區寫死 F1/F2/F3，資料以 F1 準備
  const F = 'F1'

  test.beforeEach(async ({ page, request }) => {
    await freezeBrowserTo2034(page)
    api = await loginAs(page, request)
  })

  async function openList(page, week) {
    await page.goto('/material-purchase')
    await expect(page.getByRole('heading', { name: '物料採購規劃' })).toBeVisible()
    await pickWeekInPicker(page, week)
    await page.locator('#factory-select').selectOption(F)
  }

  test('正常載入：預設為本週（2034-02-27）、廠區 F1，無資料顯示空狀態', async ({ page }) => {
    await page.goto('/material-purchase')
    await expect(page.getByRole('heading', { name: '物料採購規劃' })).toBeVisible()
    await expect(page.getByText('週次 2034-02-27 和工廠 F1 無物料採購資料')).toBeVisible()
    await expect(page.locator('#factory-select option')).toHaveText(['F1', 'F2', 'F3'])
  })

  test('顯示 API 準備的採購資料與「待觸發」狀態', async ({ page }) => {
    const week = week2034(1)
    const a = item('LA')
    const b = item('LB', { qty: 7 })
    await seedPurchase(api, week, [a, b], F)
    await openList(page, week)
    await expect(page.getByText('總計: 2 筆物料採購')).toBeVisible()
    const rowA = page.getByRole('row').filter({ hasText: a.code })
    await expect(rowA).toContainText(a.name)
    await expect(rowA).toContainText('40.00')
    await expect(rowA).toContainText('待觸發')
    await expect(rowA.getByRole('button', { name: '觸發 ERP' })).toBeEnabled()
  })

  test('觸發 ERP（mock）：確認後送出 trigger-erp，顯示 ERP 單號；取消則不送', async ({ page }) => {
    const week = week2034(2)
    const a = item('TA')
    const [saved] = await seedPurchase(api, week, [a], F)
    const calls = await mockApi(page, { 'POST /api/material-purchase/*/trigger-erp': { erpOrderNo: 'ERP-E2E-0001' } })

    await openList(page, week)
    const row = page.getByRole('row').filter({ hasText: a.code })

    // 取消
    await row.getByRole('button', { name: '觸發 ERP' }).click()
    await expect(page.getByRole('alertdialog')).toContainText(`確定要為 ${a.name} (${a.code}) 觸發 ERP 採購訂單嗎？`)
    await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
    expect(calls).toHaveLength(0)

    // 確認
    await row.getByRole('button', { name: '觸發 ERP' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '確認', exact: true }).click()
    await expect(toast(page, 'ERP 訂單建立成功: ERP-E2E-0001')).toBeVisible()
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(calls[0].path).toBe(`/api/material-purchase/${saved.id}/trigger-erp`)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  })

  for (const [name, mock, expected] of [
    ['409 已觸發：顯示後端訊息', respond(409, { message: 'ERP order already triggered（e2e mock）' }), 'ERP order already triggered（e2e mock）'],
    ['403：顯示無權限訊息', respond(403, { message: 'Forbidden' }), '您沒有權限觸發 ERP 訂單'],
    ['ERP 失敗（500 無訊息）：顯示預設失敗訊息', respond(500, {}), '觸發 ERP 訂單失敗'],
    ['ERP 失敗（502 帶訊息）：顯示後端訊息', respond(502, { message: 'ERP 逾時（e2e mock）' }), 'ERP 逾時（e2e mock）'],
  ]) {
    test(`觸發 ERP（mock）失敗情境：${name}`, async ({ page }) => {
      const week = week2034(3)
      const a = item('TF')
      await seedPurchase(api, week, [a], F)
      const calls = await mockApi(page, { 'POST /api/material-purchase/*/trigger-erp': mock })
      await openList(page, week)
      await page.getByRole('row').filter({ hasText: a.code }).getByRole('button', { name: '觸發 ERP' }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: '確認', exact: true }).click()
      await expect(toast(page, expected)).toBeVisible()
      expect(calls).toHaveLength(1)
      await expect(page.getByRole('alertdialog')).toHaveCount(0)
      // 失敗後該列仍為待觸發
      await expect(page.getByRole('row').filter({ hasText: a.code })).toContainText('待觸發')
    })
  }

  test('已觸發的資料顯示 ERP 單號且沒有觸發按鈕（mock 清單，ERP 關閉無法真實造出）', async ({ page }) => {
    const week = week2034(4)
    await mockApi(page, {
      'GET /api/material-purchase': [
        { id: 9001, productCode: 'DONE-1', productName: '已觸發品', quantity: 5, semiProductCode: 'S1', semiProductName: '半', kgPerBox: 1, basketQuantity: 2, boxesPerBarrel: 3, requiredBarrels: 4, isErpTriggered: true, erpOrderNo: 'ERP-DONE-77' },
        { id: 9002, productCode: 'TODO-1', productName: '待觸發品', quantity: 6, isErpTriggered: false, erpOrderNo: null },
      ],
    })
    await openList(page, week)
    const done = page.getByRole('row').filter({ hasText: 'DONE-1' })
    await expect(done).toContainText('已觸發')
    await expect(done).toContainText('已觸發: ERP-DONE-77')
    await expect(done.getByRole('button', { name: '觸發 ERP' })).toHaveCount(0)
    await expect(page.getByRole('row').filter({ hasText: 'TODO-1' }).getByRole('button', { name: '觸發 ERP' })).toBeVisible()
  })

  test('真實後端（不 mock）：後端目前以內建 stub 建單，觸發後列變成已觸發，重複觸發回 409', async ({ page, request }) => {
    // 後端 ErpPurchaseService.createOrder 目前是 TODO stub（回傳自產單號 PO+日期+流水號），不會打外部 ERP
    const week = week2034(5)
    const a = item('RL')
    const [saved] = await seedPurchase(api, week, [a], F)
    await openList(page, week)
    await page.getByRole('row').filter({ hasText: a.code }).getByRole('button', { name: '觸發 ERP' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '確認', exact: true }).click()
    await expect(page.locator('.toast--success')).toContainText(/ERP 訂單建立成功: PO\d{12}/)
    const row = page.getByRole('row').filter({ hasText: a.code })
    await expect(row).toContainText(/已觸發: PO\d{12}/)
    await expect(row.getByRole('button', { name: '觸發 ERP' })).toHaveCount(0)

    const after = await api.get('/api/material-purchase', { params: { week_start: week, factory: F } })
    expect(after.find((r) => r.id === saved.id).isErpTriggered).toBe(true)
    const again = await request.post(`/api/material-purchase/${saved.id}/trigger-erp`, {
      headers: { Authorization: `Bearer ${api.token}` },
    })
    expect(again.status()).toBe(409)
  })

  test('權限：只有 view 權限時「觸發 ERP」按鈕停用', async ({ page, request }) => {
    const week = week2034(6)
    const a = item('PT')
    await seedPurchase(api, week, [a], F)
    const viewOnly = await createLimitedUser(api, ['material_purchase.view'])
    await loginAs(page, request, viewOnly)
    await openList(page, week)
    await expect(page.getByRole('row').filter({ hasText: a.code }).getByRole('button', { name: '觸發 ERP' })).toBeDisabled()
  })
})
