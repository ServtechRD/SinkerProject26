import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import api from '../axios'

const onRejected = api.interceptors.response.handlers[0].rejected

function makeError(status, url) {
  return { response: { status }, config: { url } }
}

describe('axios 401 攔截器', () => {
  const originalLocation = window.location

  beforeEach(() => {
    localStorage.setItem('authToken', 'tok')
    localStorage.setItem('user', '{"id":1}')
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { assign: vi.fn() },
    })
  })

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    localStorage.clear()
  })

  it('一般 API 回 401 時清除登入資訊並導向 /login', async () => {
    const err = makeError(401, '/api/sales-forecast')
    await expect(onRejected(err)).rejects.toBe(err)
    expect(localStorage.getItem('authToken')).toBeNull()
    expect(localStorage.getItem('user')).toBeNull()
    expect(window.location.assign).toHaveBeenCalledWith('/login')
  })

  it('登入請求回 401 時不導頁', async () => {
    const err = makeError(401, '/api/auth/login')
    await expect(onRejected(err)).rejects.toBe(err)
    expect(localStorage.getItem('authToken')).toBe('tok')
    expect(window.location.assign).not.toHaveBeenCalled()
  })

  it('非 401 錯誤不處理', async () => {
    const err = makeError(500, '/api/sales-forecast')
    await expect(onRejected(err)).rejects.toBe(err)
    expect(localStorage.getItem('authToken')).toBe('tok')
    expect(window.location.assign).not.toHaveBeenCalled()
  })
})
