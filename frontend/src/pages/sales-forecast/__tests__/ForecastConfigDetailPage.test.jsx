import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import AuthContext from '../../../contexts/AuthContext'
import { ToastProvider } from '../../../components/Toast'
import ForecastConfigDetailPage from '../ForecastConfigDetailPage'

vi.mock('../../../api/forecastPeriod', () => ({
  getPeriodDetail: vi.fn(),
  getPeriodLogs: vi.fn(),
  endPeriodReopen: vi.fn(),
  reopenPeriod: vi.fn(),
}))

vi.mock('../../../api/forecastConfig', () => ({
  getFormDetail: vi.fn(),
  getFormLogs: vi.fn(),
  endReopen: vi.fn(),
  reopenChannels: vi.fn(),
}))

import { getFormDetail, getFormLogs, endReopen } from '../../../api/forecastConfig'
import { getPeriodDetail, getPeriodLogs, endPeriodReopen, reopenPeriod } from '../../../api/forecastPeriod'

const detail = {
  config: { id: 7, month: '202612', autoCloseAt: '2026-12-10T00:00:00', isClosed: true, closedAt: '2026-12-09T16:00:00' },
  closeType: 'AUTO',
  channels: [
    { channel: '康達盛通', salesLastUploadAt: '2026-12-08T09:40:00', giftLastUploadAt: null,
      activeWindow: { id: 3, expiresAt: '2026-12-12T18:00:00', reason: '新品追加' }, correctionCount: 2 },
    { channel: '7-11', salesLastUploadAt: null, giftLastUploadAt: null, activeWindow: null, correctionCount: 0 },
  ],
}

const logs = [
  { id: 2, createdAt: '2026-12-11T09:15:00', operatorName: '陳美玲', action: 'REOPEN', channel: '康達盛通', detail: '期限 2026/12/12 18:00；原因：新品追加' },
  { id: 1, createdAt: '2026-12-10T00:00:00', operatorName: '系統', action: 'AUTO_CLOSE', channel: null, detail: '到達截止時間 2026/12/10 00:00' },
]

function renderPage(permissions = ['sales_forecast_config.view', 'sales_forecast_config.reopen'], kind = 'month') {
  const authValue = {
    token: 't',
    user: { username: 'pm', fullName: '陳美玲', roleCode: 'production_planner', permissions },
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
  }
  return render(
    <MemoryRouter initialEntries={[kind === 'period' ? '/sales-forecast/period/5' : '/sales-forecast/config/7']}>
      <AuthContext.Provider value={authValue}>
        <ToastProvider>
          <Routes>
            <Route path="/sales-forecast/config/:id" element={<ForecastConfigDetailPage />} />
            <Route path="/sales-forecast/period/:id" element={<ForecastConfigDetailPage kind="period" />} />
          </Routes>
        </ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

describe('ForecastConfigDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getFormDetail.mockResolvedValue(detail)
    getFormLogs.mockResolvedValue(logs)
  })

  it('顯示狀態、各通路上傳與補登、異動紀錄', async () => {
    renderPage()
    expect(await screen.findByText(/> 202612/)).toBeInTheDocument()
    expect(getFormDetail).toHaveBeenCalledWith('7')
    expect(screen.getByText('已結束新增設定')).toBeInTheDocument()
    expect(screen.getByText(/系統自動截止/)).toBeInTheDocument()
    expect(screen.getByText('2026/12/08 17:40:00')).toBeInTheDocument()
    expect(screen.getAllByText('未上傳')).toHaveLength(3)
    expect(screen.getByText(/補登中，至 2026\/12\/12 18:00/)).toBeInTheDocument()
    expect(screen.getByText('2 筆')).toBeInTheDocument()
    const logTable = screen.getByRole('table', { name: '異動紀錄' })
    expect(within(logTable).getByText('開放補登')).toBeInTheDocument()
    expect(within(logTable).getByText('自動截止')).toBeInTheDocument()
    expect(within(logTable).getByText('全部')).toBeInTheDocument()
  })

  it('有權限 35 才顯示開放補登與提前結束', async () => {
    renderPage(['sales_forecast_config.view'])
    await screen.findByText(/> 202612/)
    expect(screen.queryByRole('button', { name: '開放補登' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '提前結束' })).not.toBeInTheDocument()
  })

  it('開放補登按鈕開啟視窗', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: '開放補登' }))
    expect(screen.getByRole('dialog', { name: '開放補登 – 202612' })).toBeInTheDocument()
  })

  it('提前結束確認後才呼叫並重新載入', async () => {
    endReopen.mockResolvedValue()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: '提前結束' }))
    expect(screen.getByText('確定要提前結束『康達盛通』的補登嗎？')).toBeInTheDocument()
    expect(endReopen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '確定結束' }))
    await waitFor(() => expect(endReopen).toHaveBeenCalledWith('7', 3))
    await waitFor(() => expect(getFormDetail).toHaveBeenCalledTimes(2))
  })

  it('提前結束確認視窗按取消不呼叫 endReopen', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: '提前結束' }))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByText('確定要提前結束『康達盛通』的補登嗎？')).not.toBeInTheDocument()
    expect(endReopen).not.toHaveBeenCalled()
  })

  it('403 顯示無權限', async () => {
    getFormDetail.mockRejectedValue({ response: { status: 403 } })
    renderPage()
    expect(await screen.findByText('您沒有權限檢視此頁面')).toBeInTheDocument()
  })
})

describe('ForecastConfigDetailPage 檔期', () => {
  const periodDetail = {
    config: { id: 7, month: '202612', autoCloseAt: '2026-12-10T00:00:00', isClosed: true, closedAt: '2026-12-09T16:00:00' },
    closeType: 'AUTO',
    channels: [
      { channel: '全聯', salesLastUploadAt: null, giftLastUploadAt: null,
        activeWindow: { id: 3, expiresAt: '2026-12-12T18:00:00', reason: 'x' }, correctionCount: 0 },
      { channel: '7-11', salesLastUploadAt: null, giftLastUploadAt: null, activeWindow: null, correctionCount: 0 },
    ],
    period: { id: 5, name: '2027 CNY', startMonth: '202612', endMonth: '202701', months: ['202612', '202701'],
      autoCloseAt: '2026-12-10T00:00:00', isClosed: true, closedAt: '2026-12-09T16:00:00' },
  }
  const periodLogs = [
    { id: 1, month: '202612', createdAt: '2026-12-10T00:00:00', operatorName: '系統', action: 'AUTO_CLOSE', channel: null, detail: 'd' },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    getFormDetail.mockResolvedValue(detail)
    getFormLogs.mockResolvedValue(logs)
    getPeriodDetail.mockResolvedValue(periodDetail)
    getPeriodLogs.mockResolvedValue(periodLogs)
  })

  it('標題顯示檔期名稱與涵蓋月份', async () => {
    renderPage(undefined, 'period')
    expect(await screen.findByText(/2027 CNY/)).toBeInTheDocument()
    expect(screen.getByText('2026/12 – 2027/01', { exact: false })).toBeInTheDocument()
    expect(getPeriodDetail).toHaveBeenCalledWith('5')
    expect(getFormDetail).not.toHaveBeenCalled()
  })

  it('檔期結束時間以台灣時間原樣顯示，不再 +8 小時', async () => {
    renderPage(undefined, 'period')
    expect(await screen.findByText(/結束於 2026\/12\/09 16:00/)).toBeInTheDocument()
  })

  it('異動紀錄多一欄月份', async () => {
    renderPage(undefined, 'period')
    const logTable = await screen.findByRole('table', { name: '異動紀錄' })
    expect(within(logTable).getByText('月份')).toBeInTheDocument()
    expect(within(logTable).getByText('2026/12')).toBeInTheDocument()
  })

  it('單月不顯示月份欄', async () => {
    renderPage()
    const logTable = await screen.findByRole('table', { name: '異動紀錄' })
    expect(within(logTable).queryByText('月份')).not.toBeInTheDocument()
  })

  it('提前結束呼叫 endPeriodReopen(id, 通路)', async () => {
    endPeriodReopen.mockResolvedValue()
    renderPage(undefined, 'period')
    fireEvent.click(await screen.findByRole('button', { name: '提前結束' }))
    fireEvent.click(screen.getByRole('button', { name: '確定結束' }))
    await waitFor(() => expect(endPeriodReopen).toHaveBeenCalledWith('5', '全聯'))
  })

  it('開放補登送出呼叫 reopenPeriod', async () => {
    reopenPeriod.mockResolvedValue()
    renderPage(undefined, 'period')
    fireEvent.click(await screen.findByRole('button', { name: '開放補登' }))
    fireEvent.click(screen.getByLabelText('7-11'))
    fireEvent.change(screen.getByLabelText('補登截止時間'), { target: { value: '2026-12-12T18:00' } })
    fireEvent.change(screen.getByLabelText('開放原因'), { target: { value: '新品' } })
    fireEvent.click(screen.getByRole('button', { name: '確認開放' }))
    await waitFor(() => expect(reopenPeriod).toHaveBeenCalledWith('5', {
      channels: ['7-11'], expiresAt: '2026-12-12T18:00', reason: '新品',
    }))
  })
})
