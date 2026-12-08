import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AuthContext from '../../../contexts/AuthContext'
import { ToastProvider } from '../../../components/Toast'
import ForecastUploadPage from '../ForecastUploadPage'

vi.mock('../../../api/channels', () => ({
  getChannels: vi.fn().mockResolvedValue(['經銷', '康達盛通', '愛買', '楓康', '美廉社', '康是美', '全聯',
    '大全聯', '電商', '7-11', '全家', '萊爾富', 'OK便利', '好市多']),
}))

vi.mock('../../../api/forecastConfig', () => ({
  listConfigs: vi.fn(),
  getEditStatus: vi.fn(),
}))

vi.mock('../../../api/forecast', () => ({
  uploadForecast: vi.fn(),
  downloadTemplate: vi.fn(),
  getForecastVersions: vi.fn(),
  getForecastList: vi.fn(),
  updateForecastItem: vi.fn(),
  createForecastItem: vi.fn(),
  copyVersion: vi.fn(),
  saveVersionReason: vi.fn(),
  deleteVersion: vi.fn(),
  getVersionDiff: vi.fn(),
  getPeriodGrid: vi.fn(),
}))

vi.mock('../../../api/reference', () => ({
  getProducts: vi.fn().mockResolvedValue([]),
  getProductByCode: vi.fn(),
}))

vi.mock('../../../api/forecastPeriod', () => ({
  listPeriodOptions: vi.fn(),
}))

import { listConfigs, getEditStatus } from '../../../api/forecastConfig'
import { listPeriodOptions } from '../../../api/forecastPeriod'
import {
  uploadForecast,
  downloadTemplate,
  getForecastVersions,
  getForecastList,
  updateForecastItem,
  createForecastItem,
  getPeriodGrid,
} from '../../../api/forecast'
import { getProductByCode } from '../../../api/reference'

const mockConfigs = [
  {
    id: 1,
    month: '202601',
    autoCloseAt: '2026-01-10T00:00:00',
    isClosed: false,
    closedAt: null,
  },
  {
    id: 2,
    month: '202602',
    autoCloseAt: '2026-01-10T00:00:00',
    isClosed: false,
    closedAt: null,
  },
  {
    id: 3,
    month: '202512',
    autoCloseAt: '2026-01-10T00:00:00',
    isClosed: true,
    closedAt: '2025-12-20T10:00:00',
  },
]

// 預估期間選單的單月 / 檔期選項（label 格式與後端一致）
const monthOption = (m) => ({
  ref: `M:${m}`,
  label: `${m.slice(0, 4)}-${m.slice(4)}（單月）`,
  kind: 'MONTH',
  months: [m],
})
const periodOption = {
  ref: 'P:5',
  label: '[檔期] 2027 CNY（2026/11–2027/02）',
  kind: 'PERIOD',
  months: ['202611', '202612', '202701', '202702'],
}
const mockPeriodOptions = [monthOption('202602'), monthOption('202601'), monthOption('202512'), periodOption]

// 在預估期間下拉選擇單月（YYYYMM 轉成 ref）
function pickPeriod(month) {
  fireEvent.change(screen.getByLabelText('預估期間', { exact: false }), {
    target: { value: monthOption(month).ref },
  })
}

async function selectMonthChannelAndQuery(user, { month = '202601', channel = '康達盛通' } = {}) {
  await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
  await pickPeriod(month)
  await user.selectOptions(screen.getByLabelText('通路', { exact: false }), channel)
  await user.click(screen.getByRole('button', { name: '查詢' }))
}

function renderPage({ permissions = [], roleCode = 'sales', channels = [] } = {}) {
  const authValue = {
    token: 'test-token',
    user: { username: 'sales', fullName: 'Sales', roleCode, permissions, channels },
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
  }
  return render(
    <MemoryRouter initialEntries={['/sales-forecast/upload']}>
      <AuthContext.Provider value={authValue}>
        <ToastProvider>
          <ForecastUploadPage />
        </ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

describe('ForecastUploadPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listPeriodOptions.mockResolvedValue(mockPeriodOptions)
    getEditStatus.mockResolvedValue({ status: 'OPEN' })
    getForecastVersions.mockResolvedValue([])
    getForecastList.mockResolvedValue([])
    updateForecastItem.mockResolvedValue({})
    downloadTemplate.mockResolvedValue()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders loading state during fetch', () => {
    listConfigs.mockImplementation(() => new Promise(() => {}))
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    expect(screen.getByText('載入中...')).toBeInTheDocument()
  })

  it('shows access denied without permission', async () => {
    listConfigs.mockResolvedValue([])
    renderPage({ permissions: [], roleCode: 'viewer' })

    await waitFor(() => {
      expect(screen.getByText('您沒有權限檢視此頁面')).toBeInTheDocument()
    })
  })

  it('allows access with only update_after_closed permission', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.update_after_closed'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '銷售預估量表單上傳' })).toBeInTheDocument()
    })
    expect(screen.queryByText('您沒有權限檢視此頁面')).not.toBeInTheDocument()
  })

  it('shows access denied when listConfigs returns 403', async () => {
    listConfigs.mockRejectedValue({ response: { status: 403 } })
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByText('您沒有權限檢視此頁面')).toBeInTheDocument()
    })
  })

  it('toasts when listConfigs fails without 403', async () => {
    listConfigs.mockRejectedValue(new Error('network'))
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByText('無法載入月份設定')).toBeInTheDocument()
    })
  })

  it('runs query and loads versions and list', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1', 'v0'])
    getForecastList.mockResolvedValue([
      {
        id: 1,
        category: 'c',
        spec: 's',
        productCode: 'P1',
        productName: 'N1',
        warehouseLocation: 'W',
        quantity: 5,
      },
    ])
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument()
    })
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
    await user.click(screen.getByRole('button', { name: '查詢' }))

    await waitFor(() => {
      expect(getForecastVersions).toHaveBeenCalledWith('202601', '康達盛通')
      expect(getForecastList).toHaveBeenCalled()
      expect(screen.getByText('N1')).toBeInTheDocument()
    })
  })

  it('toasts query failure when getForecastVersions rejects', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockRejectedValue(new Error('fail'))
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
    await user.click(screen.getByRole('button', { name: '查詢' }))

    await waitFor(() => {
      expect(screen.getByText('查詢失敗')).toBeInTheDocument()
    })
  })

  it('no longer shows the front-end CSV template button', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })
    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')

    expect(screen.queryByRole('button', { name: '下載 CSV 範本' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '下載 Excel 範本' })).toBeInTheDocument()
  })

  it('selecting a period hides the single-month result block and passes P: ref to template/upload', async () => {
    const user = userEvent.setup()
    uploadForecast.mockResolvedValue({ rows_processed: 8 })
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })
    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('預估期間', { exact: false }), { target: { value: periodOption.ref } })
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')

    expect(screen.queryByRole('heading', { name: '上傳結果' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '下載 Excel 範本' }))
    expect(downloadTemplate).toHaveBeenCalledWith('康達盛通', 'P:5')

    const validFile = new File(['test'], 'test.xlsx')
    await user.upload(document.querySelector('input[type="file"]'), validFile)
    await user.click(screen.getByText('上傳'))
    await waitFor(() => expect(uploadForecast).toHaveBeenCalledWith(validFile, 'P:5', '康達盛通'))
    expect(getForecastVersions).not.toHaveBeenCalled()
  })

  it('選回預設選項不清通路；同一 ref 重選保留，選另一期間才清空', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })
    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    const periodSelect = screen.getByLabelText('預估期間', { exact: false })
    pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')

    // 選回「請選擇預估期間」：已選通路保留
    fireEvent.change(periodSelect, { target: { value: '' } })
    expect(screen.getByLabelText('通路', { exact: false })).toHaveValue('康達盛通')

    // 選回同一個期間：通路仍保留
    pickPeriod('202601')
    expect(screen.getByLabelText('通路', { exact: false })).toHaveValue('康達盛通')

    // 選另一個期間：通路清空
    pickPeriod('202602')
    expect(screen.getByLabelText('通路', { exact: false })).toHaveValue('')
  })

  it('shows upload closed hint for closed month', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202512')

    await waitFor(() => {
      expect(screen.getByText(/該月份已結束新增設定，無法上傳/)).toBeInTheDocument()
    })
  })

  it('channel dropdown shows only user channels without sales_forecast.view', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['7-11'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202601')

    expect(screen.getByRole('option', { name: '7-11' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: '康達盛通' })).not.toBeInTheDocument()
  })

  it('預估期間下拉列出全部單月與檔期選項', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument()
    })

    const select = screen.getByLabelText('預估期間', { exact: false })
    await waitFor(() => expect(select.querySelectorAll('option').length).toBe(mockPeriodOptions.length + 1))
    const labels = [...select.querySelectorAll('option')].slice(1).map((o) => o.textContent)
    expect(labels).toEqual(mockPeriodOptions.map((o) => o.label))
  })

  it('shows user authorized channels only', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通', '7-11'] })

    await waitFor(() => {
      expect(screen.getByLabelText('通路', { exact: false })).toBeInTheDocument()
    })

    const channelSelect = screen.getByLabelText('通路', { exact: false })
    expect(channelSelect).toBeInTheDocument()
    expect(screen.getByText('康達盛通')).toBeInTheDocument()
    expect(screen.getByText('7-11')).toBeInTheDocument()
  })

  it('shows all channels for admin', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload', 'sales_forecast.view'], roleCode: 'admin', channels: [] })

    await waitFor(() => {
      expect(screen.getByLabelText('通路', { exact: false })).toBeInTheDocument()
    })

    const channelSelect = screen.getByLabelText('通路', { exact: false })
    await waitFor(() => {
      expect(channelSelect.querySelectorAll('option').length).toBeGreaterThanOrEqual(14)
    })
    const names = [...channelSelect.querySelectorAll('option')].map((o) => o.textContent).filter((t) => t && !t.startsWith('請'))
    expect(names).toHaveLength(14)
    expect(names[0]).toBe('經銷')
  })

  it('disables upload button until all fields filled', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByText('上傳')).toBeInTheDocument()
    })

    const uploadBtn = screen.getByText('上傳')
    expect(uploadBtn).toBeDisabled()
  })

  it('enables download template button when channel selected', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('通路', { exact: false })).toBeInTheDocument()
    })

    const downloadBtn = screen.getByText('下載 Excel 範本')
    expect(downloadBtn).toBeDisabled()

    await pickPeriod('202601')

    const channelSelect = screen.getByLabelText('通路', { exact: false })
    await user.selectOptions(channelSelect, '康達盛通')

    expect(downloadBtn).not.toBeDisabled()
  })

  it('calls downloadTemplate on button click', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('通路', { exact: false })).toBeInTheDocument()
    })

    await pickPeriod('202601')

    const channelSelect = screen.getByLabelText('通路', { exact: false })
    await user.selectOptions(channelSelect, '康達盛通')

    const downloadBtn = screen.getByText('下載 Excel 範本')
    await user.click(downloadBtn)

    expect(downloadTemplate).toHaveBeenCalledWith('康達盛通', 'M:202601')
  })

  it('validates file type', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('上傳檔案區域')).toBeInTheDocument()
    })

    const invalidFile = new File(['test'], 'test.pdf', { type: 'application/pdf' })
    const fileInput = document.querySelector('input[type="file"]')

    Object.defineProperty(fileInput, 'files', {
      value: [invalidFile],
      writable: false,
    })
    fileInput.dispatchEvent(new Event('change', { bubbles: true }))

    await waitFor(() => {
      expect(screen.getByText(/請上傳 Excel \(\.xlsx\) 或 CSV 檔案/)).toBeInTheDocument()
    })
  })

  it('validates file size', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('上傳檔案區域')).toBeInTheDocument()
    })

    const largeFile = new File([new ArrayBuffer(11 * 1024 * 1024)], 'large.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const fileInput = document.querySelector('input[type="file"]')

    Object.defineProperty(fileInput, 'files', {
      value: [largeFile],
      writable: false,
    })
    fileInput.dispatchEvent(new Event('change', { bubbles: true }))

    await waitFor(() => {
      expect(screen.getByText('檔案大小超過 10MB 上限')).toBeInTheDocument()
    })
  })

  it('accepts valid file', async () => {
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('上傳檔案區域')).toBeInTheDocument()
    })

    const validFile = new File(['test'], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const fileInput = document.querySelector('input[type="file"]')

    Object.defineProperty(fileInput, 'files', {
      value: [validFile],
      writable: false,
    })
    fileInput.dispatchEvent(new Event('change', { bubbles: true }))

    await waitFor(() => {
      expect(screen.getByText('test.xlsx')).toBeInTheDocument()
    })
  })

  it('calls uploadForecast with correct parameters', async () => {
    const user = userEvent.setup()
    uploadForecast.mockResolvedValue({ rows_processed: 100 })
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument()
    })

    const channelSelect = screen.getByLabelText('通路', { exact: false })
    const fileInput = document.querySelector('input[type="file"]')
    const validFile = new File(['test'], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    await pickPeriod('202601')
    await user.selectOptions(channelSelect, '康達盛通')
    await user.upload(fileInput, validFile)

    await waitFor(() => {
      expect(screen.getByText('上傳')).not.toBeDisabled()
    })

    const uploadBtn = screen.getByText('上傳')
    await user.click(uploadBtn)

    await waitFor(() => {
      expect(uploadForecast).toHaveBeenCalledWith(validFile, 'M:202601', '康達盛通')
    })
  })

  it('shows success message and clears form after upload', async () => {
    const user = userEvent.setup()
    uploadForecast.mockResolvedValue({ rows_processed: 100 })
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument()
    })

    const monthSelect = screen.getByLabelText('預估期間', { exact: false })
    const channelSelect = screen.getByLabelText('通路', { exact: false })
    const fileInput = document.querySelector('input[type="file"]')
    const validFile = new File(['test'], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    await pickPeriod('202601')
    await user.selectOptions(channelSelect, '康達盛通')
    await user.upload(fileInput, validFile)

    const uploadBtn = screen.getByText('上傳')
    await user.click(uploadBtn)

    await waitFor(() => {
      expect(screen.getByText('成功上傳 100 筆資料')).toBeInTheDocument()
    })

    expect(monthSelect.value).toBe('M:202601')
    expect(channelSelect.value).toBe('康達盛通')
  })

  it('shows error message on upload failure', async () => {
    const user = userEvent.setup()
    uploadForecast.mockRejectedValue({
      response: { data: { details: ['錯誤訊息'] } },
    })
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => {
      expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument()
    })

    const channelSelect = screen.getByLabelText('通路', { exact: false })
    const fileInput = document.querySelector('input[type="file"]')
    const validFile = new File(['test'], 'test.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    await pickPeriod('202601')
    await user.selectOptions(channelSelect, '康達盛通')
    await user.upload(fileInput, validFile)

    const uploadBtn = screen.getByText('上傳')
    await user.click(uploadBtn)

    await waitFor(() => {
      expect(screen.getByText('錯誤訊息')).toBeInTheDocument()
    })
  })

  it('maps object-shaped versions from getForecastVersions', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue([{ version: 'rv1' }, { version: 'rv0' }])
    getForecastList.mockResolvedValue([{ id: 1, productCode: 'X', quantity: 1 }])
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => {
      expect(getForecastList).toHaveBeenCalledWith('202601', '康達盛通', 'rv1')
    })
  })

  it('calls getForecastList without version when no versions exist', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue([])
    getForecastList.mockResolvedValue([])
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => {
      expect(getForecastList).toHaveBeenCalledWith('202601', '康達盛通', undefined)
    })
  })

  it('toasts when getForecastList fails during query', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockRejectedValue(new Error('list down'))
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => {
      const toasts = screen.getAllByText('無法載入上傳結果')
      expect(toasts.length).toBeGreaterThanOrEqual(1)
    })
  })

  it('toasts when refetch after version select fails', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    let n = 0
    getForecastList.mockImplementation(() => {
      n += 1
      if (n === 1) {
        return Promise.resolve([
          {
            id: 9,
            category: 'c',
            spec: 's',
            productCode: 'KEEP',
            productName: 'N',
            warehouseLocation: 'W',
            quantity: 2,
          },
        ])
      }
      return Promise.reject(new Error('refetch'))
    })
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => {
      expect(screen.getByText('無法載入上傳結果')).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByText('尚無上傳資料')).toBeInTheDocument()
    })
  })

  it('toasts downloadTemplate error with Blob details', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    const body = JSON.stringify({ details: ['原因一', '原因二'] })
    const blob = new Blob([body], { type: 'application/json' })
    downloadTemplate.mockRejectedValue({ message: 'bad', response: { data: blob } })
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
    await user.click(screen.getByRole('button', { name: '下載 Excel 範本' }))

    await waitFor(() => {
      expect(screen.getByText('原因一; 原因二')).toBeInTheDocument()
    })
  })

  it('toasts downloadTemplate error with Blob message field', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    const body = JSON.stringify({ message: '範本維護中' })
    const blob = new Blob([body], { type: 'application/json' })
    downloadTemplate.mockRejectedValue({ message: 'x', response: { data: blob } })
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
    await user.click(screen.getByRole('button', { name: '下載 Excel 範本' }))

    await waitFor(() => {
      expect(screen.getByText('範本維護中')).toBeInTheDocument()
    })
  })

  it('toasts generic message when upload returns error field', async () => {
    const user = userEvent.setup()
    uploadForecast.mockRejectedValue({
      response: { data: { error: '伺服器拒絕' } },
    })
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
    const fileInput = document.querySelector('input[type="file"]')
    const validFile = new File(['x'], 'f.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    await user.upload(fileInput, validFile)
    await user.click(screen.getByRole('button', { name: '上傳' }))

    await waitFor(() => {
      expect(screen.getByText('伺服器拒絕')).toBeInTheDocument()
    })
  })

  it('toasts generic upload failure when response has no details', async () => {
    const user = userEvent.setup()
    uploadForecast.mockRejectedValue(new Error('timeout'))
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
    const fileInput = document.querySelector('input[type="file"]')
    const validFile = new File(['x'], 'f.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    await user.upload(fileInput, validFile)
    await user.click(screen.getByRole('button', { name: '上傳' }))

    await waitFor(() => {
      expect(screen.getByText('上傳失敗，請重試')).toBeInTheDocument()
    })
  })

  it('shows readonly banner for closed month after query', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([])
    getEditStatus.mockResolvedValue({ status: 'CLOSED', autoCloseAt: '2025-12-10T00:00:00' })
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user, { month: '202512', channel: '康達盛通' })

    await waitFor(() => {
      expect(
        screen.getByText('該月份已結束新增設定，僅可檢視不可編輯與新增。')
      ).toBeInTheDocument()
    })
  })

  it('切換通路後忽略上一次查詢晚到的編輯狀態', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    let resolveStatus
    getEditStatus.mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve }))
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通', '7-11'] })

    await selectMonthChannelAndQuery(user)
    await waitFor(() => expect(getEditStatus).toHaveBeenCalledTimes(1))
    // 查詢未回來就切換通路
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '7-11')
    resolveStatus({ status: 'CLOSED', autoCloseAt: '2025-12-10T00:00:00' })
    await new Promise((r) => setTimeout(r, 20))

    expect(screen.queryByText('已結束新增')).not.toBeInTheDocument()
  })

  it('paginates result table', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      category: '',
      spec: '',
      productCode: `P${i + 1}`,
      productName: '',
      warehouseLocation: '',
      quantity: 1,
    }))
    getForecastList.mockResolvedValue(rows)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('P1')).toBeInTheDocument())
    expect(screen.queryByText('P11')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '下一頁' }))

    await waitFor(() => {
      expect(screen.getByText('P11')).toBeInTheDocument()
      expect(screen.getByText('P12')).toBeInTheDocument()
    })
  })

  it('changes page size from pagination control', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      productCode: `PX${i + 1}`,
      quantity: 1,
    }))
    getForecastList.mockResolvedValue(rows)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('PX1')).toBeInTheDocument())
    await user.selectOptions(screen.getByLabelText('每頁筆數'), '20')

    await waitFor(() => {
      expect(screen.getByText(/第 1–12 筆，共 12 筆/)).toBeInTheDocument()
    })
  })

  it('exports CSV and revokes object URL', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      {
        id: 1,
        category: 'C',
        spec: 'S',
        productCode: 'PC1',
        productName: 'Name,WithComma',
        warehouseLocation: 'W',
        quantity: 3,
      },
    ])
    const createObjectURL = vi.fn().mockReturnValue('blob:export')
    const revokeObjectURL = vi.fn()
    const origCreate = global.URL.createObjectURL
    const origRevoke = global.URL.revokeObjectURL
    global.URL.createObjectURL = createObjectURL
    global.URL.revokeObjectURL = revokeObjectURL

    try {
      renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })
      await selectMonthChannelAndQuery(user)

      await waitFor(() => expect(screen.getByText('PC1')).toBeInTheDocument())
      await user.click(screen.getByRole('button', { name: '匯出 Excel (CSV)' }))

      await waitFor(() => {
        expect(createObjectURL).toHaveBeenCalled()
        expect(revokeObjectURL).toHaveBeenCalled()
        expect(screen.getByText('已匯出 CSV')).toBeInTheDocument()
      })
    } finally {
      global.URL.createObjectURL = origCreate
      global.URL.revokeObjectURL = origRevoke
    }
  })

  it('clears selected file with remove button', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await waitFor(() => expect(screen.getByLabelText('上傳檔案區域')).toBeInTheDocument())
    await pickPeriod('202601')
    await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')

    const fileInput = document.querySelector('input[type="file"]')
    const validFile = new File(['x'], 'keep.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    await user.upload(fileInput, validFile)

    await waitFor(() => expect(screen.getByText('keep.xlsx')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '移除檔案' }))

    await waitFor(() => {
      expect(screen.queryByText('keep.xlsx')).not.toBeInTheDocument()
    })
  })

  it('saves inline edit when user has edit permission', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      {
        id: 44,
        category: 'c',
        spec: 's',
        productCode: 'ED1',
        productName: 'n',
        warehouseLocation: 'w',
        quantity: 5,
      },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('ED1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))

    const input = screen.getByRole('spinbutton')
    await user.clear(input)
    await user.type(input, '88')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => {
      expect(updateForecastItem).toHaveBeenCalledWith(44, { quantity: 88, remark: '' })
      expect(screen.getByText('已儲存')).toBeInTheDocument()
    })
  })

  it('編輯列的備註格為輸入框並帶入原備註，儲存時一併送出', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 66, productCode: 'R1', quantity: 3, remark: '舊備註', category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('R1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))

    const remarkInput = screen.getByRole('textbox', { name: '備註' })
    expect(remarkInput).toHaveValue('舊備註')
    await user.clear(remarkInput)
    await user.type(remarkInput, '新備註')
    const qty = screen.getByRole('spinbutton')
    await user.clear(qty)
    await user.type(qty, '9')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => {
      expect(updateForecastItem).toHaveBeenCalledWith(66, { quantity: 9, remark: '新備註' })
    })
  })

  it('toasts when quantity is invalid on save', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 55, productCode: 'E2', quantity: 1, category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('E2')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))
    const input = screen.getByRole('spinbutton')
    await user.clear(input)
    await user.type(input, '-3')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => {
      expect(screen.getByText('箱數小計不可為負數')).toBeInTheDocument()
    })
    expect(updateForecastItem).not.toHaveBeenCalled()
  })

  it('toasts when updateForecastItem fails', async () => {
    const user = userEvent.setup()
    updateForecastItem.mockRejectedValue({
      response: { data: { error: '版本鎖定' } },
    })
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 66, productCode: 'E3', quantity: 1, category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('E3')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => {
      expect(screen.getByText('版本鎖定')).toBeInTheDocument()
    })
  })

  it('cancels inline edit', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 77, productCode: 'E4', quantity: 9, category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('E4')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))
    await user.click(screen.getByRole('button', { name: '取消' }))

    await waitFor(() => {
      expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '編輯' })).toBeInTheDocument()
    })
  })

  it('saves inline edit on Enter key', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 88, productCode: 'E5', quantity: 2, category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('E5')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))
    const input = await screen.findByRole('spinbutton')
    await user.click(input)
    await user.clear(input)
    await user.type(input, '11')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(updateForecastItem).toHaveBeenCalledWith(88, { quantity: 11, remark: '' })
    })
  })

  it('cancels inline edit on Escape', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 99, productCode: 'E6', quantity: 2, category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({
      permissions: ['sales_forecast.upload', 'sales_forecast.edit'],
      channels: ['康達盛通'],
    })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(screen.getByText('E6')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '編輯' }))
    const input = await screen.findByRole('spinbutton')
    await user.click(input)
    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    })
  })

  it('marks zero quantity cell styling class', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 100, productCode: 'Z0', quantity: 0, category: '', spec: '', productName: '', warehouseLocation: '' },
    ])
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => {
      const row = screen.getByText('Z0').closest('tr')
      const qtyCell = within(row).getByText('0').closest('td')
      expect(qtyCell?.className).toMatch(/quantity-cell--zero/)
    })
  })

  it('補登截止後顯示紅色提示與生管最新版數量', async () => {
    const user = userEvent.setup()
    listConfigs.mockResolvedValue(mockConfigs)
    getEditStatus.mockResolvedValue({
      status: 'CLOSED',
      autoCloseAt: '2026-01-10T00:00:00',
      plannerQuantities: { P1: 150 },
    })
    getForecastVersions.mockResolvedValue(['v1'])
    getForecastList.mockResolvedValue([
      { id: 1, category: 'c', spec: 's', productCode: 'P1', productName: 'N1', warehouseLocation: 'W', quantity: 120 },
    ])
    renderPage({ permissions: ['sales_forecast.upload'], channels: ['康達盛通'] })

    await selectMonthChannelAndQuery(user)

    await waitFor(() => expect(getEditStatus).toHaveBeenCalledWith('202601', '康達盛通'))
    expect(await screen.findByText('生管最新版數量')).toBeInTheDocument()
    expect(screen.getByText('150')).toHaveClass('planner-qty--changed')
    expect(screen.getByText(/上傳與編輯已關閉/)).toBeInTheDocument()
  })

  describe('檔期表格', () => {
    const periodGrid = {
      label: periodOption.label,
      months: ['202611', '202612'],
      rows: [
        {
          product_code: 'P1',
          product_name: '品一',
          cells: [
            { month: '202611', id: 1, quantity: 10, remark: '甲' },
            { month: '202612', id: null, quantity: null, remark: null },
          ],
          total: 10,
        },
      ],
    }
    const perms = ['sales_forecast.upload', 'sales_forecast.edit', 'sales_forecast.create']

    async function openPeriodGrid(user) {
      await waitFor(() => expect(screen.getByLabelText('預估期間', { exact: false })).toBeInTheDocument())
      fireEvent.change(screen.getByLabelText('預估期間', { exact: false }), { target: { value: periodOption.ref } })
      await user.selectOptions(screen.getByLabelText('通路', { exact: false }), '康達盛通')
      await user.click(screen.getByRole('button', { name: '查詢' }))
    }

    beforeEach(() => {
      listConfigs.mockResolvedValue(mockConfigs)
      getPeriodGrid.mockResolvedValue(periodGrid)
      createForecastItem.mockResolvedValue({})
      getProductByCode.mockResolvedValue({ name: '品一', categoryName: '類', spec: 'S', warehouseLocation: 'W' })
    })

    it('選檔期查詢 → 呼叫 getPeriodGrid 並顯示表格，edit-status 以第一個月查詢', async () => {
      const user = userEvent.setup()
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)

      await waitFor(() => expect(getPeriodGrid).toHaveBeenCalledWith('P:5', '康達盛通'))
      expect(await screen.findByText('品一')).toBeInTheDocument()
      expect(getEditStatus).toHaveBeenCalledWith('202611', '康達盛通')
      expect(getForecastVersions).not.toHaveBeenCalled()
    })

    it('編輯一列：一月有 id 走更新、十二月無 id 走新增', async () => {
      const user = userEvent.setup()
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)
      await user.click(await screen.findByRole('button', { name: '編輯' }))

      const q1 = screen.getByLabelText('2026/11 箱數')
      await user.clear(q1)
      await user.type(q1, '12')
      await user.type(screen.getByLabelText('2026/12 箱數'), '4')
      await user.click(screen.getByRole('button', { name: '儲存' }))

      await waitFor(() => expect(createForecastItem).toHaveBeenCalledTimes(1))
      expect(updateForecastItem).toHaveBeenCalledTimes(1)
      expect(updateForecastItem).toHaveBeenCalledWith(1, { quantity: 12, remark: '甲' })
      expect(createForecastItem).toHaveBeenCalledWith(
        expect.objectContaining({ month: '202612', channel: '康達盛通', productCode: 'P1', quantity: 4, remark: '' })
      )
      await waitFor(() => expect(getPeriodGrid).toHaveBeenCalledTimes(2))
    })

    it('編輯一列只改第 2 個月：只送該月，未變的第 1 個月不送', async () => {
      const user = userEvent.setup()
      getPeriodGrid.mockResolvedValue({
        ...periodGrid,
        rows: [{ ...periodGrid.rows[0], cells: [
          { month: '202611', id: 1, quantity: 10, remark: null },
          { month: '202612', id: 2, quantity: 5, remark: '乙' },
        ] }],
      })
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)
      await user.click(await screen.findByRole('button', { name: '編輯' }))
      const q2 = screen.getByLabelText('2026/12 箱數')
      await user.clear(q2)
      await user.type(q2, '6')
      await user.click(screen.getByRole('button', { name: '儲存' }))

      await waitFor(() => expect(updateForecastItem).toHaveBeenCalledTimes(1))
      expect(updateForecastItem).toHaveBeenCalledWith(2, { quantity: 6, remark: '乙' })
      expect(createForecastItem).not.toHaveBeenCalled()
    })

    it('完全未改就儲存：不呼叫 API，顯示「沒有變更」', async () => {
      const user = userEvent.setup()
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)
      await user.click(await screen.findByRole('button', { name: '編輯' }))
      await user.click(screen.getByRole('button', { name: '儲存' }))

      expect(await screen.findByText('沒有變更')).toBeInTheDocument()
      expect(updateForecastItem).not.toHaveBeenCalled()
      expect(createForecastItem).not.toHaveBeenCalled()
      expect(screen.queryByText('已儲存')).not.toBeInTheDocument()
    })

    it('新增項目查無品號：不送出，對話框顯示「查無此品號」', async () => {
      const user = userEvent.setup()
      getProductByCode.mockResolvedValue(null)
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)
      await user.click(await screen.findByRole('button', { name: '新增項目' }))
      await user.type(screen.getByLabelText('品號', { exact: false }), 'XX')
      await user.type(screen.getByLabelText('2026/11 箱數'), '3')
      await user.click(screen.getByRole('button', { name: '儲存' }))

      expect(await screen.findByText('查無此品號')).toBeInTheDocument()
      expect(createForecastItem).not.toHaveBeenCalled()
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('部分月份失敗：顯示後端訊息、其餘月份照常儲存並重新載入', async () => {
      const user = userEvent.setup()
      updateForecastItem.mockRejectedValue({ response: { data: { message: '後端拒絕' } } })
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)
      await user.click(await screen.findByRole('button', { name: '編輯' }))
      await user.type(screen.getByLabelText('2026/11 箱數'), '1')
      await user.type(screen.getByLabelText('2026/12 箱數'), '4')
      await user.click(screen.getByRole('button', { name: '儲存' }))

      expect(await screen.findByText(/2026\/11.*後端拒絕/)).toBeInTheDocument()
      expect(createForecastItem).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(getPeriodGrid).toHaveBeenCalledTimes(2))
    })

    it('新增項目：品號必填，各月送出 createForecastItem', async () => {
      const user = userEvent.setup()
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)
      await user.click(await screen.findByRole('button', { name: '新增項目' }))
      await user.type(screen.getByLabelText('品號', { exact: false }), 'P9')
      await user.type(screen.getByLabelText('2026/11 箱數'), '3')
      await user.click(screen.getByRole('button', { name: '儲存' }))

      await waitFor(() => expect(createForecastItem).toHaveBeenCalledTimes(1))
      expect(createForecastItem).toHaveBeenCalledWith(
        expect.objectContaining({ month: '202611', productCode: 'P9', quantity: 3, productName: '品一' })
      )
    })

    it('已截止：上傳、新增、編輯皆 disabled 且顯示截止提示', async () => {
      const user = userEvent.setup()
      getEditStatus.mockResolvedValue({ status: 'CLOSED', autoCloseAt: '2026-11-10T00:00:00' })
      renderPage({ permissions: perms, channels: ['康達盛通'] })
      await openPeriodGrid(user)

      expect(await screen.findByText(/上傳與編輯已關閉/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '新增項目' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '編輯' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '上傳' })).toBeDisabled()
    })
  })
})
