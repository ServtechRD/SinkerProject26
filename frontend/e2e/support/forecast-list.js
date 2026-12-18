// forecast-list 區域專用：以 API 準備「已結束」月份的銷售／禮品預估資料（上傳 CSV 範本）

const FAR_FUTURE = '2099-12-31T00:00'

/** 產生單月上傳範本 CSV 的 multipart 檔案；rows: [{ code, name, qty, remark }] */
export function csvUpload(month, rows) {
  const label = `${month.slice(0, 4)}/${month.slice(4)}`
  const header = ['品號', '品名', `${label} 箱數`, `${label} 備註`]
  for (let i = 0; i < 3; i += 1) header.push('（不適用）箱數', '（不適用）備註')
  header.push('合計箱數')
  const lines = [header]
  for (const r of rows) {
    lines.push([r.code, r.name ?? '', String(r.qty), r.remark ?? '', '', '', '', '', '', '', String(r.qty)])
  }
  const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const text = '﻿' + lines.map((l) => l.map(cell).join(',')).join('\n')
  return { name: `upload_${month}.csv`, mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') }
}

/**
 * 確保月份存在、已有上傳資料並已結束（冪等：已結束的月份直接略過，重跑不會重複上傳）。
 * sales: { 通路: rows[] }、gift: { 通路: rows[] }
 */
export async function ensureClosedMonth(api, month, { sales = {}, gift = {} } = {}) {
  let configs = await api.get('/api/sales-forecast/config')
  let cfg = configs.find((c) => c.month === month)
  if (!cfg) {
    await api.post('/api/sales-forecast/config', { month, autoCloseAt: FAR_FUTURE })
    configs = await api.get('/api/sales-forecast/config')
    cfg = configs.find((c) => c.month === month)
  }
  if (cfg.isClosed) return cfg
  const periodRef = `M:${month}`
  for (const [channel, rows] of Object.entries(sales)) {
    await api.upload('/api/sales-forecast/upload', csvUpload(month, rows), { periodRef, channel })
  }
  for (const [channel, rows] of Object.entries(gift)) {
    await api.upload('/api/gift-sales-forecast/upload', csvUpload(month, rows), { periodRef, channel })
  }
  return api.put(`/api/sales-forecast/config/${cfg.id}`, { isClosed: true })
}

/** 確保月份存在且維持開放（未結束） */
export async function ensureOpenMonth(api, month) {
  const configs = await api.get('/api/sales-forecast/config')
  if (!configs.some((c) => c.month === month)) {
    await api.post('/api/sales-forecast/config', { month, autoCloseAt: FAR_FUTURE })
  }
}
