/** 備註來源標示，如 [全聯/2026年12月]、禮品上傳為 [全聯/2026年12月/禮品]；month 為 YYYYMM */
export function remarkLabel(r) {
  const m = String(r.month ?? '')
  return `[${r.channel}/${m.slice(0, 4)}年${Number(m.slice(4))}月${r.gift ? '/禮品' : ''}]`
}

/** 備註填寫人與日期，如「王小明 12/08」；at 為 ISO 字串 */
export function remarkMeta(r) {
  const author = r.author ?? ''
  if (!r.at) return author
  const d = String(r.at).slice(5, 10).replace('-', '/')
  return author ? `${author} ${d}` : d
}

/** 多則備註串成匯出用文字（每則一行），無備註回 '-' */
export function remarksToText(remarks) {
  const lines = (remarks ?? [])
    .filter((r) => (r.text ?? '').trim())
    .map((r) => `${remarkLabel(r)} ${r.text.trim()}`)
  return lines.length ? lines.join('\n') : '-'
}

/** CSV 欄位跳脫：含逗號、引號或換行時以雙引號包住 */
export function csvCell(v) {
  const s = String(v ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** 下載 CSV（含 BOM，Excel 開啟中文不亂碼）；rows 第一列為表頭 */
export function downloadCsv(filename, rows) {
  const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
  const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}
