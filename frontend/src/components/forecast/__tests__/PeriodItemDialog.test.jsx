import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PeriodItemDialog from '../PeriodItemDialog'

vi.mock('../../../api/reference', () => ({
  getProducts: vi.fn().mockResolvedValue([
    { code: 'ABC001', name: '甲品', categoryName: 'c', spec: 's', warehouseLocation: 'w' },
    { code: 'XYZ002', name: '乙品' },
  ]),
}))

const months = ['202611', '202612']
const row = {
  product_code: 'P1',
  product_name: '品一',
  cells: [
    { month: '202611', id: 1, quantity: 10, remark: '甲' },
    { month: '202612', id: null, quantity: null, remark: null },
  ],
  total: 10,
}

function setup(props = {}) {
  const onSave = vi.fn().mockResolvedValue()
  const onClose = vi.fn()
  render(<PeriodItemDialog open months={months} row={row} onClose={onClose} onSave={onSave} {...props} />)
  return { onSave, onClose }
}

describe('PeriodItemDialog', () => {
  it('編輯模式帶入各月值', () => {
    setup()
    expect(screen.getByLabelText('2026/11 箱數')).toHaveValue(10)
    expect(screen.getByLabelText('2026/11 備註')).toHaveValue('甲')
    expect(screen.getByLabelText('2026/12 箱數')).toHaveValue(null)
    expect(screen.getByText(/P1/)).toBeInTheDocument()
  })

  it('修改第 2 個月數量與備註 → onSave 收到正確陣列', async () => {
    const user = userEvent.setup()
    const { onSave } = setup()
    await user.type(screen.getByLabelText('2026/12 箱數'), '7')
    await user.type(screen.getByLabelText('2026/12 備註'), '丙')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(onSave).toHaveBeenCalledWith(
      [
        { month: '202611', id: 1, quantity: 10, remark: '甲' },
        { month: '202612', id: null, quantity: 7, remark: '丙' },
      ],
      'P1'
    )
  })

  it('新增模式品號必填', async () => {
    const user = userEvent.setup()
    const { onSave } = setup({ row: null })
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(screen.getByText('請輸入品號')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText('品號', { exact: false }), ' P9 ')
    await user.type(screen.getByLabelText('2026/11 箱數'), '3')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(onSave).toHaveBeenCalledWith(
      [
        { month: '202611', id: null, quantity: 3, remark: '' },
        { month: '202612', id: null, quantity: 0, remark: '' },
      ],
      'P9'
    )
  })

  it('新增模式輸入關鍵字出現選單，點選後送出帶所選品號並顯示品名', async () => {
    const user = userEvent.setup()
    const { onSave } = setup({ row: null })
    await user.type(screen.getByLabelText('品號', { exact: false }), 'abc')
    await user.click(await screen.findByText('甲品'))
    expect(screen.getByDisplayValue('甲品')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(onSave).toHaveBeenCalledWith(expect.any(Array), 'ABC001')
  })

  it('負數擋下', async () => {
    const user = userEvent.setup()
    const { onSave } = setup()
    const input = screen.getByLabelText('2026/11 箱數')
    fireEvent.change(input, { target: { value: '-5' } })
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(screen.getByText('箱數小計不可為負數')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('取消呼叫 onClose', async () => {
    const { onClose } = setup()
    await userEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onClose).toHaveBeenCalled()
  })
})
