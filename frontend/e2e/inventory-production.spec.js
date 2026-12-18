// 庫存銷量預估量整合表單（/inventory-integration）與預估總表（/production-plan）
// 資料全由 API 建立（2033 年兩個月：銷售＋禮品上傳含備註 → 關帳 → 生管存兩個版本），不使用 mock。
import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import {
  PRODUCTS,
  PLANNER,
  VERSION_REASON,
  SALES_REMARK,
  SALES_REMARK_711,
  GIFT_REMARK,
  ensureData,
  createInventoryVersion,
  sleepForVersion,
} from './support/inventory-production.js'

const rowOf = (page, product) => page.getByRole('row').filter({ hasText: product.code })

test.beforeEach(async () => {
  // 庫存版本字串只到秒；測試之間隔 1.1 秒，避免同一個月份兩個版本撞名
  await sleepForVersion()
})

test.describe('庫存銷量預估量整合表單', () => {
  let api
  test.beforeEach(async ({ page, request }) => {
    api = await loginAs(page, request)
    await ensureData(api)
    await page.goto('/inventory-integration')
    await expect(page.getByRole('heading', { name: '庫存銷量預估量整合表單' })).toBeVisible()
  })

  async function queryMonth(page, month = '2033-01') {
    await page.getByRole('textbox', { name: '查詢月份' }).fill(month)
    await page.getByRole('button', { name: '查詢', exact: true }).click()
  }

  test('依月份查詢：顯示品項、ERP 數值與計算結果、業務備註含年份與禮品標籤', async ({ page }) => {
    await expect(page.getByText('請選擇查詢條件後點擊「查詢」顯示結果')).toBeVisible()
    await queryMonth(page)
    await expect(page.getByText('查詢成功')).toBeVisible()
    await expect(page.getByText('筆數: 3')).toBeVisible()

    // A 品：預估量 = 生管最新版 19（全聯 16 + 7-11 3）；生產小計 = 19 - 結存 100 - 銷貨 50
    const a = rowOf(page, PRODUCTS.A)
    await expect(a.getByRole('cell').nth(5)).toHaveText('50.00') // 銷貨數量
    await expect(a.getByRole('cell').nth(6)).toHaveText('100.00') // 結存
    await expect(a.getByRole('cell').nth(7)).toHaveText('19.00') // 預估量
    await expect(a.getByRole('cell').nth(8)).toHaveText('-131.00') // 生產小計
    await expect(a.getByRole('cell').nth(9)).toHaveText('0.00') // 修改後小計尚未填
    await expect(rowOf(page, PRODUCTS.B).getByRole('cell').nth(7)).toHaveText('20.00')
    await expect(rowOf(page, PRODUCTS.C).getByRole('cell').nth(7)).toHaveText('9.00')

    // 業務備註：最多直接顯示 2 則（銷售在前、禮品在後），其餘收合
    await expect(a.getByText('[全聯/2033年1月]', { exact: true })).toBeVisible()
    await expect(a.getByText(SALES_REMARK(1))).toBeVisible()
    await expect(a.getByText('[全聯/2033年1月/禮品]', { exact: true })).toBeVisible()
    await expect(a.getByText(GIFT_REMARK(1))).toBeVisible()
    await a.getByRole('button', { name: '＋1 則' }).click()
    const dialog = page.getByRole('dialog', { name: '備註' })
    await expect(dialog.getByText('[7-11/2033年1月]', { exact: true })).toBeVisible()
    await expect(dialog.getByText(SALES_REMARK_711(1))).toBeVisible()
    await expect(dialog.getByText('[全聯/2033年1月/禮品]', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '關閉' }).click()
    await expect(dialog).toBeHidden()

    // 沒有備註的品項顯示「-」
    await expect(rowOf(page, PRODUCTS.B).getByRole('cell').last()).toHaveText('-')
  })

  test('版本編輯：填修改後小計並儲存版本，產生新版次且數值保存', async ({ page }) => {
    await queryMonth(page)
    await expect(page.getByText('筆數: 3')).toBeVisible()

    await page.getByRole('button', { name: '版本編輯' }).click()
    await rowOf(page, PRODUCTS.A).getByPlaceholder('修改後小計').fill('88.5')
    await rowOf(page, PRODUCTS.B).getByPlaceholder('修改後小計').fill('70')
    // 記下來源版本（查詢剛產生的最新版本）與其資料，儲存後必須維持不變
    const [sourceVersion] = await api.get('/api/inventory-integration/versions', { params: { month: '2033-01' } })
    const subtotalsOf = async (version) =>
      (await api.get('/api/inventory-integration', { params: { version } }))
        .map((r) => [r.productCode ?? r.product_code, r.modifiedSubtotal ?? r.modified_subtotal ?? null])
    const sourceBefore = await subtotalsOf(sourceVersion)
    // 版本字串只到秒：確保「查詢產生的版本」與「儲存複製的新版本」不同秒
    await sleepForVersion()
    await page.getByRole('button', { name: '儲存版本' }).click()

    await expect(page.getByText(/已建立新版次：/)).toBeVisible()
    // 儲存後自動切到「查詢特定版本」並載入新版本
    await expect(page.getByRole('radio', { name: '查詢特定版本' })).toBeChecked()
    const newVersion = await page.getByLabel('選擇版本').inputValue()
    expect(newVersion).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    await expect(rowOf(page, PRODUCTS.A).getByRole('cell').nth(9)).toHaveText('88.50')
    await expect(rowOf(page, PRODUCTS.B).getByRole('cell').nth(9)).toHaveText('70.00')
    await expect(rowOf(page, PRODUCTS.C).getByRole('cell').nth(9)).toHaveText('0.00')
    await expect(page.getByRole('button', { name: '版本編輯' })).toBeVisible()

    // 以 API 驗證新版本確實存了修改後小計
    const rows = await api.get('/api/inventory-integration', { params: { version: newVersion } })
    const sub = Object.fromEntries(
      rows.map((r) => [r.productCode ?? r.product_code, r.modifiedSubtotal ?? r.modified_subtotal ?? null])
    )
    expect(Number(sub[PRODUCTS.A.code])).toBe(88.5)
    expect(Number(sub[PRODUCTS.B.code])).toBe(70)
    expect(sub[PRODUCTS.C.code]).toBeNull()

    // 修改值只寫進新版本，來源版本不可被改動
    expect(newVersion).not.toBe(sourceVersion)
    expect(await subtotalsOf(sourceVersion)).toEqual(sourceBefore)
  })

  test('版本編輯：格式錯誤的修改後小計被擋下，取消後不儲存', async ({ page }) => {
    await queryMonth(page)
    await expect(page.getByText('筆數: 3')).toBeVisible()
    const versionsBefore = await api.get('/api/inventory-integration/versions')

    await page.getByRole('button', { name: '版本編輯' }).click()
    await rowOf(page, PRODUCTS.A).getByPlaceholder('修改後小計').fill('12.345')
    await page.getByRole('button', { name: '儲存版本' }).click()
    await expect(page.getByText(/格式錯誤：最多 10 位整數，2 位小數/)).toBeVisible()
    // 仍在編輯模式、沒有新版本
    await expect(page.getByRole('button', { name: '儲存版本' })).toBeVisible()
    expect(await api.get('/api/inventory-integration/versions')).toEqual(versionsBefore)

    await page.getByRole('button', { name: '取消' }).click()
    await expect(page.getByRole('button', { name: '版本編輯' })).toBeVisible()
    await expect(rowOf(page, PRODUCTS.A).getByRole('cell').nth(9)).toHaveText('0.00')
  })

  test('查詢特定版本：選擇既有版本載入資料；未選版本時查詢鈕停用', async ({ page }) => {
    const { version, rows } = await createInventoryVersion(api)
    await page.reload()
    await page.getByRole('radio', { name: '查詢特定版本' }).check()
    const query = page.getByRole('button', { name: '查詢', exact: true })
    await expect(query).toBeDisabled()
    await page.getByLabel('選擇版本').selectOption(version)
    await expect(query).toBeEnabled()
    await query.click()
    await expect(page.getByText(`筆數: ${rows.length}`)).toBeVisible()
    await expect(rowOf(page, PRODUCTS.A).getByRole('cell').nth(7)).toHaveText('19.00')
  })

  test('結存查詢起訖超過 4 個月：顯示錯誤且不送出查詢', async ({ page }) => {
    const queried = []
    page.on('request', (req) => {
      if (req.url().includes('/api/inventory-integration') && !req.url().includes('/versions')) queried.push(req.url())
    })
    await page.getByRole('textbox', { name: '查詢月份' }).fill('2033-01')
    await page.getByLabel('結存查詢結束日').fill('2033-06-30')
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.getByText('結存查詢起始日期與結存查詢結束日期最多只能查詢 4 個月')).toBeVisible()
    expect(queried).toHaveLength(0)
    await expect(page.getByText('請選擇查詢條件後點擊「查詢」顯示結果')).toBeVisible()
  })

  test('查無銷售預估資料的月份：查詢成功但無資料列', async ({ page }) => {
    await queryMonth(page, '2033-09')
    await expect(page.getByText('請選擇查詢條件後點擊「查詢」顯示結果')).toBeVisible()
    await expect(page.getByRole('table')).toHaveCount(0)
  })
})

test.describe('預估總表', () => {
  let api
  let inv // { version }
  test.beforeEach(async ({ page, request }) => {
    api = await loginAs(page, request)
    await ensureData(api)
    inv = await createInventoryVersion(api)
    await page.goto('/production-plan')
    await expect(page.getByRole('heading', { name: '預估總表', level: 1 })).toBeVisible()
  })

  async function queryRange(page, start = '2033-01', end = '2033-02') {
    await page.getByLabel('查詢起始月份').fill(start)
    await page.getByLabel('查詢結束月份').fill(end)
    await page.getByRole('button', { name: '查詢', exact: true }).click()
  }

  async function queryAndPick(page) {
    await queryRange(page)
    await expect(page.getByLabel('版本')).toBeVisible()
    await page.getByLabel('版本').selectOption(inv.version)
    await expect(rowOf(page, PRODUCTS.A)).toBeVisible()
  }

  test('依月份區間與庫存版本查詢：表頭、數量與差異正確', async ({ page }) => {
    await expect(page.getByText('請選擇查詢起始月份、查詢結束月份（最多 4 個月）後按「查詢」。')).toBeVisible()
    await queryAndPick(page)

    // 表頭：兩個月份欄、所有通路合計、備註欄
    for (const h of ['庫位', '中類名稱', '貨品規格', '所有通路合計', '原始預估', '差異', '業務備註', '生管備註']) {
      await expect(page.getByRole('columnheader', { name: h, exact: true })).toBeVisible()
    }
    await expect(page.getByRole('columnheader', { name: '2033/01' }).first()).toBeVisible()
    await expect(page.getByRole('columnheader', { name: '2033/02' }).first()).toBeVisible()
    await expect(page.getByRole('columnheader', { name: '全聯', exact: true })).toBeVisible()

    // 儲存格由尾端往前：生管備註(-1)、業務備註(-2)、差異(-3)、原始預估(-4)、合計 Total(-5)、2 月合計(-6)、1 月合計(-7)
    const cell = (product, fromEnd) => rowOf(page, product).getByRole('cell').nth(-fromEnd)
    // A：1 月 19（上一版 17）、2 月 27 → 合計 46、原始預估 44、差異 -2
    await expect(cell(PRODUCTS.A, 7)).toHaveText('19')
    await expect(cell(PRODUCTS.A, 6)).toHaveText('27')
    await expect(cell(PRODUCTS.A, 5)).toHaveText('46')
    await expect(cell(PRODUCTS.A, 4)).toHaveText('44')
    await expect(cell(PRODUCTS.A, 3)).toHaveText('-2')
    // B、C：兩版相同 → 差異 0
    await expect(cell(PRODUCTS.B, 5)).toHaveText('40')
    await expect(cell(PRODUCTS.B, 3)).toHaveText('0')
    await expect(cell(PRODUCTS.C, 5)).toHaveText('18')
    await expect(cell(PRODUCTS.C, 3)).toHaveText('0')
  })

  test('生管備註欄顯示每列生管備註（跨月以「；」串接），不是整版修改原因', async ({ page }) => {
    await queryAndPick(page)
    const planner = (product) => rowOf(page, product).getByRole('cell').last()

    // A 兩個月都有 → 依月份串接
    await expect(planner(PRODUCTS.A)).toHaveText(`${PLANNER.A1}；${PLANNER.A2}`)
    // B 只有 1 月 → 單筆、無分號
    await expect(planner(PRODUCTS.B)).toHaveText(PLANNER.B1)
    // C 沒有生管備註
    await expect(planner(PRODUCTS.C)).toHaveText('-')
    // 整版的「本版修改原因」不得出現在生管備註欄
    await expect(page.getByRole('table')).not.toContainText(VERSION_REASON)
  })

  test('業務備註標籤含年份，禮品加 /禮品；超過 2 則可展開', async ({ page }) => {
    await queryAndPick(page)
    const a = rowOf(page, PRODUCTS.A)
    await expect(a.getByText('[全聯/2033年1月]', { exact: true })).toBeVisible()
    await expect(a.getByText('[全聯/2033年1月/禮品]', { exact: true })).toBeVisible()
    // 1 月 3 則 + 2 月 3 則，直接顯示 2 則 → ＋4 則
    await a.getByRole('button', { name: '＋4 則' }).click()
    const dialog = page.getByRole('dialog', { name: '備註' })
    for (const n of [1, 2]) {
      await expect(dialog.getByText(`[全聯/2033年${n}月]`, { exact: true })).toBeVisible()
      await expect(dialog.getByText(`[全聯/2033年${n}月/禮品]`, { exact: true })).toBeVisible()
      await expect(dialog.getByText(`[7-11/2033年${n}月]`, { exact: true })).toBeVisible()
      await expect(dialog.getByText(SALES_REMARK(n))).toBeVisible()
      await expect(dialog.getByText(GIFT_REMARK(n))).toBeVisible()
      await expect(dialog.getByText(SALES_REMARK_711(n))).toBeVisible()
    }
    await dialog.getByRole('button', { name: '關閉' }).click()
    await expect(dialog).toBeHidden()
    // 沒有業務備註的品項
    await expect(rowOf(page, PRODUCTS.B).getByRole('cell').nth(-2)).toHaveText('-')
  })

  test('Excel 匯出：下載檔名與內容含業務備註（年份、/禮品）與生管備註', async ({ page }) => {
    await queryAndPick(page)
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Excel 匯出' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('預估總表_203301_203302.csv')
    const text = fs.readFileSync(await download.path(), 'utf-8')

    expect(text.startsWith('﻿')).toBe(true)
    const header = text.split('\n')[0]
    expect(header).toContain('全聯 2033/01')
    expect(header).toContain('所有通路合計 Total')
    expect(header.endsWith('業務備註,生管備註')).toBe(true)
    // A 品列：品號、串接後的生管備註、業務備註標籤
    expect(text).toContain(PRODUCTS.A.code)
    expect(text).toContain(`${PLANNER.A1}；${PLANNER.A2}`)
    expect(text).toContain('[全聯/2033年1月] ' + SALES_REMARK(1))
    expect(text).toContain('[全聯/2033年2月/禮品] ' + GIFT_REMARK(2))
    expect(text).not.toContain(VERSION_REASON)
    await expect(page.getByText('已匯出 CSV')).toBeVisible()
  })

  test('查詢區間超過 4 個月：顯示提示、不送出版本查詢', async ({ page }) => {
    const requests = []
    page.on('request', (req) => {
      if (req.url().includes('/api/production-plan')) requests.push(req.url())
    })
    await page.getByLabel('查詢起始月份').fill('2033-01')
    await page.getByLabel('查詢結束月份').fill('2033-06')
    await expect(page.locator('.production-hint--error')).toHaveText('查詢區間最多 4 個月')
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(page.getByText('查詢區間最多 4 個月').first()).toBeVisible()
    expect(requests).toHaveLength(0)
    await expect(page.getByRole('heading', { name: '預估總表', level: 2 })).toHaveCount(0)
  })

  test('起始月份晚於結束月份：後端拒絕並顯示錯誤', async ({ page }) => {
    await queryRange(page, '2033-03', '2033-01')
    await expect(page.getByText('start_month must not be after end_month')).toBeVisible()
  })

  test('區間內沒有庫存整合版本：顯示空狀態、無版本選單', async ({ page }) => {
    await queryRange(page, '2033-05', '2033-06')
    await expect(page.getByText('請生管設定結束新增查詢月份的銷售預估量表單')).toBeVisible()
    await expect(page.getByLabel('版本')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Excel 匯出' })).toHaveCount(0)
  })

  test('切換庫存版本會重新載入該版本資料', async ({ page }) => {
    const second = await createInventoryVersion(api)
    expect(second.version).not.toBe(inv.version)
    await queryRange(page)
    await expect(page.getByLabel('版本')).toBeVisible()
    // 兩個版本都出現在選單中（最新在前）
    const options = await page.getByLabel('版本').locator('option').allTextContents()
    expect(options).toEqual(expect.arrayContaining([inv.version, second.version]))
    expect(options.indexOf(second.version)).toBeLessThan(options.indexOf(inv.version))
    await page.getByLabel('版本').selectOption(inv.version)
    await expect(page.getByLabel('版本')).toHaveValue(inv.version)
    await expect(rowOf(page, PRODUCTS.A)).toBeVisible()
  })
})

test.describe('權限', () => {
  // 建立「業務」角色的使用者（沒有庫存整合與預估總表權限），用真實登入
  async function loginAsSales(page, request) {
    const { token } = await apiLogin(request)
    const admin = apiClient(request, token)
    const { roles } = await admin.get('/api/roles')
    const salesRole = roles.find((r) => r.code === 'sales')
    const username = uniq('e2esales').replace(/[^a-zA-Z0-9_]/g, '_')
    await admin.post('/api/users', {
      username,
      email: `${username}@example.com`,
      password: 'Passw0rd1',
      fullName: 'E2E 業務',
      roleId: salesRole.id,
      channels: ['全聯'],
    })
    return loginAs(page, request, { username, password: 'Passw0rd1' })
  }

  test('沒有權限的使用者：側邊欄無入口，直接進入兩個頁面都被導回儀表板', async ({ page, request }) => {
    await loginAsSales(page, request)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '儀表板' })).toBeVisible()
    await expect(page.getByRole('link', { name: '庫存銷量預估量整合表單' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '預估總表' })).toHaveCount(0)

    for (const path of ['/inventory-integration', '/production-plan']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: '儀表板' })).toBeVisible()
      await expect(page).not.toHaveURL(new RegExp(path))
      await expect(page.getByRole('button', { name: '查詢', exact: true })).toHaveCount(0)
    }
  })

  test('沒有權限的使用者直接呼叫 API 會被後端 403 拒絕', async ({ page, request }) => {
    const sales = await loginAsSales(page, request)
    const headers = { Authorization: `Bearer ${sales.token}` }
    for (const url of [
      '/api/inventory-integration?month=203301',
      '/api/inventory-integration/versions',
      '/api/production-plan/versions?start_month=203301&end_month=203302',
    ]) {
      expect((await request.get(url, { headers })).status(), url).toBe(403)
    }
  })
})
