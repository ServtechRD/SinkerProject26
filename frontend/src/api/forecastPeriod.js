import api from './axios'

const BASE = '/api/sales-forecast/period'

export function listPeriods() {
  return api.get(BASE).then((r) => r.data)
}

export function createPeriod(data) {
  return api.post(BASE, data).then((r) => r.data)
}

export function updatePeriod(id, data) {
  return api.put(`${BASE}/${id}`, data).then((r) => r.data)
}

export function getPeriodDetail(id) {
  return api.get(`${BASE}/${id}/detail`).then((r) => r.data)
}

export function getPeriodLogs(id) {
  return api.get(`${BASE}/${id}/logs`).then((r) => r.data)
}

export function reopenPeriod(id, payload) {
  return api.post(`${BASE}/${id}/reopen`, payload).then((r) => r.data)
}

export function endPeriodReopen(id, channel) {
  return api.post(`${BASE}/${id}/reopen/end`, { channel }).then((r) => r.data)
}

export function listPeriodOptions() {
  return api.get(`${BASE}/options`).then((r) => r.data)
}

/**
 * 從 Content-Disposition 取出檔名；優先 filename*=UTF-8''（需解碼），其次 filename=，取不到回傳 null。
 */
export function filenameFromDisposition(header) {
  if (!header) return null
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)
  if (star) {
    try {
      return decodeURIComponent(star[1].trim())
    } catch {
      // 解碼失敗就往下用一般 filename
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header)
  return plain ? plain[1].trim() : null
}
