import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '../../../components/Toast'
import CreatePeriodDialog from '../CreatePeriodDialog'

vi.mock('../../../api/forecastPeriod', () => ({
  createPeriod: vi.fn(),
}))

import { createPeriod } from '../../../api/forecastPeriod'

function renderDialog(props = {}) {
  const onSuccess = vi.fn()
  const onClose = vi.fn()
  render(
    <ToastProvider>
      <CreatePeriodDialog open onClose={onClose} onSuccess={onSuccess} {...props} />
    </ToastProvider>
  )
  return { onSuccess, onClose }
}

function setMonths(start, end) {
  fireEvent.change(screen.getByLabelText(/起始月份/), { target: { value: start } })
  fireEvent.change(screen.getByLabelText(/結束月份/), { target: { value: end } })
}

describe('CreatePeriodDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('起迄 4 個月內顯示涵蓋提示', () => {
    renderDialog()
    setMonths('2026-11', '2027-02')
    expect(
      screen.getByText('涵蓋 4 個月（上限 4 個月）：2026/11、2026/12、2027/01、2027/02')
    ).toBeInTheDocument()
  })

  it('超過 4 個月顯示錯誤並停用建立', () => {
    renderDialog()
    fireEvent.change(screen.getByLabelText(/檔期名稱/), { target: { value: 'X' } })
    fireEvent.change(screen.getByLabelText(/自動結束新增設定時間/), { target: { value: '2099-10-31T00:00' } })
    setMonths('2026-11', '2027-03')
    expect(screen.getByText('最多 4 個月')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '建立' })).toBeDisabled()
  })

  it('起始晚於結束顯示錯誤並停用建立', () => {
    renderDialog()
    fireEvent.change(screen.getByLabelText(/檔期名稱/), { target: { value: 'X' } })
    fireEvent.change(screen.getByLabelText(/自動結束新增設定時間/), { target: { value: '2099-10-31T00:00' } })
    setMonths('2027-02', '2026-11')
    expect(screen.getByText('起始月份不可晚於結束月份')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '建立' })).toBeDisabled()
  })

  it('適用表單兩個勾選框皆勾選且停用', () => {
    renderDialog()
    for (const name of ['銷售預估量', '禮品銷售預估量']) {
      const cb = screen.getByRole('checkbox', { name })
      expect(cb).toBeChecked()
      expect(cb).toBeDisabled()
    }
  })

  it('填齊後建立會送出 YYYYMM 與 autoCloseAt', async () => {
    createPeriod.mockResolvedValue({})
    const { onSuccess } = renderDialog()
    fireEvent.change(screen.getByLabelText(/檔期名稱/), { target: { value: '2027 CNY' } })
    setMonths('2026-11', '2027-02')
    fireEvent.change(screen.getByLabelText(/自動結束新增設定時間/), { target: { value: '2099-10-31T00:00' } })
    await userEvent.click(screen.getByRole('button', { name: '建立' }))
    await waitFor(() => {
      expect(createPeriod).toHaveBeenCalledWith({
        name: '2027 CNY',
        startMonth: '202611',
        endMonth: '202702',
        autoCloseAt: '2099-10-31T00:00',
      })
    })
    expect(onSuccess).toHaveBeenCalled()
  })

  it('建立失敗時 Toast 顯示後端訊息', async () => {
    createPeriod.mockRejectedValue({
      response: { status: 400, data: { message: '2026/12 已存在表單，無法建立檔期' } },
    })
    renderDialog()
    fireEvent.change(screen.getByLabelText(/檔期名稱/), { target: { value: '2027 CNY' } })
    setMonths('2026-11', '2027-02')
    fireEvent.change(screen.getByLabelText(/自動結束新增設定時間/), { target: { value: '2099-10-31T00:00' } })
    await userEvent.click(screen.getByRole('button', { name: '建立' }))
    expect(await screen.findByText('2026/12 已存在表單，無法建立檔期')).toBeInTheDocument()
  })
})
