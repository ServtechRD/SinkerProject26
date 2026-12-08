import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PeriodSelect from '../PeriodSelect'

const options = [
  { ref: 'M:202703', label: '2027-03（單月）', kind: 'MONTH', months: ['202703'] },
  { ref: 'P:5', label: '[檔期] 2027 CNY（2026/11–2027/02）', kind: 'PERIOD', months: ['202611', '202612', '202701', '202702'] },
]

describe('PeriodSelect', () => {
  it('datalist 列出全部 label', () => {
    render(<PeriodSelect options={options} value={null} onChange={vi.fn()} />)
    const labels = [...document.querySelectorAll('datalist option')].map((o) => o.value)
    expect(labels).toEqual(options.map((o) => o.label))
    expect(screen.getByLabelText('*預估期間（輸入關鍵字查詢）')).toBeInTheDocument()
  })

  it('輸入完整 label 時回傳該 option', () => {
    const onChange = vi.fn()
    render(<PeriodSelect options={options} value={null} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('*預估期間（輸入關鍵字查詢）'), { target: { value: '2027-03（單月）' } })
    expect(onChange).toHaveBeenLastCalledWith(options[0])
  })

  it('輸入不屬於任何 label 的文字時回傳 null', () => {
    const onChange = vi.fn()
    render(<PeriodSelect options={options} value={null} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('*預估期間（輸入關鍵字查詢）'), { target: { value: '不存在' } })
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})
