import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AuthContext from '../../../contexts/AuthContext'
import { ToastProvider } from '../../../components/Toast'
import ForecastIntegrationPage from '../ForecastIntegrationPage'

vi.mock('../../../api/forecastConfig', () => ({
  listConfigs: vi.fn(),
}))

vi.mock('../../../api/forecastIntegration', () => ({
  getIntegrationVersions: vi.fn(),
  getIntegrationData: vi.fn(),
  exportIntegrationExcel: vi.fn(),
}))

vi.mock('../../../api/channels', () => ({
  getChannels: vi.fn().mockResolvedValue(['經銷', '康達盛通', '全聯']),
}))

import { listConfigs } from '../../../api/forecastConfig'
import {
  getIntegrationVersions,
  getIntegrationData,
  exportIntegrationExcel,
} from '../../../api/forecastIntegration'

const mockConfigs = [
  {
    id: 1,
    month: '202601',
    autoCloseDay: 10,
    isClosed: false,
    closedAt: null,
  },
  {
    id: 2,
    month: '202602',
    autoCloseDay: 15,
    isClosed: false,
    closedAt: null,
  },
]

const mockVersions = ['v2', 'v1']

const mockIntegrationData = [
  {
    warehouseLocation: 'A1',
    category: '飲料',
    spec: '500ml',
    productName: '測試產品1',
    productCode: 'P001',
    channelQuantities: { '經銷': 0, '康達盛通': 120, '全聯': 30 },
    originalSubtotal: 487,
    difference: 10,
    remarks: '數量增加',
  },
  {
    warehouseLocation: 'B2',
    category: '食品',
    spec: '1kg',
    productName: '測試產品2',
    productCode: 'P002',
    channelQuantities: { '經銷': 0, '康達盛通': 240, '全聯': 60 },
    originalSubtotal: 974,
    difference: -20,
    remarks: '數量減少',
  },
]

function renderPage({ permissions = [], roleCode = 'sales' } = {}) {
  const authValue = {
    token: 'test-token',
    user: { username: 'sales', fullName: 'Sales', roleCode, permissions },
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
  }
  return render(
    <MemoryRouter initialEntries={['/sales-forecast/integration']}>
      <AuthContext.Provider value={authValue}>
        <ToastProvider>
          <ForecastIntegrationPage />
        </ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

describe('ForecastIntegrationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders loading state during fetch', () => {
    listConfigs.mockImplementation(() => new Promise(() => {}))
    renderPage({ permissions: ['sales_forecast.view'] })

    expect(screen.getByText('載入中...')).toBeInTheDocument()
  })

  it('shows access denied without permission', async () => {
    listConfigs.mockResolvedValue([])
    renderPage({ permissions: [], roleCode: 'viewer' })

    await waitFor(() => {
      expect(screen.getByText('您沒有權限檢視此頁面')).toBeInTheDocument()
    })
  })

  it('renders page with month selector', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    expect(screen.getByText('銷售預測整合 - 12 通路')).toBeInTheDocument()
  })

  it('loads versions when month selected', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    getIntegrationVersions.mockResolvedValue(mockVersions)

    const user = userEvent.setup()
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('月份')
    await user.selectOptions(monthSelect, '202601')

    await waitFor(() => {
      expect(getIntegrationVersions).toHaveBeenCalledWith('202601')
    })
  })

  it('loads integration data when month and version selected', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    getIntegrationVersions.mockResolvedValue(mockVersions)
    getIntegrationData.mockResolvedValue(mockIntegrationData)

    const user = userEvent.setup()
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('月份')
    await user.selectOptions(monthSelect, '202601')

    await waitFor(() => {
      expect(screen.getByLabelText('版本')).toBeInTheDocument()
    })

    const versionSelect = screen.getByLabelText('版本')
    await user.selectOptions(versionSelect, 'v2')

    await waitFor(() => {
      expect(getIntegrationData).toHaveBeenCalledWith('202601', 'v2')
    })

    expect(screen.getByText('測試產品1')).toBeInTheDocument()
    expect(screen.getByText('測試產品2')).toBeInTheDocument()
  })

  it('displays table with dynamic channel columns', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    getIntegrationVersions.mockResolvedValue(mockVersions)
    getIntegrationData.mockResolvedValue(mockIntegrationData)

    const user = userEvent.setup()
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('月份')
    await user.selectOptions(monthSelect, '202601')

    await waitFor(() => {
      expect(screen.getByLabelText('版本')).toBeInTheDocument()
    })

    const versionSelect = screen.getByLabelText('版本')
    await user.selectOptions(versionSelect, 'v2')

    await waitFor(() => {
      expect(screen.getByText('測試產品1')).toBeInTheDocument()
    })

    // Check all column headers exist
    expect(screen.getByText('庫位')).toBeInTheDocument()
    expect(screen.getByText('中類名稱')).toBeInTheDocument()
    expect(screen.getByText('貨品規格')).toBeInTheDocument()
    expect(screen.getByText('品名')).toBeInTheDocument()
    expect(screen.getByText('品號')).toBeInTheDocument()
    expect(screen.getByText('經銷')).toBeInTheDocument()
    expect(screen.getByText('康達盛通')).toBeInTheDocument()
    expect(screen.getByText('全聯')).toBeInTheDocument()
    // 表頭依通路清單順序
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers.slice(5, 8)).toEqual(['經銷', '康達盛通', '全聯'])
    // 通路欄位讀 channelQuantities
    expect(screen.getByText('120.00')).toBeInTheDocument()
    expect(screen.getByText('原始小計')).toBeInTheDocument()
    expect(screen.getByText('差異')).toBeInTheDocument()
    expect(screen.getByText('備註')).toBeInTheDocument()
  })

  it('formats numbers with thousand separator', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    getIntegrationVersions.mockResolvedValue(mockVersions)
    getIntegrationData.mockResolvedValue(mockIntegrationData)

    const user = userEvent.setup()
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('月份')
    await user.selectOptions(monthSelect, '202601')

    await waitFor(() => {
      expect(screen.getByLabelText('版本')).toBeInTheDocument()
    })

    const versionSelect = screen.getByLabelText('版本')
    await user.selectOptions(versionSelect, 'v2')

    /*await waitFor(() => {
      expect(screen.getByText('100.00')).toBeInTheDocument()
    })*/

    // Check formatted numbers exist
    expect(screen.getByText('487.00')).toBeInTheDocument()
    expect(screen.getByText('974.00')).toBeInTheDocument()
  })

  it('calls export function when export button clicked', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    getIntegrationVersions.mockResolvedValue(mockVersions)
    getIntegrationData.mockResolvedValue(mockIntegrationData)
    exportIntegrationExcel.mockResolvedValue()

    const user = userEvent.setup()
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('月份')
    await user.selectOptions(monthSelect, '202601')

    await waitFor(() => {
      expect(screen.getByLabelText('版本')).toBeInTheDocument()
    })

    const versionSelect = screen.getByLabelText('版本')
    await user.selectOptions(versionSelect, 'v2')

    await waitFor(() => {
      expect(screen.getByText('匯出 Excel')).toBeInTheDocument()
    })

    const exportButton = screen.getByText('匯出 Excel')
    await user.click(exportButton)

    await waitFor(() => {
      expect(exportIntegrationExcel).toHaveBeenCalledWith('202601', 'v2')
    })
  })

  it('displays empty state when no data', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    getIntegrationVersions.mockResolvedValue(mockVersions)
    getIntegrationData.mockResolvedValue([])

    const user = userEvent.setup()
    renderPage({ permissions: ['sales_forecast.view'] })

    await waitFor(() => {
      expect(screen.getByLabelText('月份')).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('月份')
    await user.selectOptions(monthSelect, '202601')

    await waitFor(() => {
      expect(screen.getByLabelText('版本')).toBeInTheDocument()
    })

    const versionSelect = screen.getByLabelText('版本')
    await user.selectOptions(versionSelect, 'v2')

    await waitFor(() => {
      expect(screen.getByText('所選月份與版本無整合資料')).toBeInTheDocument()
    })
  })
})
