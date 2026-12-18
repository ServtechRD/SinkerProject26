// 週排程／半成品／物料需求／物料採購／ERP 同步 E2E 共用工具。
// 不新增 npm 依賴：xlsx 以最小 zip（stored，不壓縮）自行組出，足供後端 POI 解析。
import { expect } from '@playwright/test'
import { uniq } from './api.js'

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// ---------- CRC32 / zip ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zipStored(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of files) {
    const nameBuf = Buffer.from(name, 'utf8')
    const data = Buffer.from(text, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // UTF-8 檔名
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    locals.push(local, nameBuf, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBuf)
    offset += local.length + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuf, end])
}

function colName(i) {
  return String.fromCharCode(65 + i) // 欄數 <= 26 即可
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** rows：二維陣列，第 0 列通常為表頭；字串 → 文字儲存格、數字 → 數值儲存格、null/undefined → 空白 */
export function buildXlsx(rows) {
  const sheetRows = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          if (v === null || v === undefined || v === '') return ''
          const ref = `${colName(c)}${r + 1}`
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`
          return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}">${cells}</row>`
    })
    .join('')
  return zipStored([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`],
  ])
}

/** 供 apiClient.upload / setInputFiles 使用的檔案物件 */
export function xlsxFile(rows, name = 'e2e.xlsx') {
  return { name, mimeType: XLSX_MIME, buffer: buildXlsx(rows) }
}

// ---------- 各表單的 Excel 內容 ----------
export const WEEKLY_HEADER = ['生產日', '區分', '料號', '名稱', '數量', '備註']

/** items：[{ date, code, name, qty }] */
export function weeklyRows(items) {
  return [WEEKLY_HEADER, ...items.map((i) => [i.date, '成品', i.code, i.name, i.qty, null])]
}

export const SEMI_HEADER = ['品號', '品名', '提前日數']
export const DEMAND_HEADER = ['品號', '品名', '單位', '上次進貨日', '需求日', '現有庫存', '預計進廠日', '預交量', '需求量', '預計庫存量', '採購量']
export const PURCHASE_HEADER = ['品號', '品名', '箱數小計', '半成品名稱', '半成品編號', '公斤/箱', '籃數', '箱/桶', '所需桶數']

// ---------- 年份／週次（分配年份 2034）----------
/** 2034-03-01（週三）。第一個週一 = 2034-03-06，往後每 7 天一週。 */
export const FIXED_NOW = new Date('2034-03-01T08:00:00')

/** 以 YYYY-MM-DD 回傳 2034-03-06 起第 n 週（n=0 為 03-06）的週一 */
export function week2034(n) {
  const d = new Date(Date.UTC(2034, 2, 6 + n * 7))
  return d.toISOString().slice(0, 10)
}

/** 日期加天數（YYYY-MM-DD） */
export function addDays(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** 讓瀏覽器認為現在是 2034-03-01，頁面的「生產週」選單才會出現 2034 年的週次 */
export async function freezeBrowserTo2034(page) {
  await page.clock.setFixedTime(FIXED_NOW)
}

/** WeekPicker（元件）選週：label 例「2034 第 3/6 - 3/12 週」 */
export async function pickWeekInPicker(page, monday) {
  const [, m, d] = monday.split('-').map(Number)
  const end = new Date(Date.UTC(2034, m - 1, d + 6))
  const label = `2034 第 ${m}/${d} - ${end.getUTCMonth() + 1}/${end.getUTCDate()} 週`
  await page.locator('.week-picker-input').click()
  await page.getByRole('button', { name: label, exact: true }).click()
}

/** 查詢區的下拉：頁面的 label 與 select 為相鄰兄弟節點（沒有 for 屬性） */
export function fieldSelect(page, label) {
  return page.locator('label', { hasText: label }).locator('xpath=following-sibling::select').first()
}

// ---------- 帳號 ----------
/** 建立只有指定權限碼的角色與使用者，回傳登入憑證 */
export async function createLimitedUser(api, permissionCodes) {
  const { permissionsByModule } = await api.get('/api/roles/permissions')
  const flat = Object.values(permissionsByModule).flat()
  const ids = flat.filter((p) => permissionCodes.includes(p.code)).map((p) => p.id)
  if (ids.length !== permissionCodes.length) {
    throw new Error('找不到全部權限碼：' + permissionCodes.join(',') + '（取得 ' + ids.length + '）')
  }
  const code = uniq('role').toLowerCase()
  const role = await api.post('/api/roles', { code, name: code, description: 'e2e', permissionIds: ids })
  const username = uniq('u').replace(/[^a-zA-Z0-9_.]/g, '_')
  await api.post('/api/users', {
    username,
    email: `${username}@example.com`,
    password: 'Passw0rd!',
    fullName: username,
    roleId: role.id,
  })
  return { username, password: 'Passw0rd!' }
}

/** toast 訊息（Toast 元件 role=alert、class=toast） */
export function toast(page, text) {
  return page.locator('.toast', { hasText: text })
}

export { expect }
