import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PeriodForecastGrid from '../PeriodForecastGrid'

const grid = {
  label: '[檔期] 2027 CNY（2026/11–2026/12）',
  months: ['202611', '202612'],
  rows: [
    {
      product_code: 'P1',
      product_name: '品一',
      cells: [
        { month: '202611', id: 1, quantity: 10, remark: '甲' },
        { month: '202612', id: 2, quantity: 20, remark: null },
      ],
      total: 30,
    },
    {
      product_code: 'P2',
      product_name: '品二',
      cells: [
        { month: '202611', id: null, quantity: null, remark: null },
        { month: '202612', id: 3, quantity: 5, remark: '乙' },
      ],
      total: 5,
    },
  ],
}

describe('PeriodForecastGrid', () => {
  it('渲染表頭、兩品項、合計，無 id 的格顯示空白', () => {
    render(<PeriodForecastGrid grid={grid} canEdit onEdit={vi.fn()} />)

    ;['品號', '品名', '2026/11 箱數', '2026/11 備註', '2026/12 箱數', '2026/12 備註', '檔期合計', '編輯'].forEach((t) =>
      expect(screen.getByRole('columnheader', { name: t })).toBeInTheDocument()
    )
    const rows = screen.getAllByRole('row')
    const r1 = within(rows[1]).getAllByRole('cell').map((c) => c.textContent)
    expect(r1.slice(0, 7)).toEqual(['P1', '品一', '10', '甲', '20', '', '30'])
    const r2 = within(rows[2]).getAllByRole('cell').map((c) => c.textContent)
    expect(r2.slice(0, 7)).toEqual(['P2', '品二', '', '', '5', '乙', '5'])
  })

  it('按編輯呼叫 onEdit(row)', async () => {
    const onEdit = vi.fn()
    render(<PeriodForecastGrid grid={grid} canEdit onEdit={onEdit} />)
    await userEvent.click(screen.getAllByRole('button', { name: '編輯' })[1])
    expect(onEdit).toHaveBeenCalledWith(grid.rows[1])
  })

  it('canEdit=false 時編輯鈕 disabled', () => {
    render(<PeriodForecastGrid grid={grid} canEdit={false} onEdit={vi.fn()} />)
    screen.getAllByRole('button', { name: '編輯' }).forEach((b) => expect(b).toBeDisabled())
  })

  it('空資料顯示尚無資料', () => {
    render(<PeriodForecastGrid grid={{ ...grid, rows: [] }} canEdit onEdit={vi.fn()} />)
    expect(screen.getByText('尚無資料')).toBeInTheDocument()
  })
})
