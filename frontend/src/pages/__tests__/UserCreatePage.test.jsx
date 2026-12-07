import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import AuthContext from '../../contexts/AuthContext'
import { ToastProvider } from '../../components/Toast'
import UserCreatePage from '../users/UserCreatePage'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('../../api/channels', () => ({
  getChannels: vi.fn().mockResolvedValue(['經銷', '康達盛通', '愛買', '楓康', '美廉社', '康是美', '全聯',
    '大全聯', '電商', '7-11', '全家', '萊爾富', 'OK便利', '好市多']),
}))

vi.mock('../../api/users', () => ({
  createUser: vi.fn(),
  listRoles: vi.fn(),
}))

import { createUser, listRoles } from '../../api/users'

const MOCK_ROLES = [
  { id: 1, code: 'admin', name: 'Administrator' },
  { id: 2, code: 'sales', name: 'Sales' },
]

const authValue = { token: 'test', user: { username: 'admin' }, isAuthenticated: true, login: vi.fn(), logout: vi.fn() }

function renderPage() {
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={authValue}>
        <ToastProvider>
          <UserCreatePage />
        </ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

describe('UserCreatePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listRoles.mockResolvedValue(MOCK_ROLES)
    createUser.mockResolvedValue({ id: 3, username: 'newuser' })
  })

  it('renders create form with all fields', async () => {
    renderPage()
    await waitFor(() => {
      expect(screen.getByLabelText(/帳號/)).toBeInTheDocument()
      expect(screen.getByLabelText(/Email/)).toBeInTheDocument()
      expect(screen.getByLabelText(/密碼/)).toBeInTheDocument()
      expect(screen.getByLabelText(/姓名/)).toBeInTheDocument()
      expect(screen.getByLabelText(/角色/)).toBeInTheDocument()
      expect(screen.getByLabelText(/部門/)).toBeInTheDocument()
      expect(screen.getByLabelText(/電話/)).toBeInTheDocument()
    })
  })

  it('shows validation errors on empty submit', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/帳號/)).toBeInTheDocument())

    await user.click(screen.getByText('建立'))

    expect(screen.getByText('帳號為必填')).toBeInTheDocument()
    expect(screen.getByText('Email 為必填')).toBeInTheDocument()
    expect(screen.getByText('密碼為必填')).toBeInTheDocument()
    expect(screen.getByText('姓名為必填')).toBeInTheDocument()
    expect(screen.getByText('角色為必填')).toBeInTheDocument()
  })

  it('submits valid form and navigates', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/帳號/)).toBeInTheDocument())

    await user.type(screen.getByLabelText(/帳號/), 'newuser')
    await user.type(screen.getByLabelText(/Email/), 'new@test.com')
    await user.type(screen.getByLabelText(/密碼/), 'password123')
    await user.type(screen.getByLabelText(/姓名/), 'New User')
    await user.selectOptions(screen.getByLabelText(/角色/), '1')

    await user.click(screen.getByText('建立'))

    await waitFor(() => {
      expect(createUser).toHaveBeenCalledWith(expect.objectContaining({
        username: 'newuser',
        email: 'new@test.com',
        password: 'password123',
        fullName: 'New User',
        roleId: 1,
      }))
      expect(mockNavigate).toHaveBeenCalledWith('/users')
    })
  })

  it('shows channels when sales role selected', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/角色/)).toBeInTheDocument())

    await user.selectOptions(screen.getByLabelText(/角色/), '2')

    expect(screen.getByText('全聯')).toBeInTheDocument()
    expect(screen.getByText('康達盛通')).toBeInTheDocument()
  })

  it('sales 角色通路勾選框為 14 個，依序且預設全勾', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/角色/)).toBeInTheDocument())

    await user.selectOptions(screen.getByLabelText(/角色/), '2')

    await waitFor(() => expect(document.querySelectorAll('.channel-checkboxes input[type=checkbox]')).toHaveLength(14))
    const boxes = [...document.querySelectorAll('.channel-checkboxes label')]
    expect(boxes.map((l) => l.textContent.trim())).toEqual(
      ['經銷', '康達盛通', '愛買', '楓康', '美廉社', '康是美', '全聯',
        '大全聯', '電商', '7-11', '全家', '萊爾富', 'OK便利', '好市多'])
    await waitFor(() => {
      expect([...document.querySelectorAll('.channel-checkboxes input')].every((c) => c.checked)).toBe(true)
    })
  })

  it('hides channels for non-sales role', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/角色/)).toBeInTheDocument())

    await user.selectOptions(screen.getByLabelText(/角色/), '2')
    expect(screen.getByText('全聯')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText(/角色/), '1')
    expect(screen.queryByText('全聯')).not.toBeInTheDocument()
  })

  it('validates channels required for sales role', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/角色/)).toBeInTheDocument())

    await user.type(screen.getByLabelText(/帳號/), 'salesuser')
    await user.type(screen.getByLabelText(/Email/), 's@test.com')
    await user.type(screen.getByLabelText(/密碼/), 'password123')
    await user.type(screen.getByLabelText(/姓名/), 'Sales')
    await user.selectOptions(screen.getByLabelText(/角色/), '2')
    await user.click(screen.getByRole('button', { name: '全不選' }))

    await user.click(screen.getByText('建立'))

    await waitFor(() => {
      expect(screen.getByText('業務角色需選擇至少一個通路')).toBeInTheDocument()
    })
  })

  it('validates username length 3-50 and alphanumeric+underscore only', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/帳號/)).toBeInTheDocument())

    await user.type(screen.getByLabelText(/帳號/), 'ab')
    await user.type(screen.getByLabelText(/Email/), 'a@t.com')
    await user.type(screen.getByLabelText(/密碼/), 'password123')
    await user.type(screen.getByLabelText(/姓名/), 'Test')
    await user.selectOptions(screen.getByLabelText(/角色/), '1')
    await user.click(screen.getByText('建立'))

    expect(screen.getByText(/帳號長度為 3-50 個字元/)).toBeInTheDocument()
  })

  it('validates password at least 8 chars and must contain letter and digit', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/帳號/)).toBeInTheDocument())

    await user.type(screen.getByLabelText(/帳號/), 'newuser')
    await user.type(screen.getByLabelText(/Email/), 'a@t.com')
    await user.type(screen.getByLabelText(/密碼/), '12345678')
    await user.type(screen.getByLabelText(/姓名/), 'Test')
    await user.selectOptions(screen.getByLabelText(/角色/), '1')
    await user.click(screen.getByText('建立'))

    expect(screen.getByText('密碼須包含英文字母')).toBeInTheDocument()
  })

  it('shows API error on failure', async () => {
    createUser.mockRejectedValue({ response: { data: { message: 'Username already exists' } } })
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(screen.getByLabelText(/帳號/)).toBeInTheDocument())

    await user.type(screen.getByLabelText(/帳號/), 'admin')
    await user.type(screen.getByLabelText(/Email/), 'a@t.com')
    await user.type(screen.getByLabelText(/密碼/), 'password123')
    await user.type(screen.getByLabelText(/姓名/), 'Test')
    await user.selectOptions(screen.getByLabelText(/角色/), '1')

    await user.click(screen.getByText('建立'))

    await waitFor(() => {
      expect(screen.getByText('Username already exists')).toBeInTheDocument()
    })
  })

  it('cancel navigates back', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByText('取消'))
    expect(mockNavigate).toHaveBeenCalledWith('/users')
  })
})
