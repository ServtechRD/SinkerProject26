// 銷售預估量表單（生管彙總 /sales-forecast）與預估整合（/sales-forecast/integration）
// 資料全部走真實 API 建立（月份設定、CSV 上傳含業務備註、關帳）；只在「後端缺少端點」處攔截（見整合頁區塊）。
// 月份只用 2032 年；setup 為冪等，已結束的月份重跑時直接沿用，因此版本相關斷言一律用相對值。
import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import { mockApi } from './support/mock.js'
import { ensureClosedMonth, ensureOpenMonth } from './support/forecast-list.js'

const M_DISPLAY = '203201' // 顯示／匯出／備註標籤
const M_EDIT = '203202' // 編輯儲存新版本
const M_OPEN = '203203' // 未結束
const M_INTEG = '203204' // 整合頁

const r = (code, qty, remark = '') => ({ code, qty, remark })

/**
 * 各月份共用的資料（合併後的第 1 版）：
 * 133AN001 愛買20 全聯10 → 30；133AN002 全聯5+禮品3 → 8；133AN003 愛買7；133AN004 愛買1 全聯2+禮品1 → 4
 */
const DATA = {
  sales: {
    愛買: [r('133AN001', 20), r('133AN003', 7, '愛買備註C'), r('133AN004', 1, '愛買備註D')],
    全聯: [r('133AN001', 10, '全聯備註A'), r('133AN002', 5), r('133AN004', 2, '全聯備註D')],
  },
  gift: {
    全聯: [r('133AN002', 3, '全聯禮品備註B'), r('133AN004', 1, '全聯禮品備註D')],
  },
}

async function adminApi(request) {
  const { token } = await apiLogin(request)
  return apiClient(request, token)
}

/** 開啟生管表單、選月份並查詢（版本取預設最新版或指定版） */
async function openAndQuery(page, month, versionNo) {
  await page.goto('/sales-forecast')
  await expect(page.getByRole('heading', { name: '銷售預估量表單' })).toBeVisible()
  await page.getByLabel('月份').selectOption(month)
  const versionSelect = page.getByLabel('版本')
  await expect(versionSelect).toBeEnabled()
  // 版本清單非同步載入，等預設版本被選上
  await expect(versionSelect).not.toHaveValue('')
  if (versionNo != null) await versionSelect.selectOption(String(versionNo))
  await page.getByRole('button', { name: '查詢', exact: true }).click()
  await expect(page.getByRole('heading', { name: '總體銷售預估量表單結果' })).toBeVisible()
}

/** 讀表頭文字，用欄名找欄位索引（固定 5 欄 + 14 通路 + 小計等，td 與 th 同序） */
async function headerIndex(page) {
  const heads = (await page.locator('thead th').allTextContents()).map((t) => t.replace(/[↑↓]/g, '').trim())
  const idx = (name) => {
    const i = heads.indexOf(name)
    expect(i, `找不到表頭 ${name}`).toBeGreaterThanOrEqual(0)
    return i
  }
  return {
    channel: idx,
    original: idx('原小計'),
    after: idx('更改後小計'),
    diff: idx('差異'),
    salesRemark: heads.findIndex((t) => t.startsWith('業務備註')),
    plannerRemark: heads.findIndex((t) => t.startsWith('生管備註')),
  }
}

function rowOf(page, code) {
  return page.locator('tbody tr').filter({ has: page.getByRole('cell', { name: code, exact: true }) })
}

test.describe('銷售預估量表單（生管彙總）', () => {
  test('顯示各通路數量、原小計/更改後小計/差異與業務備註標籤（含禮品）', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_DISPLAY, DATA)
    await openAndQuery(page, M_DISPLAY, 1)

    const h = await headerIndex(page)
    const cell = (code, i) => rowOf(page, code).locator('td').nth(i)

    // 133AN001：愛買 20、全聯 10；第 1 版原小計 = 更改後小計、差異 0
    await expect(cell('133AN001', h.channel('愛買'))).toHaveText('20')
    await expect(cell('133AN001', h.channel('全聯'))).toHaveText('10')
    await expect(cell('133AN001', h.original)).toHaveText('30')
    await expect(cell('133AN001', h.after)).toHaveText('30')
    await expect(cell('133AN001', h.diff)).toHaveText('0')
    await expect(cell('133AN001', h.salesRemark)).toContainText('[全聯/2032年1月] 全聯備註A')

    // 133AN002：銷售 5 + 禮品 3 合併為全聯 8；備註來自禮品上傳，標籤加 /禮品
    await expect(cell('133AN002', h.channel('全聯'))).toHaveText('8')
    await expect(cell('133AN002', h.after)).toHaveText('8')
    await expect(cell('133AN002', h.salesRemark)).toContainText('[全聯/2032年1月/禮品] 全聯禮品備註B')

    // 133AN003：只有愛買 7
    await expect(cell('133AN003', h.channel('愛買'))).toHaveText('7')
    await expect(cell('133AN003', h.salesRemark)).toContainText('[愛買/2032年1月] 愛買備註C')
    await expect(cell('133AN003', h.channel('全聯'))).toHaveText('0')

    // 第 1 版沒有生管備註
    await expect(cell('133AN001', h.plannerRemark)).toHaveText('-')
  })

  test('業務備註超過 2 則時收合為「＋N 則」，點開可看全部標籤', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_DISPLAY, DATA)
    await openAndQuery(page, M_DISPLAY, 1)

    // 133AN004 有 愛買、全聯、全聯禮品 三則備註
    const remarkCell = rowOf(page, '133AN004').locator('.forecast-remark-cell').first()
    await expect(remarkCell).toContainText('[愛買/2032年1月] 愛買備註D')
    await expect(remarkCell).toContainText('[全聯/2032年1月] 全聯備註D')
    await expect(remarkCell).not.toContainText('/禮品]')
    await remarkCell.getByRole('button', { name: '＋1 則' }).click()

    const dialog = page.getByRole('dialog', { name: '備註' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('[愛買/2032年1月]')
    await expect(dialog).toContainText('愛買備註D')
    await expect(dialog).toContainText('[全聯/2032年1月/禮品]')
    await expect(dialog).toContainText('全聯禮品備註D')
    await dialog.getByRole('button', { name: '關閉' }).click()
    await expect(dialog).toBeHidden()
  })

  test('匯出：下載檔名含月份與版本，內容有表頭、數量與備註標籤', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_DISPLAY, DATA)
    await openAndQuery(page, M_DISPLAY, 1)

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Excel 匯出' }).click(),
    ])
    expect(download.suggestedFilename()).toBe(`總體銷售預估量_${M_DISPLAY}_v1.csv`)
    const text = readFileSync(await download.path(), 'utf8')
    expect(text).toContain('原小計,更改後小計,差異,業務備註,生管備註')
    expect(text).toContain('133AN001')
    expect(text).toContain('[全聯/2032年1月] 全聯備註A')
    expect(text).toContain('[全聯/2032年1月/禮品] 全聯禮品備註B')
  })

  test('生管編輯數量與每列生管備註並填修改原因，儲存為新版本；重新載入與版本切換檢視正確', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_EDIT, DATA)
    await openAndQuery(page, M_EDIT)

    const h = await headerIndex(page)
    const row = rowOf(page, '133AN001')
    const prevVersion = Number(await page.getByLabel('版本').inputValue())
    const beforeTotal = Number(await row.locator('td').nth(h.after).innerText())
    const input = row.locator('input.quantity-input').nth(h.channel('全聯') - h.channel('經銷'))
    const plannerRemark = uniq('生管備註')
    const reason = uniq('調整原因')

    await page.getByRole('button', { name: '編輯' }).click()
    const before = Number(await input.inputValue())
    await input.fill(String(before + 5))
    await page.getByLabel('133AN001 生管備註').fill(plannerRemark)
    await page.getByRole('button', { name: '儲存', exact: true }).click()

    // 確認視窗：填本版修改原因後送出
    await expect(page.getByText('是否確認修改？可填寫本版修改原因，選填。')).toBeVisible()
    await page.getByLabel('本版修改原因').fill(reason)
    await page.getByRole('button', { name: '是', exact: true }).click()
    await expect(page.getByText('儲存成功')).toBeVisible()

    // 新版本被選取，數量/小計/差異/生管備註與本版修改原因正確（等版本選單切換完成再讀）
    await expect(page.getByLabel('版本')).not.toHaveValue(String(prevVersion))
    const newVersion = Number(await page.getByLabel('版本').inputValue())
    expect(newVersion).toBeGreaterThan(prevVersion)
    const verify = async () => {
      const rr = rowOf(page, '133AN001')
      await expect(rr.locator('td').nth(h.channel('全聯'))).toHaveText(String(before + 5))
      await expect(rr.locator('td').nth(h.original)).toHaveText(String(beforeTotal))
      await expect(rr.locator('td').nth(h.after)).toHaveText(String(beforeTotal + 5))
      await expect(rr.locator('td').nth(h.diff)).toHaveText('5')
      await expect(rr.locator('td').nth(h.plannerRemark)).toHaveText(plannerRemark)
      // 沒填生管備註的列維持 '-'
      await expect(rowOf(page, '133AN003').locator('td').nth(h.plannerRemark)).toHaveText('-')
      await expect(page.getByText('本版修改原因：')).toBeVisible()
      await page.getByRole('button', { name: '檢視' }).click()
      await expect(page.getByRole('heading', { name: '本版修改原因' })).toBeVisible()
      await expect(page.getByText(reason)).toBeVisible()
      await page.getByRole('button', { name: '關閉' }).click()
    }
    await verify()

    // API 側同步確認：新版本含修改原因、該列生管備註
    const versions = await api.get('/api/sales-forecast/form-versions', { params: { month: M_EDIT } })
    expect(versions.find((v) => v.version_no === newVersion).change_reason).toBe(reason)
    const summary = await api.get('/api/sales-forecast/form-summary', { params: { month: M_EDIT, version_no: newVersion } })
    expect(summary.rows.find((x) => x.product_code === '133AN001').planner_remark).toBe(plannerRemark)

    // 重新載入：預設選最新版，內容仍正確
    await page.reload()
    await page.getByLabel('月份').selectOption(M_EDIT)
    await expect(page.getByLabel('版本')).toHaveValue(String(newVersion))
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await verify()

    // 切回舊版檢視：數量為舊值，且看不到新版的生管備註
    await page.getByLabel('版本').selectOption(String(prevVersion))
    await page.getByRole('button', { name: '查詢', exact: true }).click()
    await expect(rowOf(page, '133AN001').locator('td').nth(h.channel('全聯'))).toHaveText(String(before))
    await expect(rowOf(page, '133AN001').locator('td').nth(h.plannerRemark)).not.toHaveText(plannerRemark)
  })

  test('編輯後按取消：不產生新版本、輸入框消失', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_EDIT, DATA)
    await openAndQuery(page, M_EDIT)
    const count = async () => (await api.get('/api/sales-forecast/form-versions', { params: { month: M_EDIT } })).length
    const n0 = await count()

    await page.getByRole('button', { name: '編輯' }).click()
    await expect(page.getByRole('button', { name: 'Excel 匯出' })).toBeDisabled()
    await page.getByLabel('133AN001 生管備註').fill('不該被儲存')
    await page.getByRole('button', { name: '取消' }).click()

    await expect(page.getByLabel('133AN001 生管備註')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '編輯' })).toBeVisible()
    expect(await count()).toBe(n0)
  })

  test('月份尚未結束：顯示提示、版本與查詢不可用', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureOpenMonth(api, M_OPEN)
    await page.goto('/sales-forecast')
    await page.getByLabel('月份').selectOption(M_OPEN)

    await expect(page.getByText('該月份尚未結束，無法查詢。請選擇已結束的月份。')).toBeVisible()
    await expect(page.getByLabel('版本')).toBeDisabled()
    await expect(page.getByRole('button', { name: '查詢', exact: true })).toBeDisabled()
  })
})

test.describe('權限：缺少 sales_forecast.update_after_closed', () => {
  /** 建一個只有「檢視表單設定」的角色與使用者，回傳登入資訊 */
  async function createLimitedUser(request) {
    const api = await adminApi(request)
    const { permissionsByModule } = await api.get('/api/roles/permissions')
    const all = Object.values(permissionsByModule).flat()
    const viewConfig = all.find((p) => p.code === 'sales_forecast_config.view')
    const role = await api.post('/api/roles', {
      code: uniq('e2e_fl').slice(0, 50),
      name: uniq('E2E 無生管編輯權限'),
      permissionIds: [viewConfig.id],
    })
    const username = uniq('fl_user')
    const password = 'Passw0rd!'
    await api.post('/api/users', {
      username,
      email: `${username}@e2e.local`,
      password,
      fullName: 'E2E 受限使用者',
      roleId: role.id,
    })
    return { username, password }
  }

  test('以該帳號登入：選單沒有「銷售預估量表單」，直接進頁被導回首頁，API 回 403', async ({ page, request }) => {
    const creds = await createLimitedUser(request)
    const { token } = await apiLogin(request, creds)
    await loginAs(page, request, creds)

    await page.goto('/')
    await expect(page.getByTestId('sidebar')).toBeVisible()
    await expect(page.getByRole('link', { name: '銷售預估量表單', exact: true })).toHaveCount(0)

    // 路由守衛：無權限直接導回儀表板，不會出現生管表單
    await page.goto('/sales-forecast')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '儀表板' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '銷售預估量表單' })).toHaveCount(0)

    // 後端也擋
    const res = await request.get('/api/sales-forecast/form-versions', {
      params: { month: M_DISPLAY },
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status()).toBe(403)

    // 預估整合頁（需 sales_forecast.view）同樣被擋
    await page.goto('/sales-forecast/integration')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '銷售預測整合' })).toHaveCount(0)
  })
})

test.describe('預估整合頁', () => {
  // 後端沒有 /api/sales-forecast/integration/versions 與 /integration/export（只有 /integration 查詢）：
  // 未攔截時請求落到 /error 回 401，前端 axios 攔截器會把使用者登出。以下用 mock 補這兩支，其餘（月份設定、通路、整合資料）走真實後端。
  const VERSION = 'form_v1'

  async function mockMissingEndpoints(page) {
    await mockApi(page, { 'GET /api/sales-forecast/integration/versions': [VERSION] })
    await page.route('**/api/sales-forecast/integration/export*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        body: Buffer.from('PK-fake-xlsx'),
      })
    )
  }

  test('查詢：選月份與版本後顯示真實整合資料；匯出觸發下載', async ({ page, request }) => {
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_INTEG, DATA)
    await mockMissingEndpoints(page)

    await page.goto('/sales-forecast/integration')
    await expect(page.getByRole('heading', { name: '銷售預測整合' })).toBeVisible()
    await expect(page.getByText('請選擇月份與版本以檢視資料')).toBeVisible()

    await page.getByLabel('月份').selectOption(M_INTEG)
    await expect(page.getByLabel('版本')).toHaveValue(VERSION)
    await expect(page.getByText(/產品數: \d+/)).toBeVisible()

    const h = (await page.locator('thead th').allTextContents()).map((t) => t.trim())
    const row = page.locator('tbody tr').filter({ has: page.getByRole('cell', { name: '133AN001', exact: true }) })
    await expect(row).toHaveCount(1)
    await expect(row.locator('td').nth(h.indexOf('愛買'))).toHaveText('20.00')
    await expect(row.locator('td').nth(h.indexOf('全聯'))).toHaveText('10.00')
    await expect(row.locator('td').nth(h.indexOf('原始小計'))).toHaveText('30.00')

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '匯出 Excel' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(new RegExp(`^sales_forecast_integration_${M_INTEG}_.+\\.xlsx$`))
    await expect(page.getByText('Excel 檔案已下載')).toBeVisible()
  })

  test.fixme('不攔截任何請求時，選月份能載入版本清單（程式 bug：前端呼叫的 integration/versions、integration/export 後端未實作）', async ({ page, request }) => {
    // 預期：選月份後版本清單來自真實後端；實際：GET /api/sales-forecast/integration/versions 回 401 → 使用者被登出導到 /login
    const api = await loginAs(page, request)
    await ensureClosedMonth(api, M_INTEG, DATA)
    await page.goto('/sales-forecast/integration')
    await page.getByLabel('月份').selectOption(M_INTEG)
    await expect(page.getByLabel('版本')).not.toHaveValue('')
    await expect(page).toHaveURL(/\/sales-forecast\/integration/)
  })
})
