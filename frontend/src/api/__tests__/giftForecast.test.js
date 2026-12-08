import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { uploadGiftForecast, downloadGiftTemplate } from '../giftForecast'
import api from '../axios'

vi.mock('../axios', () => ({
  default: { post: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}))

describe('giftForecast API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uploadGiftForecast 的 FormData 含 periodRef 與 channel', async () => {
    api.post.mockResolvedValue({ data: { rows_processed: 3 } })
    const file = new File(['t'], 't.xlsx')

    const result = await uploadGiftForecast(file, 'P:7', '全聯')

    expect(result).toEqual({ rows_processed: 3 })
    const [url, body] = api.post.mock.calls[0]
    expect(url).toBe('/api/gift-sales-forecast/upload')
    expect(body.get('periodRef')).toBe('P:7')
    expect(body.get('channel')).toBe('全聯')
    expect(body.get('month')).toBeNull()
  })

  it('downloadGiftTemplate 帶 periodRef，並使用 Content-Disposition 解碼後檔名', async () => {
    const name = '禮品銷售預估量上傳範本_全聯_檔期2027CNY.xlsx'
    api.get.mockResolvedValue({
      data: new Blob(['x']),
      headers: { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` },
    })
    window.URL.createObjectURL = vi.fn().mockReturnValue('blob:u')
    window.URL.revokeObjectURL = vi.fn()
    const link = { href: '', download: '', click: vi.fn() }
    vi.spyOn(document, 'createElement').mockReturnValue(link)
    vi.spyOn(document.body, 'appendChild').mockImplementation(() => {})
    vi.spyOn(document.body, 'removeChild').mockImplementation(() => {})

    await downloadGiftTemplate('全聯', 'P:7')

    expect(api.get).toHaveBeenCalledWith('/api/gift-sales-forecast/template', {
      params: { channel: '全聯', periodRef: 'P:7' },
      responseType: 'blob',
    })
    expect(link.download).toBe(name)
  })
})
