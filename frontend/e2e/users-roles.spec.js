import { test, expect } from '@playwright/test'
import { loginAs, apiLogin, apiClient, uniq } from './support/api.js'
import { LoginPage } from './page-objects/LoginPage.js'
import { MainLayout } from './page-objects/MainLayout.js'

const PWD = 'Passw0rd123'

// 每個測試自建、自清資料；帳號與角色代碼一律用 uniq()
let api
let createdUsers
let createdRoles

test.beforeEach(async ({ page, request }) => {
  api = await loginAs(page, request)
  createdUsers = []
  createdRoles = []
})

test.afterEach(async () => {
  // 盡力清除：先刪使用者再刪角色（角色被使用時無法刪除）
  for (const id of createdUsers) await api.delete(`/api/users/${id}`).catch(() => {})
  for (const id of createdRoles) await api.delete(`/api/roles/${id}`).catch(() => {})
})

async function permIds(codes) {
  const data = await api.get('/api/roles/permissions')
  const all = Object.values(data.permissionsByModule).flat()
  return codes.map((c) => {
    const p = all.find((x) => x.code === c)
    if (!p) throw new Error(`找不到權限 ${c}`)
    return p.id
  })
}

async function makeRole(codes = []) {
  const code = uniq('role')
  const role = await api.post('/api/roles', {
    code,
    name: `名_${code}`,
    description: '',
    permissionIds: await permIds(codes),
  })
  createdRoles.push(role.id)
  return { id: role.id, code, name: `名_${code}` }
}

async function makeUser(roleId, extra = {}) {
  const username = uniq('usr')
  const user = await api.post('/api/users', {
    username,
    email: `${username}@example.com`,
    password: PWD,
    fullName: `姓名_${username}`,
    roleId,
    ...extra,
  })
  createdUsers.push(user.id)
  return { id: user.id, username, email: `${username}@example.com`, fullName: `姓名_${username}` }
}

async function loginStatus(request, username, password = PWD) {
  const res = await request.post('/api/auth/login', { data: { username, password } })
  return res.status()
}

// 在乾淨 context 以畫面登入
async function uiLogin(browser, username, password = PWD) {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const login = new LoginPage(page)
  await login.navigate()
  await login.login(username, password)
  await page.waitForURL((u) => !u.pathname.includes('/login'))
  return { ctx, page }
}

function rowOf(page, text) {
  return page.getByRole('row').filter({ hasText: text })
}

test.describe('使用者列表', () => {
  test('列表載入、關鍵字搜尋、角色與狀態篩選', async ({ page }) => {
    const role = await makeRole()
    const u1 = await makeUser(role.id)
    const u2 = await makeUser(role.id)
    await api.patch(`/api/users/${u2.id}/toggle`)

    await page.goto('/users')
    await expect(page.getByRole('heading', { name: '使用者管理' })).toBeVisible()
    await expect(rowOf(page, 'admin').first()).toBeVisible()

    // 關鍵字（帳號）
    await page.getByLabel('搜尋').fill(u1.username)
    await expect(rowOf(page, u1.username)).toHaveCount(1)
    await expect(rowOf(page, u2.username)).toHaveCount(0)

    // 以 Email 搜尋
    await page.getByLabel('搜尋').fill(u2.email)
    await expect(rowOf(page, u2.username)).toHaveCount(1)

    // 角色篩選 + 狀態篩選
    // 清空關鍵字會觸發 300ms debounce 查詢；等它完成再切篩選，
    // 否則該查詢帶著舊篩選條件（stale closure）可能覆蓋後續結果（見回報的程式 bug）
    const cleared = page.waitForResponse((r) => /\/api\/users\?/.test(r.url()) && !r.url().includes('keyword=' + encodeURIComponent(u2.email)))
    await page.getByLabel('搜尋').fill('')
    await cleared
    await page.getByLabel('角色篩選').selectOption({ label: role.name })
    await expect(rowOf(page, u1.username)).toHaveCount(1)
    await expect(rowOf(page, u2.username)).toHaveCount(1)
    await expect(rowOf(page, 'admin')).toHaveCount(0)

    await page.getByLabel('狀態篩選').selectOption({ label: '停用' })
    await expect(rowOf(page, u2.username)).toHaveCount(1)
    await expect(rowOf(page, u1.username)).toHaveCount(0)

    await page.getByLabel('狀態篩選').selectOption({ label: '啟用' })
    await expect(rowOf(page, u1.username)).toHaveCount(1)
    await expect(rowOf(page, u2.username)).toHaveCount(0)
  })

  test('搜尋不到資料顯示查無使用者', async ({ page }) => {
    await page.goto('/users')
    await page.getByLabel('搜尋').fill(uniq('nobody'))
    await expect(page.getByText('查無使用者')).toBeVisible()
  })

  test('點帳號欄標題可切換升冪與降冪排序', async ({ page }) => {
    const role = await makeRole()
    const a = await makeUser(role.id)
    const b = await makeUser(role.id)
    await page.goto('/users')
    await page.getByLabel('角色篩選').selectOption({ label: role.name })
    await expect(rowOf(page, a.username)).toHaveCount(1)

    const header = page.getByRole('columnheader', { name: /^帳號/ })
    await header.click()
    await expect(header).toContainText('▲')
    const asc = await page.getByRole('row').filter({ hasText: /usr_/ }).allTextContents()
    expect(asc[0]).toContain(a.username)
    expect(asc[1]).toContain(b.username)

    await header.click()
    await expect(header).toContainText('▼')
    await expect(page.getByRole('row').filter({ hasText: /usr_/ }).first()).toContainText(b.username)
  })

  test('建立使用者按鈕導向建立頁，編輯按鈕導向編輯頁', async ({ page }) => {
    const role = await makeRole()
    const u = await makeUser(role.id)
    await page.goto('/users')
    await page.getByRole('button', { name: '建立使用者' }).click()
    await expect(page).toHaveURL(/\/users\/create$/)

    await page.goto('/users')
    await page.getByLabel('搜尋').fill(u.username)
    await rowOf(page, u.username).getByRole('button', { name: '編輯' }).click()
    await expect(page).toHaveURL(new RegExp(`/users/${u.id}/edit$`))
  })
})

test.describe('新增使用者', () => {
  test('新增一般角色使用者後可用該帳號登入', async ({ page, browser }) => {
    const role = await makeRole()
    const username = uniq('new')
    await page.goto('/users/create')
    await page.getByLabel(/帳號/).fill(username)
    await page.getByLabel(/Email/).fill(`${username}@example.com`)
    await page.getByLabel(/密碼/).fill(PWD)
    await page.getByLabel(/姓名/).fill('新使用者')
    await page.getByLabel(/角色/).selectOption({ label: role.name })
    await page.getByLabel('部門').fill('資訊部')
    await page.getByLabel('電話').fill('02-1234')
    await page.getByRole('button', { name: '建立', exact: true }).click()

    await expect(page).toHaveURL(/\/users$/)
    await expect(page.getByText('使用者建立成功')).toBeVisible()
    await page.getByLabel('搜尋').fill(username)
    await expect(rowOf(page, username)).toContainText('資訊部')
    await expect(rowOf(page, username)).toContainText('啟用')

    const list = await api.get('/api/users', { params: { keyword: username } })
    createdUsers.push(list.users[0].id)

    const { ctx, page: p2 } = await uiLogin(browser, username)
    await expect(p2.getByTestId('sidebar')).toBeVisible()
    await expect(p2.getByText('新使用者')).toBeVisible()
    await ctx.close()
  })

  test('業務角色需選通路：預設全選、可全不選觸發驗證，選部分通路後建立並登入', async ({ page, browser }) => {
    const roles = (await api.get('/api/roles')).roles
    const sales = roles.find((r) => r.code === 'sales')
    expect(sales, '資料庫需有 sales 角色').toBeTruthy()
    const channels = await api.get('/api/channels')
    expect(channels.length).toBeGreaterThan(1)
    const picked = channels.slice(0, 2)

    const username = uniq('sal')
    await page.goto('/users/create')
    await page.getByLabel(/帳號/).fill(username)
    await page.getByLabel(/Email/).fill(`${username}@example.com`)
    await page.getByLabel(/密碼/).fill(PWD)
    await page.getByLabel(/姓名/).fill('業務員')
    // 未選業務角色前不顯示通路
    await expect(page.getByRole('button', { name: '全選' })).toHaveCount(0)
    await page.getByLabel(/角色/).selectOption({ label: sales.name })

    // 預設全選
    for (const ch of channels) await expect(page.getByRole('checkbox', { name: ch, exact: true })).toBeChecked()

    // 全不選 → 驗證錯誤
    await page.getByRole('button', { name: '全不選' }).click()
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('業務角色需選擇至少一個通路')).toBeVisible()
    await expect(page).toHaveURL(/\/users\/create$/)

    for (const ch of picked) await page.getByRole('checkbox', { name: ch, exact: true }).check()
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page).toHaveURL(/\/users$/)

    const list = await api.get('/api/users', { params: { keyword: username } })
    const id = list.users[0].id
    createdUsers.push(id)
    const detail = await api.get(`/api/users/${id}`)
    expect([...detail.channels].sort()).toEqual([...picked].sort())

    const { ctx } = await uiLogin(browser, username)
    await ctx.close()
  })

  test('必填欄位未填時顯示各欄位錯誤，且不送出', async ({ page }) => {
    await page.goto('/users/create')
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('帳號為必填')).toBeVisible()
    await expect(page.getByText('Email 為必填')).toBeVisible()
    await expect(page.getByText('密碼為必填')).toBeVisible()
    await expect(page.getByText('姓名為必填')).toBeVisible()
    await expect(page.getByText('角色為必填')).toBeVisible()
    await expect(page).toHaveURL(/\/users\/create$/)
  })

  test('帳號長度、Email 格式與密碼強度驗證', async ({ page }) => {
    await page.goto('/users/create')
    await page.getByLabel(/帳號/).fill('ab')
    await page.getByLabel(/Email/).fill('not-an-email')
    await page.getByLabel(/密碼/).fill('12345678')
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('帳號長度為 3-50 個字元')).toBeVisible()
    await expect(page.getByText('Email 格式無效')).toBeVisible()
    await expect(page.getByText('密碼須包含英文字母', { exact: true })).toBeVisible()

    await page.getByLabel(/密碼/).fill('abcdefgh')
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('密碼須包含數字', { exact: true })).toBeVisible()

    await page.getByLabel(/密碼/).fill('a1')
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('密碼至少 8 個字元')).toBeVisible()

    // 帳號欄會過濾掉中文與特殊符號
    await page.getByLabel(/帳號/).fill('中文-abc!')
    await expect(page.getByLabel(/帳號/)).toHaveValue('abc')
  })

  test('帳號重複顯示「此帳號已被使用」', async ({ page }) => {
    const role = await makeRole()
    await page.goto('/users/create')
    await page.getByLabel(/帳號/).fill('admin')
    await page.getByLabel(/Email/).fill(`${uniq('x')}@example.com`)
    await page.getByLabel(/密碼/).fill(PWD)
    await page.getByLabel(/姓名/).fill('重複')
    await page.getByLabel(/角色/).selectOption({ label: role.name })
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('此帳號已被使用').first()).toBeVisible()
    await expect(page).toHaveURL(/\/users\/create$/)
  })

  test('Email 重複顯示「此 Email 已被使用」', async ({ page }) => {
    const role = await makeRole()
    const existing = await makeUser(role.id)
    await page.goto('/users/create')
    await page.getByLabel(/帳號/).fill(uniq('dup'))
    await page.getByLabel(/Email/).fill(existing.email)
    await page.getByLabel(/密碼/).fill(PWD)
    await page.getByLabel(/姓名/).fill('重複信箱')
    await page.getByLabel(/角色/).selectOption({ label: role.name })
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('此 Email 已被使用').first()).toBeVisible()
  })

  test('取消回到使用者列表', async ({ page }) => {
    await page.goto('/users/create')
    await page.getByRole('button', { name: '取消' }).click()
    await expect(page).toHaveURL(/\/users$/)
  })
})

test.describe('編輯 / 停用 / 刪除使用者', () => {
  test('編輯姓名、部門、角色與密碼，新密碼可登入、舊密碼不可', async ({ page, request }) => {
    const roleA = await makeRole()
    const roleB = await makeRole()
    const u = await makeUser(roleA.id)

    await page.goto('/users')
    await page.getByLabel('搜尋').fill(u.username)
    await rowOf(page, u.username).getByRole('button', { name: '編輯' }).click()
    await expect(page.getByRole('heading', { name: '編輯使用者' })).toBeVisible()
    await expect(page.getByLabel(/帳號/)).toHaveValue(u.username)
    await expect(page.getByLabel(/角色/)).toHaveValue(String(roleA.id))

    await page.getByLabel(/姓名/).fill('改過的姓名')
    await page.getByLabel('部門').fill('新部門')
    await page.getByLabel(/角色/).selectOption({ label: roleB.name })
    await page.getByLabel(/密碼/).fill('NewPassw0rd9')
    await page.getByRole('button', { name: '更新', exact: true }).click()

    await expect(page).toHaveURL(/\/users$/)
    await expect(page.getByText('使用者更新成功')).toBeVisible()
    const detail = await api.get(`/api/users/${u.id}`)
    expect(detail.fullName).toBe('改過的姓名')
    expect(detail.department).toBe('新部門')
    expect(detail.role.id).toBe(roleB.id)

    expect(await loginStatus(request, u.username, 'NewPassw0rd9')).toBe(200)
    expect(await loginStatus(request, u.username, PWD)).not.toBe(200)
  })

  test('編輯時密碼留空不變更密碼', async ({ page, request }) => {
    const role = await makeRole()
    const u = await makeUser(role.id)
    await page.goto(`/users/${u.id}/edit`)
    await expect(page.getByLabel(/姓名/)).toHaveValue(u.fullName)
    await page.getByLabel('電話').fill('0912')
    await page.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page).toHaveURL(/\/users$/)
    expect(await loginStatus(request, u.username)).toBe(200)
  })

  test('編輯驗證：姓名必填、Email 格式、密碼至少 6 字元、帳號重複', async ({ page }) => {
    const role = await makeRole()
    const u = await makeUser(role.id)
    await page.goto(`/users/${u.id}/edit`)
    await expect(page.getByLabel(/帳號/)).toHaveValue(u.username)

    await page.getByLabel(/姓名/).fill('')
    await page.getByLabel(/Email/).fill('bad')
    await page.getByLabel(/密碼/).fill('12345')
    await page.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page.getByText('姓名為必填')).toBeVisible()
    await expect(page.getByText('Email 格式無效')).toBeVisible()
    await expect(page.getByText('密碼至少 6 個字元')).toBeVisible()

    await page.getByLabel(/姓名/).fill('ok')
    await page.getByLabel(/Email/).fill(u.email)
    await page.getByLabel(/密碼/).fill('')
    await page.getByLabel(/帳號/).fill('admin')
    await page.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: /already exists/i })).toBeVisible()
    await expect(page).toHaveURL(/\/edit$/)
  })

  test('編輯業務角色使用者的通路並儲存', async ({ page }) => {
    const sales = (await api.get('/api/roles')).roles.find((r) => r.code === 'sales')
    const channels = await api.get('/api/channels')
    const u = await makeUser(sales.id, { channels: [channels[0]] })

    // 先確認 API 端資料正確，才能判斷後面的 UI 問題
    expect((await api.get(`/api/users/${u.id}`)).channels).toEqual([channels[0]])
    await page.goto(`/users/${u.id}/edit`)
    await expect(page.getByRole('checkbox', { name: channels[0], exact: true })).toBeChecked()
    // 只勾既有的一個通路（曾有載入競態把全部通路勾上，重複開啟驗證）
    for (let i = 0; i < 5; i++) {
      await page.goto(`/users/${u.id}/edit`)
      await expect(page.getByRole('checkbox', { name: channels[0], exact: true })).toBeChecked()
      await page.waitForLoadState('networkidle')
      await expect(page.locator('input[type=checkbox]:checked')).toHaveCount(1)
    }
    await page.getByRole('checkbox', { name: channels[0], exact: true }).uncheck()
    await page.getByRole('checkbox', { name: channels[1], exact: true }).check()
    await page.getByRole('checkbox', { name: channels[2], exact: true }).check()
    await page.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page).toHaveURL(/\/users$/)
    const detail = await api.get(`/api/users/${u.id}`)
    expect([...detail.channels].sort()).toEqual([channels[1], channels[2]].sort())
  })

  test('停用需確認，停用後無法登入；再啟用後恢復', async ({ page, request }) => {
    const role = await makeRole()
    const u = await makeUser(role.id)
    await page.goto('/users')
    await page.getByLabel('搜尋').fill(u.username)
    const row = rowOf(page, u.username)

    // 取消不變更
    await row.getByRole('button', { name: '停用' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toContainText(`確定要停用使用者「${u.username}」`)
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(row).toContainText('啟用')

    await row.getByRole('button', { name: '停用' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '停用' }).click()
    await expect(row.locator('.badge')).toHaveText('停用')
    expect(await loginStatus(request, u.username)).toBeGreaterThanOrEqual(400)

    // 啟用不需確認
    await row.getByRole('button', { name: '啟用' }).click()
    await expect(row.locator('.badge')).toHaveText('啟用')
    expect(await loginStatus(request, u.username)).toBe(200)
  })

  test('刪除使用者：確認視窗取消不刪、確認後從列表消失且無法登入', async ({ page, request }) => {
    const role = await makeRole()
    const u = await makeUser(role.id)
    await page.goto('/users')
    await page.getByLabel('搜尋').fill(u.username)
    const row = rowOf(page, u.username)

    await row.getByRole('button', { name: '刪除' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
    await expect(row).toHaveCount(1)

    await row.getByRole('button', { name: '刪除' }).click()
    await expect(page.getByRole('alertdialog')).toContainText(`確定要刪除使用者「${u.username}」`)
    await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click()
    await expect(page.getByText(`使用者 ${u.username} 已刪除`)).toBeVisible()
    await expect(row).toHaveCount(0)
    expect(await loginStatus(request, u.username)).toBeGreaterThanOrEqual(400)
  })

  test('帳號登入失敗 5 次會被鎖定，鎖定後正確密碼也無法登入', async ({ request }) => {
    const role = await makeRole()
    const u = await makeUser(role.id)
    for (let i = 0; i < 5; i++) await loginStatus(request, u.username, 'WrongPass1')
    expect(await loginStatus(request, u.username)).toBeGreaterThanOrEqual(400)
    const detail = await api.get(`/api/users/${u.id}`)
    expect(detail.isLocked).toBe(true)
  })

  // 現況：系統沒有「解鎖」功能（UI 無按鈕、後端僅 AuthService 會 setIsLocked(true)，編輯/toggle 都不會清除鎖定）
  test.fixme('管理者可解除使用者鎖定（目前無此功能）', async () => {})
})

test.describe('角色管理', () => {
  test('列表顯示角色代碼、名稱與描述', async ({ page }) => {
    const role = await makeRole()
    await api.put(`/api/roles/${role.id}`, { name: role.name, description: '描述文字', permissionIds: [] })
    await page.goto('/roles')
    await expect(page.getByRole('heading', { name: '角色管理' })).toBeVisible()
    const row = rowOf(page, role.code)
    await expect(row).toContainText(role.name)
    await expect(row).toContainText('描述文字')
    await expect(rowOf(page, 'admin').first()).toBeVisible()
  })

  test('新增角色並勾選權限，建立後權限正確儲存', async ({ page }) => {
    const code = uniq('newrole')
    await page.goto('/roles')
    await page.getByRole('button', { name: '建立角色' }).click()
    await expect(page).toHaveURL(/\/roles\/create$/)
    await page.getByLabel(/代碼/).fill(code)
    await page.getByLabel(/名稱/).fill(`名_${code}`)
    await page.getByLabel('描述').fill('測試角色')
    await page.getByRole('checkbox', { name: /user\.view$/ }).check()
    await page.getByRole('checkbox', { name: /role\.view$/ }).check()
    await page.getByRole('button', { name: '建立', exact: true }).click()

    await expect(page).toHaveURL(/\/roles$/)
    await expect(page.getByText('角色已建立')).toBeVisible()
    await expect(rowOf(page, code)).toContainText('測試角色')

    const roles = (await api.get('/api/roles')).roles
    const created = roles.find((r) => r.code === code)
    createdRoles.push(created.id)
    const detail = await api.get(`/api/roles/${created.id}`)
    expect(detail.permissions.map((p) => p.code).sort()).toEqual(['role.view', 'user.view'])
  })

  test('模組「全選」可勾選整個模組的權限', async ({ page }) => {
    await page.goto('/roles/create')
    const all = page.getByRole('checkbox', { name: '全選 使用者管理' })
    await all.check()
    for (const c of ['user.view', 'user.create', 'user.edit', 'user.delete']) {
      await expect(page.getByRole('checkbox', { name: new RegExp(`${c.replace('.', '\\.')}$`) })).toBeChecked()
    }
    await page.getByRole('checkbox', { name: /user\.delete$/ }).uncheck()
    await expect(all).not.toBeChecked()
  })

  test('新增角色驗證：代碼與名稱必填、代碼重複', async ({ page }) => {
    await page.goto('/roles/create')
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByText('代碼為必填')).toBeVisible()
    await expect(page.getByText('名稱為必填')).toBeVisible()

    await page.getByLabel(/代碼/).fill('admin')
    await page.getByLabel(/名稱/).fill('重複代碼')
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Role code already exists' })).toBeVisible()
    await expect(page).toHaveURL(/\/roles\/create$/)
  })

  test('編輯角色：代碼唯讀，可改名稱、描述與權限', async ({ page }) => {
    const role = await makeRole(['user.view'])
    await page.goto('/roles')
    await rowOf(page, role.code).getByRole('button', { name: '編輯' }).click()
    await expect(page.getByRole('heading', { name: `編輯角色：${role.name}` })).toBeVisible()
    await expect(page.getByLabel('代碼', { exact: true }).or(page.locator('input[readonly]'))).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: /user\.view$/ })).toBeChecked()

    await page.getByLabel(/名稱/).fill(`${role.name}_改`)
    await page.getByLabel('描述').fill('改過描述')
    await page.getByRole('checkbox', { name: /user\.view$/ }).uncheck()
    await page.getByRole('checkbox', { name: /role\.view$/ }).check()
    await page.getByRole('button', { name: '儲存' }).click()

    await expect(page).toHaveURL(/\/roles$/)
    await expect(page.getByText('角色已更新')).toBeVisible()
    const detail = await api.get(`/api/roles/${role.id}`)
    expect(detail.name).toBe(`${role.name}_改`)
    expect(detail.description).toBe('改過描述')
    expect(detail.permissions.map((p) => p.code)).toEqual(['role.view'])
  })

  test('編輯角色名稱清空顯示必填錯誤', async ({ page }) => {
    const role = await makeRole()
    await page.goto(`/roles/${role.id}/edit`)
    await page.getByLabel(/名稱/).fill('')
    await page.getByRole('button', { name: '儲存' }).click()
    await expect(page.getByText('名稱為必填')).toBeVisible()
  })

  test('刪除角色：取消不刪、確認後消失', async ({ page }) => {
    const role = await makeRole()
    await page.goto('/roles')
    const row = rowOf(page, role.code)

    page.once('dialog', (d) => d.dismiss())
    await row.getByRole('button', { name: '刪除' }).click()
    await expect(row).toHaveCount(1)

    page.once('dialog', (d) => {
      expect(d.message()).toContain(role.name)
      return d.accept()
    })
    await row.getByRole('button', { name: '刪除' }).click()
    await expect(row).toHaveCount(0)
    const roles = (await api.get('/api/roles')).roles
    expect(roles.some((r) => r.id === role.id)).toBe(false)
  })

  test('角色仍有使用者時無法刪除並顯示錯誤', async ({ page }) => {
    const role = await makeRole()
    await makeUser(role.id)
    await page.goto('/roles')
    page.once('dialog', (d) => d.accept())
    await rowOf(page, role.code).getByRole('button', { name: '刪除' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '已有帳號使用角色，不能刪除' })).toBeVisible()
    await expect(rowOf(page, role.code)).toHaveCount(1)
  })
})

test.describe('權限控管', () => {
  test('新增部分權限角色與使用者：側邊選單只顯示對應項目，無權限網址被導回首頁、API 回 403', async ({ page, browser, request }) => {
    // 以畫面新增角色（勾 user.view 與 sales_forecast_config.view）
    const code = uniq('part')
    await page.goto('/roles/create')
    await page.getByLabel(/代碼/).fill(code)
    await page.getByLabel(/名稱/).fill(`名_${code}`)
    await page.getByRole('checkbox', { name: /user\.view$/ }).check()
    await page.getByRole('checkbox', { name: /sales_forecast_config\.view$/ }).check()
    await page.getByRole('button', { name: '建立', exact: true }).click()
    await expect(page).toHaveURL(/\/roles$/)
    const role = (await api.get('/api/roles')).roles.find((r) => r.code === code)
    createdRoles.push(role.id)
    const u = await makeUser(role.id)

    const { ctx, page: p2 } = await uiLogin(browser, u.username)
    const layout = new MainLayout(p2)
    // 首頁 Dashboard
    await expect(p2.getByRole('heading', { name: '儀表板' })).toBeVisible()
    await expect(p2.getByText('歡迎使用需求規劃平台')).toBeVisible()
    // 側邊選單只有兩個項目
    await expect(layout.usersLink).toBeVisible()
    await expect(layout.sidebar.getByRole('link', { name: '銷售預估量-表單設定' })).toBeVisible()
    await expect(layout.sidebar.getByRole('link')).toHaveCount(2)
    await expect(layout.sidebar.getByRole('link', { name: '角色管理' })).toHaveCount(0)

    // 有權限的頁面可進入
    await layout.clickUsers()
    await expect(p2.getByRole('heading', { name: '使用者管理' })).toBeVisible()

    // 沒權限的網址被導回首頁
    for (const path of ['/roles', '/production-plan', '/weekly-schedule', '/material-demand/form']) {
      await p2.goto(path)
      await expect(p2.getByRole('heading', { name: '儀表板' })).toBeVisible()
      expect(new URL(p2.url()).pathname).toBe('/')
    }
    await ctx.close()

    // API 層：沒權限 403，有權限 200
    const { token } = await apiLogin(request, { username: u.username, password: PWD })
    const limited = apiClient(request, token)
    await expect(limited.get('/api/users')).resolves.toBeTruthy()
    for (const [method, url, data] of [
      ['get', '/api/roles'],
      ['get', '/api/roles/permissions'],
      ['post', '/api/users', { username: uniq('x'), email: 'a@b.co', password: PWD, fullName: 'x', roleId: role.id }],
      ['delete', `/api/users/${u.id}`],
      ['patch', `/api/users/${u.id}/toggle`],
    ]) {
      const res = await request.fetch(url, {
        method,
        data,
        headers: { Authorization: `Bearer ${token}` },
      })
      expect(res.status(), `${method} ${url}`).toBe(403)
    }
  })

  test('編輯角色移除權限後，該角色使用者重新登入選單隨之減少', async ({ page, browser }) => {
    const role = await makeRole(['user.view', 'role.view'])
    const u = await makeUser(role.id)

    let s = await uiLogin(browser, u.username)
    await expect(new MainLayout(s.page).sidebar.getByRole('link')).toHaveCount(2)
    await s.ctx.close()

    // 於畫面取消 role.view
    await page.goto(`/roles/${role.id}/edit`)
    await page.getByRole('checkbox', { name: /role\.view$/ }).uncheck()
    await page.getByRole('button', { name: '儲存' }).click()
    await expect(page).toHaveURL(/\/roles$/)

    s = await uiLogin(browser, u.username)
    const layout = new MainLayout(s.page)
    await expect(layout.usersLink).toBeVisible()
    await expect(layout.sidebar.getByRole('link')).toHaveCount(1)
    await s.ctx.close()
  })

  test('未登入直接開受保護頁面會導向登入頁', async ({ browser }) => {
    const ctx = await browser.newContext()
    const p = await ctx.newPage()
    await p.goto('/users')
    await expect(p).toHaveURL(/\/login/)
    await ctx.close()
  })
})
