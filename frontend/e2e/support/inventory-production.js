// 庫存銷量預估量整合表單 / 預估總表 專用的 E2E 資料準備（全部走真實 API，年份固定 2033）
// ERP 庫存／銷貨在後端是 stub（結存固定 100、銷貨固定 50），不需 mock。

export const MONTHS = ['203301', '203302']
export const PRODUCTS = {
  A: { code: '133AN001', name: '原味蘇打餅20gX50小包X2袋(紅)' },
  B: { code: '133AN002', name: '原味蘇打餅152gX10盒' },
  C: { code: '133AN003', name: '原味營養餅168gX10盒' },
}

// 整版「本版修改原因」與每列「生管備註」刻意用不同文字，才分得出頁面顯示的是哪一個
export const VERSION_REASON = '整版修改原因-2033-E2E'
export const BASE_REASON = 'E2E 基準版-2033'
export const PLANNER = {
  A1: '生管備註-A-1月',
  B1: '生管備註-B-1月',
  A2: '生管備註-A-2月',
}
export const SALES_REMARK = (n) => `業務備註-A-全聯-${n}月`
export const SALES_REMARK_711 = (n) => `業務備註-A-7-11-${n}月`
export const GIFT_REMARK = (n) => `禮品備註-A-全聯-${n}月`

// 各通路數量（A 全聯 1 月 12、2 月 22；其餘兩個月相同）
const sales = (n) => ({
  全聯: [
    [PRODUCTS.A, n === 1 ? 12 : 22, SALES_REMARK(n)],
    [PRODUCTS.B, 20, ''],
    [PRODUCTS.C, 5, ''],
  ],
  '7-11': [
    [PRODUCTS.A, 3, SALES_REMARK_711(n)],
    [PRODUCTS.C, 4, ''],
  ],
})
const gift = (n) => ({ 全聯: [[PRODUCTS.A, 2, GIFT_REMARK(n)]] })

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** 組新版上傳範本 CSV（表頭見 ForecastTemplateParser：品號、品名、4 組箱數/備註、合計箱數） */
function templateCsv(month, rows) {
  const label = `${month.slice(0, 4)}/${month.slice(4)}`
  const na = ['（不適用）箱數', '（不適用）備註']
  const header = ['品號', '品名', `${label} 箱數`, `${label} 備註`, ...na, ...na, ...na, '合計箱數']
  const lines = [header, ...rows.map(([p, qty, remark]) => [p.code, p.name, qty, remark, '', '', '', '', '', '', ''])]
  return Buffer.from('﻿' + lines.map((l) => l.join(',')).join('\n'), 'utf-8')
}

async function upload(api, url, month, channel, rows) {
  await api.upload(url, { name: 'e2e.csv', mimeType: 'text/csv', buffer: templateCsv(month, rows) }, {
    periodRef: `M:${month}`,
    channel,
  })
}

/** 取得或建立月份設定，回傳 { id, isClosed } */
async function ensureConfig(api, month) {
  const find = async () => (await api.get('/api/sales-forecast/config')).find((c) => c.month === month)
  let cfg = await find()
  if (!cfg) {
    await api.post('/api/sales-forecast/config', { month, autoCloseAt: '2099-12-31T00:00' })
    cfg = await find()
  }
  return cfg
}

async function ensureMonthData(api, month, n) {
  let cfg = await ensureConfig(api, month)
  if (!cfg.isClosed) {
    for (const [channel, rows] of Object.entries(sales(n))) {
      await upload(api, '/api/sales-forecast/upload', month, channel, rows)
    }
    for (const [channel, rows] of Object.entries(gift(n))) {
      await upload(api, '/api/gift-sales-forecast/upload', month, channel, rows)
    }
    await api.put(`/api/sales-forecast/config/${cfg.id}`, { isClosed: true })
  }

  // 已有帶「整版修改原因」的版本就不再存（資料固定，避免 form_vN 無限增長）
  const versions = await api.get(`/api/sales-forecast/form-versions?month=${month}`)
  if (versions.some((v) => v.changeReason === VERSION_REASON || v.change_reason === VERSION_REASON)) return

  const latestNo = (v) => v.versionNo ?? v.version_no
  const summary = await api.get(`/api/sales-forecast/form-summary?month=${month}&version_no=${latestNo(versions[0])}`)
  const toRow = (r, remark, qtyFix) => ({
    warehouse_location: r.warehouse_location,
    category: r.category,
    spec: r.spec,
    product_name: r.product_name,
    product_code: r.product_code,
    planner_remark: remark,
    channel_quantities: r.channel_cells.map((c, i) => qtyFix(r, i, Number(c.current_qty))),
  })
  const keep = (r, i, q) => q

  // 版本 a：數量不變的基準版（讓版本 b 的「原始預估／差異」有固定基準）
  await api.post(`/api/sales-forecast/form-summary/save-version?month=${month}`, {
    change_reason: BASE_REASON,
    rows: summary.rows.map((r) => toRow(r, null, keep)),
  })

  // 版本 b：1 月 A 品全聯 +2；寫入每列生管備註與整版修改原因
  const channelIdx = summary.channel_order.indexOf('全聯')
  const remarkOf = (code) => {
    if (month === MONTHS[0]) return { [PRODUCTS.A.code]: PLANNER.A1, [PRODUCTS.B.code]: PLANNER.B1 }[code]
    return { [PRODUCTS.A.code]: PLANNER.A2 }[code]
  }
  await api.post(`/api/sales-forecast/form-summary/save-version?month=${month}`, {
    change_reason: VERSION_REASON,
    rows: summary.rows.map((r) =>
      toRow(r, remarkOf(r.product_code) ?? null, (row, i, q) =>
        month === MONTHS[0] && row.product_code === PRODUCTS.A.code && i === channelIdx ? q + 2 : q
      )
    ),
  })
}

let ready = null
/** 準備 2033 年兩個月的銷售預估資料（只做一次、可重複執行） */
export function ensureData(api) {
  if (!ready) {
    ready = (async () => {
      await ensureMonthData(api, MONTHS[0], 1)
      await ensureMonthData(api, MONTHS[1], 2)
    })()
    ready.catch(() => { ready = null })
  }
  return ready
}

/** 即時查詢產生一個庫存整合版本（版本字串只到秒，先等 1.1 秒避免與前一個版本撞名） */
export async function createInventoryVersion(api, month = '2033-01') {
  await wait(1100)
  const rows = await api.get(`/api/inventory-integration?month=${month}`)
  return { version: rows[0].version, rows }
}

export const sleepForVersion = () => wait(1100)
