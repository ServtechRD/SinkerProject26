import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RemarkCell from '../RemarkCell'

const r = (channel, text, author = '王小明', at = '2026-12-08T17:40:00') => ({ channel, month: '202612', text, author, at })

describe('RemarkCell', () => {
  it('無備註顯示 -', () => {
    render(<RemarkCell remarks={[]} title="品名" />)
    expect(screen.getByText('-')).toBeInTheDocument()
  })

  it('禮品上傳的備註標示後方加 /禮品', () => {
    render(<RemarkCell remarks={[{ ...r('經銷', 'X'), month: '202601', gift: true }]} title="品名" />)
    expect(screen.getByText('[經銷/2026年1月/禮品]')).toBeInTheDocument()
  })

  it('2 則直接顯示、不出現 ＋N 則', () => {
    render(<RemarkCell remarks={[r('全聯', '12月替換新品'), r('愛買', '門市改裝')]} title="品名" />)
    expect(screen.getByText('[全聯/2026年12月]')).toBeInTheDocument()
    expect(screen.getByText('[愛買/2026年12月]')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /則/ })).not.toBeInTheDocument()
  })

  it('3 則顯示前 2 則與 ＋1 則，點開列出全部含填寫人與日期', async () => {
    render(<RemarkCell remarks={[r('全聯', 'A'), r('愛買', 'B', '林志豪', '2026-12-09T10:00:00'), r('7-11', 'C', '張雅婷')]} title="蒟蒻椰果-荔枝" />)
    expect(screen.queryByText('[7-11/2026年12月]')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '＋1 則' }))
    const dialog = screen.getByRole('dialog', { name: '備註' })
    expect(dialog).toHaveTextContent('[7-11/2026年12月]')
    expect(dialog).toHaveTextContent('林志豪 12/09')
    expect(dialog).toHaveTextContent('張雅婷 12/08')
    expect(dialog).toHaveTextContent('蒟蒻椰果-荔枝')
  })
})
