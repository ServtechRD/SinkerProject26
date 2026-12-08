import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ToastProvider } from '../../../components/Toast'
import ReopenDialog from '../ReopenDialog'

vi.mock('../../../api/forecastConfig', () => ({ reopenChannels: vi.fn() }))

import { reopenChannels } from '../../../api/forecastConfig'

const channels = [
  { channel: '康達盛通', activeWindow: null, correctionCount: 2 },
  { channel: '愛買', activeWindow: null, correctionCount: 0 },
  { channel: '7-11', activeWindow: { id: 9, expiresAt: '2026-12-11T18:00:00', reason: 'x' }, correctionCount: 0 },
]

function renderDialog() {
  const onSuccess = vi.fn()
  render(
    <ToastProvider>
      <ReopenDialog open configId="7" month="202612" channels={channels}
        onClose={vi.fn()} onSuccess={onSuccess} />
    </ToastProvider>
  )
  return { onSuccess }
}

describe('ReopenDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('補登中的通路不能選，期限不設上限並提示由生管決定', () => {
    renderDialog()
    expect(screen.getByLabelText('7-11（補登中）')).toBeDisabled()
    expect(screen.getByText('由生管自行決定期限')).toBeInTheDocument()
    expect(screen.getByLabelText('補登截止時間')).not.toHaveAttribute('max')
  })

  it('通路、期限、原因都填才能送出', () => {
    renderDialog()
    const submit = screen.getByRole('button', { name: '確認開放' })
    expect(submit).toBeDisabled()
    fireEvent.click(screen.getByLabelText('愛買'))
    fireEvent.change(screen.getByLabelText('補登截止時間'), { target: { value: '2026-12-12T18:00' } })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('開放原因'), { target: { value: '新品追加' } })
    expect(submit).toBeEnabled()
  })

  it('選到已有生管修正的通路時顯示覆蓋提醒', () => {
    renderDialog()
    expect(screen.queryByText(/將覆蓋此通路數量/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('康達盛通'))
    expect(screen.getByText(/康達盛通（2 筆）/)).toBeInTheDocument()
    expect(screen.getByText(/將覆蓋此通路數量/)).toBeInTheDocument()
  })

  it('送出可複選通路並呼叫 onSuccess', async () => {
    reopenChannels.mockResolvedValue()
    const { onSuccess } = renderDialog()
    fireEvent.click(screen.getByLabelText('康達盛通'))
    fireEvent.click(screen.getByLabelText('愛買'))
    fireEvent.change(screen.getByLabelText('補登截止時間'), { target: { value: '2026-12-12T18:00' } })
    fireEvent.change(screen.getByLabelText('開放原因'), { target: { value: ' 新品追加 ' } })
    fireEvent.click(screen.getByRole('button', { name: '確認開放' }))
    await waitFor(() => expect(reopenChannels).toHaveBeenCalledWith('7', {
      channels: ['康達盛通', '愛買'], expiresAt: '2026-12-12T18:00', reason: '新品追加',
    }))
    expect(onSuccess).toHaveBeenCalled()
  })

  it('後端拒絕時顯示訊息', async () => {
    reopenChannels.mockRejectedValue({ response: { status: 400, data: { message: '補登期限不可超過 2026/12/15 08:00' } } })
    renderDialog()
    fireEvent.click(screen.getByLabelText('愛買'))
    fireEvent.change(screen.getByLabelText('補登截止時間'), { target: { value: '2026-12-16T18:00' } })
    fireEvent.change(screen.getByLabelText('開放原因'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: '確認開放' }))
    expect(await screen.findByText('補登期限不可超過 2026/12/15 08:00')).toBeInTheDocument()
  })

  it('傳入 onSubmit 時改呼叫 onSubmit 而非 reopenChannels', async () => {
    const onSubmit = vi.fn().mockResolvedValue()
    const onSuccess = vi.fn()
    render(
      <ToastProvider>
        <ReopenDialog open configId="7" month="2027 CNY" channels={channels}
          onClose={vi.fn()} onSuccess={onSuccess} onSubmit={onSubmit} />
      </ToastProvider>
    )
    fireEvent.click(screen.getByLabelText('愛買'))
    fireEvent.change(screen.getByLabelText('補登截止時間'), { target: { value: '2026-12-12T18:00' } })
    fireEvent.change(screen.getByLabelText('開放原因'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: '確認開放' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ channels: ['愛買'], expiresAt: '2026-12-12T18:00', reason: 'x' }))
    expect(reopenChannels).not.toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalled()
  })
})
