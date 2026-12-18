// E2E 共用工具：打真實後端。測試資料一律透過 API 建立，必要時才用 mock.js 攔截外部系統。

export const ADMIN = { username: 'admin', password: 'admin123' }

/** 以 API 登入，回傳 { token, user } */
export async function apiLogin(request, { username, password } = ADMIN) {
  const res = await request.post('/api/auth/login', { data: { username, password } })
  if (!res.ok()) throw new Error(`登入失敗 ${username}: ${res.status()} ${await res.text()}`)
  return res.json()
}

/** 帶 token 的 API 呼叫；非 2xx 直接丟錯，避免測試資料沒建好卻繼續跑 */
export function apiClient(request, token) {
  const headers = { Authorization: `Bearer ${token}` }
  async function call(method, url, options = {}) {
    const res = await request.fetch(url, { method, ...options, headers: { ...headers, ...options.headers } })
    if (!res.ok()) throw new Error(`${method} ${url} → ${res.status()} ${await res.text()}`)
    const type = res.headers()['content-type'] || ''
    return type.includes('application/json') ? res.json() : res.body()
  }
  return {
    token,
    get: (url, options) => call('GET', url, options),
    post: (url, data, options = {}) => call('POST', url, { data, ...options }),
    put: (url, data, options = {}) => call('PUT', url, { data, ...options }),
    patch: (url, data, options = {}) => call('PATCH', url, { data, ...options }),
    delete: (url, options) => call('DELETE', url, options),
    /** multipart 上傳：fields 為一般欄位，file 為 { name, mimeType, buffer } */
    upload: (url, file, fields = {}, fieldName = 'file') =>
      call('POST', url, { multipart: { ...fields, [fieldName]: file } }),
  }
}

/** 以 API 登入並把 token 寫入瀏覽器 localStorage，頁面開啟即為已登入；回傳帶 token 的 apiClient */
export async function loginAs(page, request, creds = ADMIN) {
  const { token, user } = await apiLogin(request, creds)
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('authToken', t)
      localStorage.setItem('user', JSON.stringify(u))
    },
    [token, user]
  )
  return { ...apiClient(request, token), user }
}

/** 產生不重複的測試用字串，如 e2e_1734512345678_3 */
let seq = 0
export function uniq(prefix = 'e2e') {
  seq += 1
  return `${prefix}_${Date.now()}_${seq}`
}
