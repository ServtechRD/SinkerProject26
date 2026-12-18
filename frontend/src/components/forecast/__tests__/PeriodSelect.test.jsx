import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PeriodSelect from '../PeriodSelect'

const options = [
  { ref: 'M:202703', label: '2027-03（單月）', kind: 'MONTH', months: ['202703'] },
  { ref: 'P:5', label: '[檔期] 2027 CNY（2026/11–2027/02）', kind: 'PERIOD', months: ['202611', '202612', '202701', '202702'] },
]

describe('PeriodSelect', () => {
  it('聚焦時不列出選單，輸入後才列出符合項目', () => {
    render(<PeriodSelect options={options} value={null} onChange={vi.fn()} />)
    const input = screen.getByLabelText('*預估期間')
    expect(input.tagName).toBe('INPUT')
    fireEvent.focus(input)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    fireEvent.change(input, { target: { value: '2027' } })
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(options.map((o) => o.label))
  })

  it('輸入關鍵字只列出符合項目，點選後回傳該 option 並收合', () => {
    const onChange = vi.fn()
    render(<PeriodSelect options={options} value={null} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('*預估期間'), { target: { value: 'cny' } })
    const items = screen.getAllByRole('option')
    expect(items.map((o) => o.textContent)).toEqual([options[1].label])
    fireEvent.click(items[0])
    expect(onChange).toHaveBeenLastCalledWith(options[1])
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('方向鍵加 Enter 可選取', () => {
    const onChange = vi.fn()
    render(<PeriodSelect options={options} value={null} onChange={onChange} />)
    const input = screen.getByLabelText('*預估期間')
    fireEvent.change(input, { target: { value: '2027' } })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(options[1])
  })

  it('輸入關鍵字時回傳 null 且保留輸入文字', () => {
    const onChange = vi.fn()
    render(<PeriodSelect options={options} value={null} onChange={onChange} />)
    const input = screen.getByLabelText('*預估期間')
    fireEvent.change(input, { target: { value: '2027' } })
    expect(onChange).toHaveBeenLastCalledWith(null)
    expect(input).toHaveValue('2027')
  })

  it('輸入完整 label（自清單選取）時回傳該 option', () => {
    const onChange = vi.fn()
    render(<PeriodSelect options={options} value={null} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('*預估期間'), { target: { value: options[1].label } })
    expect(onChange).toHaveBeenLastCalledWith(options[1])
  })

  it('外部 value 顯示為 label', () => {
    render(<PeriodSelect options={options} value={options[0]} onChange={vi.fn()} />)
    expect(screen.getByLabelText('*預估期間')).toHaveValue('2027-03（單月）')
  })
})
