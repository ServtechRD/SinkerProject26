import api from './axios'

export function getInventoryIntegration(month, startDate, endDate, version) {
  const params = { month }
  if (startDate) params.startDate = startDate
  if (endDate) params.endDate = endDate
  if (version) params.version = version

  return api
    .get('/api/inventory-integration', { params })
    .then((r) => r.data)
}

export function getInventoryVersions(month) {
  const params = month ? { month } : {}
  return api.get('/api/inventory-integration/versions', { params }).then((r) => r.data)
}

/** modifiedSubtotals：{ 來源列 id: 修改後小計 }，只套用到新版本 */
export function copyInventoryVersion(version, modifiedSubtotals = {}) {
  return api
    .post('/api/inventory-integration/copy-version', modifiedSubtotals, { params: { version } })
    .then((r) => r.data)
}

export function updateModifiedSubtotal(id, modifiedSubtotal) {
  return api
    .put(`/api/inventory-integration/${id}`, { modifiedSubtotal })
    .then((r) => r.data)
}
