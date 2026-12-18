// ERP 同步頁（/erp/product-sync、/erp/vendor-sync；選單隱藏但路由仍在）E2E。
// 外部 ERP 已關閉：觸發同步的 POST 與執行狀態一律以 mockApi 攔截，驗證送出的請求與畫面提示。
// 只讀的「載入時取得狀態」與權限導向仍打真實後端。
import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, apiClient } from './support/api.js'
import { mockApi, respond } from './support/mock.js'
import { createLimitedUser, toast } from './support/schedule-material.js'

const PAGES = [
  { key: '商品', path: '/erp/product-sync', title: '同步商品主檔', api: '/api/integrations/erp/product-sync', hasPages: true, toastWorks: false },
  { key: '廠商', path: '/erp/vendor-sync', title: '同步廠商主檔', api: '/api/integrations/erp/vendor-sync', hasPages: false, toastWorks: true },
]

const IDLE = { running: false, lastStartedAt: null, lastFinishedAt: null, lastResult: null, lastError: null }

for (const cfg of PAGES) {
  test.describe(`ERP ${cfg.key}主檔同步（${cfg.path}）`, () => {
    let api

    test.beforeEach(async ({ page, request }) => {
      api = await loginAs(page, request)
    })

    test('正常載入（真實後端）：顯示標題、說明與目前執行狀態', async ({ page }) => {
      const status = await api.get(`${cfg.api}/status`)

      await page.goto(cfg.path)
      await expect(page.getByRole('heading', { name: cfg.title })).toBeVisible()
      await expect(page.getByText('從 ERP 系統拉取最新')).toBeVisible()
      // 狀態表內容與後端目前狀態一致（不假設是否曾同步過）
      await expect(page.getByRole('row', { name: /執行狀態/ })).toContainText(status.running ? '執行中' : '閒置')
      await expect(page.getByRole('row', { name: /上次開始時間/ })).toBeVisible()
      await expect(page.getByRole('button', { name: status.running ? '同步中...' : '開始同步' })).toBeVisible()
    })

    test('開始同步（mock ERP）：送出 POST 後再取一次狀態', async ({ page }) => {
      let started = false
      const calls = await mockApi(page, {
        [`POST ${cfg.api}`]: () => {
          started = true
          return { message: 'started' }
        },
        [`GET ${cfg.api}/status`]: () => (started ? { ...IDLE, lastStartedAt: '2034-03-01T08:00:00', lastFinishedAt: '2034-03-01T08:00:05', lastResult: { totalFetched: 10, totalSaved: 9, totalPages: 1, elapsedMs: 5000 } } : IDLE),
      })
      await page.goto(cfg.path)
      await expect(page.getByRole('row', { name: /執行狀態/ })).toContainText('閒置')

      await page.getByRole('button', { name: '開始同步' }).click()
      const posts = () => calls.filter((c) => c.method === 'POST')
      await expect.poll(() => posts().length).toBe(1)
      expect(posts()[0].path).toBe(cfg.api)
      expect(posts()[0].body).toEqual({})

      if (cfg.toastWorks) {
        await expect(toast(page, '同步已開始，可離開此頁面')).toBeVisible()
        // 觸發後會重新取得狀態，顯示上次結果
        await expect(page.getByRole('row', { name: /拉取筆數/ })).toContainText('10')
      }
    })

    // 程式 bug：ErpProductSyncPage 以 const { showToast } = useToast() 取用，但 useToast 只提供 success／error／info，
    // showToast 為 undefined → 觸發成功後在 try 內 TypeError、進 catch 又 TypeError，使用者看不到任何提示，也不會重新取得狀態。
    if (!cfg.toastWorks) test.fixme('開始同步後應顯示「同步已開始」提示並更新狀態（商品頁 showToast 未定義）', async ({ page }) => {
      await mockApi(page, { [`POST ${cfg.api}`]: { message: 'started' } })
      await page.goto(cfg.path)
      await page.getByRole('button', { name: '開始同步' }).click()
      await expect(toast(page, '同步已開始，可離開此頁面')).toBeVisible()
    })

    test('同步失敗與衝突（mock ERP）：409 顯示執行中、其他錯誤顯示後端訊息', async ({ page }) => {
      test.fixme(!cfg.toastWorks, '商品頁 showToast 未定義，錯誤提示無法顯示（同上方 bug）')
      let mode = 409
      const calls = await mockApi(page, {
        [`POST ${cfg.api}`]: () => (mode === 409 ? respond(409, { message: 'running' }) : respond(502, { message: 'ERP 連線逾時（e2e mock）' })),
        [`GET ${cfg.api}/status`]: IDLE,
      })
      await page.goto(cfg.path)
      await page.getByRole('button', { name: '開始同步' }).click()
      await expect(toast(page, '同步已在執行中，請稍後')).toBeVisible()

      mode = 502
      await page.getByRole('button', { name: '開始同步' }).click()
      await expect(toast(page, 'ERP 連線逾時（e2e mock）')).toBeVisible()
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2)
      // 失敗後按鈕恢復可用
      await expect(page.getByRole('button', { name: '開始同步' })).toBeEnabled()
    })

    test('執行中（mock 狀態）：按鈕停用並每 3 秒輪詢，完成後顯示結果', async ({ page }) => {
      let n = 0
      const done = { ...IDLE, lastStartedAt: '2034-03-01T08:00:00', lastFinishedAt: '2034-03-01T08:00:09', lastResult: { totalFetched: 120, totalSaved: 118, totalPages: 3, elapsedMs: 4567 } }
      const calls = await mockApi(page, {
        [`GET ${cfg.api}/status`]: () => {
          n += 1
          return n === 1 ? { ...IDLE, running: true, lastStartedAt: '2034-03-01T08:00:00' } : done
        },
      })
      await page.goto(cfg.path)
      await expect(page.getByRole('button', { name: '同步中...' })).toBeDisabled()
      await expect(page.getByRole('row', { name: /執行狀態/ })).toContainText('執行中')

      // 輪詢後切換為閒置並顯示結果
      await expect(page.getByRole('row', { name: /執行狀態/ })).toContainText('閒置', { timeout: 10000 })
      await expect(page.getByRole('button', { name: '開始同步' })).toBeEnabled()
      await expect(page.getByRole('row', { name: /拉取筆數/ })).toContainText('120')
      await expect(page.getByRole('row', { name: /寫入筆數/ })).toContainText('118')
      await expect(page.getByRole('row', { name: /耗時/ })).toContainText('4567 ms')
      await expect(page.getByRole('row', { name: /頁數/ })).toHaveCount(cfg.hasPages ? 1 : 0)
      await expect(page.getByRole('row', { name: /上次完成時間/ })).toContainText('2034')
      expect(calls.filter((c) => c.method === 'GET').length).toBeGreaterThanOrEqual(2)
    })

    test('上次同步失敗（mock 狀態）：顯示錯誤訊息且不顯示結果筆數', async ({ page }) => {
      await mockApi(page, {
        [`GET ${cfg.api}/status`]: { ...IDLE, lastStartedAt: '2034-03-01T08:00:00', lastFinishedAt: '2034-03-01T08:00:01', lastError: 'ERP 帳號驗證失敗（e2e mock）', lastResult: { totalFetched: 1, totalSaved: 1, totalPages: 1, elapsedMs: 1 } },
      })
      await page.goto(cfg.path)
      await expect(page.getByRole('row', { name: /錯誤/ })).toContainText('ERP 帳號驗證失敗（e2e mock）')
      await expect(page.getByRole('row', { name: /拉取筆數/ })).toHaveCount(0)
    })

    test('重新整理狀態：再取一次狀態並更新畫面', async ({ page }) => {
      let n = 0
      const calls = await mockApi(page, {
        [`GET ${cfg.api}/status`]: () => {
          n += 1
          return n === 1 ? IDLE : { ...IDLE, lastStartedAt: '2034-03-02T09:00:00', lastFinishedAt: '2034-03-02T09:00:03', lastResult: { totalFetched: 7, totalSaved: 7, totalPages: 1, elapsedMs: 3000 } }
        },
      })
      await page.goto(cfg.path)
      await expect(page.getByRole('row', { name: /拉取筆數/ })).toHaveCount(0)
      await page.getByRole('button', { name: '重新整理狀態' }).click()
      await expect(page.getByRole('row', { name: /拉取筆數/ })).toContainText('7')
      expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2)
    })

    test('權限：沒有 user.view 的使用者被導回首頁；API 回 403', async ({ page, request }) => {
      const cred = await createLimitedUser(api, ['semi_product.view'])
      const { token } = await apiLogin(request, cred)
      const res = await apiClient(request, token).get(`${cfg.api}/status`).catch((e) => e)
      expect(String(res.message)).toMatch(/403/)
      await loginAs(page, request, cred)
      await page.goto(cfg.path)
      await expect(page).toHaveURL(/\/$/)
      await expect(page.getByRole('heading', { name: cfg.title })).toHaveCount(0)
    })
  })
}
