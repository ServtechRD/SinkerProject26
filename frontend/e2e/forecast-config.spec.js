import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, uniq } from './support/api.js'

// 本檔只使用 2030 年的月份與檔期。
// 後端沒有刪除表單的 API，因此：
//  - 會「消耗」月份的測試（建立／結束，每次執行約 3 個月）從 203001~203009 取第一個空月份
//  - 不改變月份狀態的測試共用固定月份：203010（單月，已結束）、203011（單月，開放中）、
//    203012（檔期，名稱固定），沒有就由 API 建立
const FIXED_CLOSED_MONTH = '203010'
const FIXED_MONTH = '203011'
const FIXED_PERIOD_MONTH = '203012'
const FIXED_PERIOD_NAME = 'e2e-forecast-config-fixed'

/** 現在 + days 天，轉成 datetime-local 字串（YYYY-MM-DDTHH:mm）；一律用未來時間 */
function futureLocal(days = 365, withNowTime = false) {
  const d = new Date(Date.now() + days * 86400000)
  const p = (n) => String(n).padStart(2, '0')
  // 編輯測試用「現在的時分」，重跑時才不會與上次存的值相同而變成沒有變更
  const time = withNowTime ? `${p(d.getHours())}:${p(d.getMinutes())}` : '12:00'
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${time}`
}

/** 若 candidate 與目前值（YYYY-MM-DDTHH:mm...）相同，改成隔天，確保編輯後一定有變更 */
function differentFrom(candidate, current) {
  if (String(current ?? '').slice(0, 16) !== candidate) return candidate
  const d = new Date(`${candidate}:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 16)
}

/** YYYYMM → type="month" 的值 YYYY-MM */
const toMonthInput = (m) => `${m.slice(0, 4)}-${m.slice(4)}`
/** YYYYMM → 畫面顯示 YYYY/MM */
const toDisplay = (m) => `${m.slice(0, 4)}/${m.slice(4)}`

/** 取得目前所有單月與檔期成員月 */
async function usedMonths(api) {
  const configs = await api.get('/api/sales-forecast/config')
  return { configs, used: new Set(configs.map((c) => c.month)) }
}

/** 從 203001~203009 取第一段連續空月份；用完就丟錯（需重建環境） */
async function pickFreeMonth(api, count = 1) {
  const { used } = await usedMonths(api)
  const all = Array.from({ length: 9 }, (_, i) => `2030${String(i + 1).padStart(2, '0')}`)
  for (let i = 0; i + count <= all.length; i++) {
    const slice = all.slice(i, i + count)
    if (slice.every((m) => !used.has(m))) return slice[0]
  }
  throw new Error('2030 年可用月份已用完，請重建 E2E 環境（make e2e-down && make e2e-up）')
}

async function createMonthApi(api, month, autoCloseAt = futureLocal()) {
  return api.post('/api/sales-forecast/config', { month, autoCloseAt })
}

/** 確保固定的單月表單存在且開放中，回傳 config */
async function ensureFixedMonth(api) {
  const { configs } = await usedMonths(api)
  return configs.find((c) => c.month === FIXED_MONTH) ?? (await createMonthApi(api, FIXED_MONTH))
}

/** 確保固定的「已結束新增」單月存在（沒有就建立並結束），回傳 config */
async function ensureFixedClosedMonth(api) {
  const { configs } = await usedMonths(api)
  const cfg = configs.find((c) => c.month === FIXED_CLOSED_MONTH) ?? (await createMonthApi(api, FIXED_CLOSED_MONTH))
  if (!cfg.isClosed) await api.put(`/api/sales-forecast/config/${cfg.id}`, { isClosed: true })
  return cfg
}

/** 確保固定的檔期存在，回傳 period */
async function ensureFixedPeriod(api) {
  const periods = await api.get('/api/sales-forecast/period')
  return (
    periods.find((p) => p.name === FIXED_PERIOD_NAME) ??
    (await api.post('/api/sales-forecast/period', {
      name: FIXED_PERIOD_NAME,
      startMonth: FIXED_PERIOD_MONTH,
      endMonth: FIXED_PERIOD_MONTH,
      autoCloseAt: futureLocal(),
    }))
  )
}

/** 表格中某一列（依「表單名稱」連結文字定位） */
const rowOf = (page, linkText) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name: linkText, exact: true }) })

async function gotoConfig(page) {
  await page.goto('/sales-forecast/config')
  await expect(page.getByRole('heading', { name: '銷售預估量-表單設定' })).toBeVisible()
  await expect(page.getByText('載入中...')).toBeHidden()
}

/** 列表每頁 10 筆；找不到該列就翻到下一頁，直到出現 */
async function showRow(page, linkText) {
  const link = page.getByRole('link', { name: linkText, exact: true })
  const next = page.getByRole('button', { name: '下一頁' })
  // 共用環境的其他測試會同時新增表單造成頁面位移，掃完一輪找不到就重新載入再掃（最多 3 輪）
  for (let pass = 0; pass < 3; pass++) {
    // 先等列表載入完成，否則「下一頁」可能在點擊前被停用而卡到測試逾時
    await expect(page.getByText('載入中...')).toBeHidden()
    // 資料不滿一頁時沒有「下一頁」按鈕；isEnabled 預設會無限等待按鈕出現，須先確認存在
    while (!(await link.isVisible()) && (await next.count()) > 0 && (await next.isEnabled())) {
      const clicked = await next.click({ timeout: 3000 }).then(() => true, () => false)
      if (!clicked) break
    }
    if (await link.isVisible()) break
    await gotoConfig(page)
  }
  await expect(link).toBeVisible()
}

test.describe('銷售預估量-表單設定', () => {
  test.setTimeout(60000)
  let api

  test.beforeEach(async ({ page, request }) => {
    api = await loginAs(page, request)
  })

  test('列表正常載入：顯示欄位標題、固定月份與檔期、說明文字', async ({ page }) => {
    await ensureFixedMonth(api)
    await ensureFixedPeriod(api)
    await gotoConfig(page)

    for (const h of ['類型', '表單名稱', '涵蓋月份', '自動結束新增設定時間', '結束新增設定', '最後編輯時間']) {
      await expect(page.getByRole('columnheader', { name: h, exact: true })).toBeVisible()
    }
    await expect(page.getByRole('button', { name: '新增填寫月份' })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增檔期' })).toBeVisible()

    await showRow(page, FIXED_MONTH)
    const monthRow = rowOf(page, FIXED_MONTH)
    await expect(monthRow).toContainText('月份')
    await expect(monthRow).toContainText('開放中')
    await expect(monthRow).toContainText(toDisplay(FIXED_MONTH))

    await showRow(page, FIXED_PERIOD_NAME)
    const periodRow = rowOf(page, FIXED_PERIOD_NAME)
    await expect(periodRow).toContainText('檔期')
    await expect(periodRow).toContainText(toDisplay(FIXED_PERIOD_MONTH))
    await expect(page.getByText('檔期內的月份不再另開單月表單')).toBeVisible()
  })

  test('新增填寫月份：月份已存在時後端回 409，顯示錯誤並保留對話框', async ({ page }) => {
    await ensureFixedMonth(api)
    await gotoConfig(page)

    await page.getByRole('button', { name: '新增填寫月份' }).click()
    const dialog = page.getByRole('dialog', { name: '新增填寫月份' })
    await dialog.getByLabel('填寫月份').fill(toMonthInput(FIXED_MONTH))
    await dialog.getByLabel('系統自動結束新增設定時間').fill(futureLocal())
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/sales-forecast/config') && r.request().method() === 'POST'),
      dialog.getByRole('button', { name: '建立', exact: true }).click(),
    ])
    expect(resp.status()).toBe(409)
    await expect(page.getByText(/Month already exists/)).toBeVisible()
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
  })

  test('新增填寫月份：月份屬於檔期時不可另開單月（400）', async ({ page }) => {
    await ensureFixedPeriod(api)
    await gotoConfig(page)

    await page.getByRole('button', { name: '新增填寫月份' }).click()
    const dialog = page.getByRole('dialog', { name: '新增填寫月份' })
    await dialog.getByLabel('填寫月份').fill(toMonthInput(FIXED_PERIOD_MONTH))
    await dialog.getByLabel('系統自動結束新增設定時間').fill(futureLocal())
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/sales-forecast/config') && r.request().method() === 'POST'),
      dialog.getByRole('button', { name: '建立', exact: true }).click(),
    ])
    expect(resp.status()).toBe(400)
    await expect(page.getByText(/已屬於檔期/)).toBeVisible()
  })

  test('新增檔期：欄位驗證（起訖顛倒、超過 4 個月、必填未填不可送出）', async ({ page }) => {
    await gotoConfig(page)
    await page.getByRole('button', { name: '新增檔期' }).click()
    const dialog = page.getByRole('dialog', { name: '新增檔期' })
    const submit = dialog.getByRole('button', { name: '建立', exact: true })
    await expect(submit).toBeDisabled()

    await dialog.getByLabel('*檔期名稱').fill(uniq('p'))
    await dialog.getByLabel('*自動結束新增設定時間').fill(futureLocal())

    // 起訖顛倒
    await dialog.getByLabel('*起始月份').fill('2030-05')
    await dialog.getByLabel('*結束月份').fill('2030-03')
    await expect(dialog.getByText('起始月份不可晚於結束月份')).toBeVisible()
    await expect(submit).toBeDisabled()

    // 超過 4 個月
    await dialog.getByLabel('*結束月份').fill('2030-09')
    await expect(dialog.getByText('最多 4 個月')).toBeVisible()
    await expect(submit).toBeDisabled()

    // 合法區間：顯示涵蓋月份提示並可送出
    await dialog.getByLabel('*結束月份').fill('2030-08')
    await expect(dialog.getByText('涵蓋 4 個月（上限 4 個月）：2030/05、2030/06、2030/07、2030/08')).toBeVisible()
    await expect(submit).toBeEnabled()

    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
  })

  test('新增檔期：建立兩個月的檔期，列表顯示涵蓋月份，成員月不單獨列出', async ({ page }) => {
    const start = await pickFreeMonth(api, 2)
    const end = `${start.slice(0, 4)}${String(Number(start.slice(4)) + 1).padStart(2, '0')}`
    const name = uniq('e2e-period')
    await gotoConfig(page)

    await page.getByRole('button', { name: '新增檔期' }).click()
    const dialog = page.getByRole('dialog', { name: '新增檔期' })
    await dialog.getByLabel('*檔期名稱').fill(name)
    await dialog.getByLabel('*起始月份').fill(toMonthInput(start))
    await dialog.getByLabel('*結束月份').fill(toMonthInput(end))
    await dialog.getByLabel('*自動結束新增設定時間').fill(futureLocal())
    await expect(dialog.getByText(`涵蓋 2 個月（上限 4 個月）：${toDisplay(start)}、${toDisplay(end)}`)).toBeVisible()
    await dialog.getByRole('button', { name: '建立', exact: true }).click()

    await expect(page.getByText('檔期建立成功')).toBeVisible()
    await showRow(page, name)
    const row = rowOf(page, name)
    await expect(row).toContainText('檔期')
    await expect(row).toContainText(`${toDisplay(start)} – ${toDisplay(end)}`)
    // 成員月不單獨列出
    await expect(page.getByRole('link', { name: start, exact: true })).toHaveCount(0)

    const periods = await api.get('/api/sales-forecast/period')
    expect(periods.find((p) => p.name === name)).toBeTruthy()
  })

  test('新增檔期：名稱重複與月份已有表單時後端拒絕並顯示錯誤', async ({ page }) => {
    await ensureFixedMonth(api)
    await ensureFixedPeriod(api)
    await gotoConfig(page)

    await page.getByRole('button', { name: '新增檔期' }).click()
    const dialog = page.getByRole('dialog', { name: '新增檔期' })
    await dialog.getByLabel('*自動結束新增設定時間').fill(futureLocal())

    // 與已存在的單月重疊
    await dialog.getByLabel('*檔期名稱').fill(uniq('p'))
    await dialog.getByLabel('*起始月份').fill(toMonthInput(FIXED_MONTH))
    await dialog.getByLabel('*結束月份').fill(toMonthInput(FIXED_MONTH))
    await dialog.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText(`${toDisplay(FIXED_MONTH)} 已存在表單，無法建立檔期`)).toBeVisible()

    // 名稱重複（月份換成沒被占用的一個月，避免先被月份檢查擋掉）
    const free = await pickFreeMonth(api)
    await dialog.getByLabel('*檔期名稱').fill(FIXED_PERIOD_NAME)
    await dialog.getByLabel('*起始月份').fill(toMonthInput(free))
    await dialog.getByLabel('*結束月份').fill(toMonthInput(free))
    await dialog.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('檔期名稱已存在')).toBeVisible()
    await expect(dialog).toBeVisible()
  })

  test('編輯單月截止設定：修改自動結束時間後儲存並反映在列表與 API', async ({ page }) => {
    const fixed = await ensureFixedMonth(api)
    const newClose = differentFrom(futureLocal(500, true), fixed.autoCloseAt)
    await gotoConfig(page)
    await showRow(page, FIXED_MONTH)

    await rowOf(page, FIXED_MONTH).getByRole('button', { name: '編輯' }).click()
    const dialog = page.getByRole('dialog', { name: '編輯填寫月份' })
    await expect(dialog.getByLabel('填寫月份')).toHaveValue(FIXED_MONTH)
    await expect(dialog.getByLabel('填寫月份')).toBeDisabled()
    // 未變更時不可儲存
    await expect(dialog.getByRole('button', { name: '儲存' })).toBeDisabled()

    await dialog.getByLabel('自動結束新增設定時間').fill(newClose)
    await dialog.getByRole('button', { name: '儲存' }).click()
    await expect(page.getByText('設定已更新')).toBeVisible()
    await expect(dialog).toBeHidden()
    await showRow(page, FIXED_MONTH)
    await expect(rowOf(page, FIXED_MONTH)).toContainText(newClose.slice(0, 10).replaceAll('-', '/'))

    const { configs } = await usedMonths(api)
    expect(configs.find((c) => c.month === FIXED_MONTH).autoCloseAt).toContain(newClose)
  })

  test('編輯單月：結束新增設定需二次確認，取消確認則開關維持關閉', async ({ page }) => {
    await ensureFixedMonth(api)
    await gotoConfig(page)
    await showRow(page, FIXED_MONTH)

    await rowOf(page, FIXED_MONTH).getByRole('button', { name: '編輯' }).click()
    const dialog = page.getByRole('dialog', { name: '編輯填寫月份' })
    // 開關的 input 被樣式隱藏，用 force 點擊
    await dialog.locator('label.fc-switch').click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText(`確定要結束新增設定 ${toMonthInput(FIXED_MONTH)} 表單嗎？`)
    await confirm.getByRole('button', { name: '取消' }).click()
    await expect(confirm).toBeHidden()
    await expect(dialog.getByLabel('結束新增設定', { exact: true })).not.toBeChecked()
    await expect(dialog.getByRole('button', { name: '儲存' })).toBeDisabled()
    await dialog.getByRole('button', { name: '取消' }).click()
  })

  test('單月完整流程：新增月份 → 結束新增 → 明細頁 → 開放補登 → 提前結束', async ({ page }) => {
    const month = await pickFreeMonth(api)
    const closeAt = futureLocal(400)
    await gotoConfig(page)

    // 新增填寫月份（欄位未填時不可送出）
    await page.getByRole('button', { name: '新增填寫月份' }).click()
    const dialog = page.getByRole('dialog', { name: '新增填寫月份' })
    await expect(dialog.getByRole('button', { name: '建立', exact: true })).toBeDisabled()
    await dialog.getByLabel('填寫月份').fill(toMonthInput(month))
    await dialog.getByLabel('系統自動結束新增設定時間').fill(closeAt)
    await dialog.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('月份建立成功')).toBeVisible()
    await expect(dialog).toBeHidden()
    await showRow(page, month)
    await expect(rowOf(page, month)).toContainText('開放中')
    await expect(rowOf(page, month)).toContainText(closeAt.slice(0, 10).replaceAll('-', '/'))

    const { configs } = await usedMonths(api)
    const cfg = configs.find((c) => c.month === month)
    expect(cfg).toBeTruthy()
    expect(cfg.isClosed).toBe(false)
    expect(cfg.autoCloseAt).toContain(closeAt)

    // 在列表編輯視窗結束新增設定
    await rowOf(page, month).getByRole('button', { name: '編輯' }).click()
    const edit = page.getByRole('dialog', { name: '編輯填寫月份' })
    await edit.locator('label.fc-switch').click()
    await page.getByRole('alertdialog').getByRole('button', { name: '確定' }).click()
    await edit.getByRole('button', { name: '儲存' }).click()
    await expect(page.getByText('設定已更新')).toBeVisible()
    await showRow(page, month)
    await expect(rowOf(page, month)).toContainText('已結束新增設定')

    // 已結束後無法再重新開放：開關 disabled 並顯示提示
    await rowOf(page, month).getByRole('button', { name: '編輯' }).click()
    await expect(edit.getByLabel('結束新增設定', { exact: true })).toBeDisabled()
    await expect(edit.getByText('已結束新增設定，無法再開放')).toBeVisible()
    await edit.getByRole('button', { name: '取消' }).click()

    // 進明細頁
    await rowOf(page, month).getByRole('link', { name: month, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/sales-forecast/config/${cfg.id}$`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(month)
    await expect(page.getByText('（生管手動結束，結束於')).toBeVisible()
    await expect(page.getByRole('table', { name: '各通路狀態' })).toBeVisible()
    await expect(page.getByRole('table', { name: '異動紀錄' })).toContainText('手動結束新增')

    // 開放補登：驗證必填，再送出
    await page.getByRole('button', { name: '開放補登' }).click()
    const reopen = page.getByRole('dialog', { name: /開放補登/ })
    const submit = reopen.getByRole('button', { name: '確認開放' })
    await expect(submit).toBeDisabled()
    const channelBoxes = reopen.getByRole('checkbox')
    const firstChannel = (await channelBoxes.first().locator('xpath=..').innerText()).trim()
    await channelBoxes.first().check()
    await reopen.getByLabel('補登截止時間').fill(futureLocal(30))
    await expect(submit).toBeDisabled() // 缺原因
    await reopen.getByLabel('開放原因').fill('e2e 補登測試')
    await submit.click()
    await expect(page.getByText('已開放補登')).toBeVisible()
    await expect(reopen).toBeHidden()

    const channelsTable = page.getByRole('table', { name: '各通路狀態' })
    const reopenedRow = channelsTable.getByRole('row').filter({ hasText: '補登中，至' })
    await expect(reopenedRow).toHaveCount(1)
    await expect(reopenedRow).toContainText(firstChannel)
    await expect(page.getByRole('table', { name: '異動紀錄' })).toContainText('開放補登')

    // 列表出現「補登中 1 通路」
    await gotoConfig(page)
    await showRow(page, month)
    await expect(rowOf(page, month)).toContainText('補登中 1 通路')

    // 回明細頁提前結束補登
    await page.goto(`/sales-forecast/config/${cfg.id}`)
    await page.getByRole('button', { name: '提前結束' }).click()
    await expect(page.getByRole('alertdialog')).toContainText(`確定要提前結束『${firstChannel}』的補登嗎？`)
    await page.getByRole('alertdialog').getByRole('button', { name: '確定結束' }).click()
    await expect(page.getByText('已結束補登並產生新版本')).toBeVisible()
    await expect(page.getByRole('table', { name: '各通路狀態' }).getByText('補登中，至')).toHaveCount(0)
    await expect(page.getByRole('table', { name: '異動紀錄' })).toContainText('補登結束')
  })

  test('開放補登：開放中的月份明細頁沒有「開放補登」按鈕；補登截止時間早於現在被後端拒絕', async ({ page }) => {
    const open = await ensureFixedMonth(api)
    const closed = await ensureFixedClosedMonth(api)
    // 未結束的月份不顯示開放補登
    await page.goto(`/sales-forecast/config/${open.id}`)
    await expect(page.getByRole('heading', { name: '各通路狀態' })).toBeVisible()
    await expect(page.getByText('開放中').first()).toBeVisible()
    await expect(page.getByRole('button', { name: '開放補登' })).toHaveCount(0)

    // 已結束的月份以過去時間補登 → 400
    await page.goto(`/sales-forecast/config/${closed.id}`)
    await page.getByRole('button', { name: '開放補登' }).click()
    const reopen = page.getByRole('dialog', { name: /開放補登/ })
    await reopen.getByRole('checkbox').first().check()
    await reopen.getByLabel('補登截止時間').fill('2020-01-01T10:00')
    await reopen.getByLabel('開放原因').fill('過去時間')
    await reopen.getByRole('button', { name: '確認開放' }).click()
    await expect(page.getByText('補登截止時間必須晚於現在')).toBeVisible()
    await expect(reopen).toBeVisible()
  })

  test('檔期明細頁：顯示檔期名稱與通路狀態，編輯視窗可改截止時間', async ({ page }) => {
    const period = await ensureFixedPeriod(api)
    const newClose = differentFrom(futureLocal(600, true), period.autoCloseAt)

    await gotoConfig(page)
    await showRow(page, FIXED_PERIOD_NAME)
    await rowOf(page, FIXED_PERIOD_NAME).getByRole('link', { name: FIXED_PERIOD_NAME }).click()
    await expect(page).toHaveURL(new RegExp(`/sales-forecast/period/${period.id}$`))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      `${FIXED_PERIOD_NAME}（${toDisplay(FIXED_PERIOD_MONTH)} – ${toDisplay(FIXED_PERIOD_MONTH)}）`
    )
    await expect(page.getByRole('table', { name: '各通路狀態' })).toBeVisible()
    await expect(page.getByRole('button', { name: '開放補登' })).toHaveCount(0)

    // 麵包屑回列表
    await page.getByTestId('main-content').getByRole('link', { name: '銷售預估量-表單設定' }).click()
    await expect(page).toHaveURL(/\/sales-forecast\/config$/)

    // 編輯檔期
    await showRow(page, FIXED_PERIOD_NAME)
    await rowOf(page, FIXED_PERIOD_NAME).getByRole('button', { name: '編輯' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(/自動結束新增設定時間/).fill(newClose)
    await dialog.getByRole('button', { name: '儲存' }).click()
    await expect(page.getByText('檔期已更新')).toBeVisible()
    await showRow(page, FIXED_PERIOD_NAME)
    await expect(rowOf(page, FIXED_PERIOD_NAME)).toContainText(newClose.slice(0, 10).replaceAll('-', '/'))
  })

  test('檔期關帳與開放補登：結束檔期後在檔期明細頁開放補登並提前結束', async ({ page }) => {
    const month = await pickFreeMonth(api)
    const name = uniq('e2e-period-close')
    const period = await api.post('/api/sales-forecast/period', {
      name,
      startMonth: month,
      endMonth: month,
      autoCloseAt: futureLocal(),
    })
    await gotoConfig(page)
    await showRow(page, name)

    // 從列表結束檔期
    await rowOf(page, name).getByRole('button', { name: '編輯' }).click()
    const edit = page.getByRole('dialog')
    await edit.locator('label.fc-switch').click()
    await page.getByRole('alertdialog').getByRole('button', { name: '確定' }).click()
    await edit.getByRole('button', { name: '儲存' }).click()
    await expect(page.getByText('檔期已更新')).toBeVisible()
    await showRow(page, name)
    await expect(rowOf(page, name)).toContainText('已結束新增設定')

    // 明細頁開放補登
    await page.goto(`/sales-forecast/period/${period.id}`)
    await expect(page.getByText('（生管手動結束，結束於')).toBeVisible()
    await page.getByRole('button', { name: '開放補登' }).click()
    const reopen = page.getByRole('dialog', { name: /開放補登/ })
    await reopen.getByRole('checkbox').first().check()
    await reopen.getByLabel('補登截止時間').fill(futureLocal(30))
    await reopen.getByLabel('開放原因').fill('e2e 檔期補登')
    await reopen.getByRole('button', { name: '確認開放' }).click()
    await expect(page.getByText('已開放補登')).toBeVisible()
    await expect(page.getByRole('table', { name: '各通路狀態' }).getByText('補登中，至')).toHaveCount(1)
    await expect(page.getByRole('table', { name: '異動紀錄' })).toContainText('開放補登')

    await page.getByRole('button', { name: '提前結束' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '確定結束' }).click()
    await expect(page.getByText('已結束補登並產生新版本')).toBeVisible()
    await expect(page.getByRole('table', { name: '各通路狀態' }).getByText('補登中，至')).toHaveCount(0)
  })

  test('明細頁：不存在的表單顯示錯誤訊息', async ({ page }) => {
    await page.goto('/sales-forecast/config/99999999')
    await expect(page.getByText('找不到此表單')).toBeVisible()
    await page.goto('/sales-forecast/period/99999999')
    await expect(page.getByText('找不到此表單')).toBeVisible()
  })

  test('權限：僅有檢視權限的業務角色看得到列表，但沒有新增與編輯入口', async ({ page, request }) => {
    await ensureFixedMonth(api)
    // 用 API 建立一個 sales 角色使用者（只有 sales_forecast_config.view）
    const roles = await api.get('/api/roles')
    const salesRole = roles.roles.find((r) => r.code === 'sales')
    test.skip(!salesRole, '環境沒有 sales 角色')
    const username = uniq('sales').toLowerCase()
    await api.post('/api/users', {
      username,
      email: `${username}@sinker.local`,
      password: 'password123',
      fullName: 'E2E Sales',
      roleId: salesRole.id,
      channels: ['7-11'],
    })
    const { token, user } = await apiLogin(request, { username, password: 'password123' })
    await page.addInitScript(([t, u]) => {
      localStorage.setItem('authToken', t)
      localStorage.setItem('user', JSON.stringify(u))
    }, [token, user])

    await gotoConfig(page)
    await showRow(page, FIXED_MONTH)
    await expect(rowOf(page, FIXED_MONTH)).toBeVisible()
    await expect(page.getByRole('button', { name: '新增填寫月份' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新增檔期' })).toHaveCount(0)
    await expect(page.getByRole('columnheader', { name: '編輯', exact: true })).toHaveCount(0)
  })
})
