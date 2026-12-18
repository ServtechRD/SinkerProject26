// 銷售預估量／禮品銷售預估量表單上傳 E2E 專用工具：造檔期與月份設定、產生上傳檔（CSV、極簡 xlsx）。

export const CHANNEL = '愛買'
export const CLOSE_AT = '2031-12-31T23:59'

// 品號皆來自商品主檔 V13（品名與中類以 API 回傳為準）
export const PRODUCTS = ['133AN001', '133AN001A', '133AN002']

/** 確保單月設定存在（重跑時已存在就略過） */
export async function ensureMonth(api, month) {
  const list = await api.get('/api/sales-forecast/config')
  if (!list.some((c) => c.month === month)) {
    await api.post('/api/sales-forecast/config', { month, autoCloseAt: CLOSE_AT })
  }
}

/** 確保檔期存在，回傳 periodRef（P:id） */
export async function ensurePeriod(api, name, startMonth, endMonth) {
  const list = await api.get('/api/sales-forecast/period')
  let p = list.find((x) => x.name === name)
  if (!p) p = await api.post('/api/sales-forecast/period', { name, startMonth, endMonth, autoCloseAt: CLOSE_AT })
  return `P:${p.id}`
}

const slash = (m) => `${m.slice(0, 4)}/${m.slice(4)}`

/** 上傳範本表頭：品號、品名、4 組（箱數、備註）、合計箱數 */
function headerRow(months) {
  const row = ['品號', '品名']
  for (let g = 0; g < 4; g++) {
    const p = g < months.length ? `${slash(months[g])} ` : '（不適用）'
    row.push(`${p}箱數`, `${p}備註`)
  }
  row.push('合計箱數')
  return row
}

/**
 * 產生上傳用二維陣列。rows = [{ code, name?, cells: [[qty, remark], ...] }]（每月一組）。
 */
export function sheetRows(months, rows, channel = CHANNEL) {
  const out = [[`通路：${channel}`], ['預估期間：e2e'], headerRow(months)]
  for (const r of rows) {
    const line = [r.code, r.name ?? '']
    for (let g = 0; g < 4; g++) {
      const c = r.cells[g]
      line.push(c ? c[0] : '', c ? (c[1] ?? '') : '')
    }
    line.push('')
    out.push(line)
  }
  return out
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function csvFile(name, months, rows) {
  const text = sheetRows(months, rows).map((r) => r.map(csvCell).join(',')).join('\n')
  return { name, mimeType: 'text/csv', buffer: Buffer.from('﻿' + text, 'utf8') }
}

export function xlsxFile(name, months, rows) {
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: makeXlsx(sheetRows(months, rows)),
  }
}

// ---- 極簡 xlsx（不新增依賴）：zip 以 stored 方式封裝，儲存格用 inlineStr ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zip(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name)
    const data = Buffer.from(text, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBuf, data)
    centrals.push(central, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'

export function makeXlsx(rows) {
  const cols = 'ABCDEFGHIJK'
  const sheetData = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          if (v === '' || v == null) return ''
          const ref = `${cols[c]}${r + 1}`
          return typeof v === 'number'
            ? `<c r="${ref}"><v>${v}</v></c>`
            : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}">${cells}</row>`
    })
    .join('')
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  return zip({
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${head}<worksheet xmlns="${NS}"><sheetData>${sheetData}</sheetData></worksheet>`,
  })
}
