import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../axios', () => ({ default: { get: vi.fn() } }))

import api from '../axios'

describe('getChannels', () => {
  beforeEach(() => {
    vi.resetModules()
    api.get.mockReset()
  })

  it('呼叫 /api/channels 並快取結果', async () => {
    api.get.mockResolvedValue({ data: ['經銷', '康達盛通'] })
    const { getChannels } = await import('../channels')
    expect(await getChannels()).toEqual(['經銷', '康達盛通'])
    expect(await getChannels()).toEqual(['經銷', '康達盛通'])
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.get).toHaveBeenCalledWith('/api/channels')
  })

  it('失敗時清除快取，下次重新呼叫', async () => {
    api.get.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ data: ['經銷'] })
    const { getChannels } = await import('../channels')
    await expect(getChannels()).rejects.toThrow('network')
    expect(await getChannels()).toEqual(['經銷'])
    expect(api.get).toHaveBeenCalledTimes(2)
  })
})
