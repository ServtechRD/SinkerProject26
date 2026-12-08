import { describe, it, expect } from 'vitest'
import { filenameFromDisposition } from '../forecastPeriod'

describe('filenameFromDisposition', () => {
  it('解碼 filename*=UTF-8 檔名', () => {
    const h = `attachment; filename*=UTF-8''${encodeURIComponent('禮品_全聯.xlsx')}`
    expect(filenameFromDisposition(h)).toBe('禮品_全聯.xlsx')
  })

  it('解析帶引號的 filename', () => {
    expect(filenameFromDisposition('attachment; filename="x.xlsx"')).toBe('x.xlsx')
  })

  it('filename* 解碼失敗時退回 filename=', () => {
    expect(filenameFromDisposition("attachment; filename*=UTF-8''%E0%A4%A; filename=\"fb.xlsx\"")).toBe('fb.xlsx')
  })

  it('無標頭回傳 null', () => {
    expect(filenameFromDisposition(undefined)).toBeNull()
  })
})
