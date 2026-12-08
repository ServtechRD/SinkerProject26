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
