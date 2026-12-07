import { useState } from 'react'
import RemarkListModal from './RemarkListModal'
import { remarkLabel } from './remarkUtils'
import './Remark.css'

const VISIBLE = 2

/** 業務備註儲存格：最多直接顯示 2 則，其餘收合為「＋N 則」，點開看全部（含填寫人與日期） */
export default function RemarkCell({ remarks, title }) {
  const [open, setOpen] = useState(false)
  const list = remarks ?? []
  if (list.length === 0) return <span>-</span>
  const hidden = list.length - VISIBLE
  return (
    <div className="remark-cell">
      {list.slice(0, VISIBLE).map((r, i) => (
        <div key={`${r.month}-${r.channel}-${i}`} className="remark-cell-line">
          <span className="forecast-remark-label">{remarkLabel(r)}</span> {r.text}
        </div>
      ))}
      {hidden > 0 && (
        <button type="button" className="btn btn--small btn--outline" onClick={() => setOpen(true)}>
          {`＋${hidden} 則`}
        </button>
      )}
      {open && <RemarkListModal title={title} remarks={list} onClose={() => setOpen(false)} />}
    </div>
  )
}
