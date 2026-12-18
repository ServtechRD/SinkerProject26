// E2E 例外用：只攔截無法用真實 API 測的請求（外部 ERP／PDCA、或無法穩定造出的資料）。
// 一般情況請用 api.js 打真實後端。

/**
 * 攔截指定的 /api 請求，其餘照常送到真實後端。
 * routes 以「METHOD 路徑」為鍵（路徑不含 query，可用 * 當單段萬用字元），值可為：
 *  - 任意 JSON 資料 → 回 200
 *  - respond(status, body) 產生的非 200 回應
 *  - async (request, url) => 上述兩種之一
 * 回傳 calls：依序記錄被攔截的請求 { method, path, search, body }。
 */
export async function mockApi(page, routes) {
  const calls = []
  const entries = Object.entries(routes).map(([key, value]) => {
    const [method, pattern] = key.split(' ')
    const re = new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+') + '$')
    return { method, re, value }
  })

  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const hit = entries.find((e) => e.method === request.method() && e.re.test(url.pathname))
    if (!hit) return route.continue()

    let body = null
    try {
      body = request.postDataJSON()
    } catch {
      body = request.postData()
    }
    calls.push({ method: request.method(), path: url.pathname, search: url.search, body })

    const result = typeof hit.value === 'function' ? await hit.value(request, url) : hit.value
    if (result && result.__raw) {
      return route.fulfill({ status: result.status, json: result.body ?? {} })
    }
    return route.fulfill({ status: 200, json: result ?? {} })
  })
  return calls
}

/** 產生 mockApi 的非 200 回應 */
export function respond(status, body) {
  return { __raw: true, status, body }
}
