import { remarkLabel, remarkMeta } from './remarkUtils'
import './Remark.css'

/** 備註彈窗（唯讀）：逐行列出 [通路/M月] 內容 與 填寫人、日期 */
export default function RemarkListModal({ title, remarks, onClose }) {
  return (
    <div className="forecast-remark-modal-overlay" onClick={onClose} role="presentation">
      <div className="forecast-remark-modal" role="dialog" aria-label="備註" onClick={(e) => e.stopPropagation()}>
        <div className="forecast-remark-modal-header">
          <h3>{title}</h3>
          <button type="button" className="forecast-remark-modal-close" onClick={onClose} aria-label="關閉">×</button>
        </div>
        <ul className="forecast-remark-modal-list">
          {remarks.map((r, i) => (
            <li key={`${r.month}-${r.channel}-${i}`} className="forecast-remark-line">
              <span className="forecast-remark-label">{remarkLabel(r)}</span>
              <span>{r.text}</span>
              {remarkMeta(r) && <span className="forecast-remark-meta">{remarkMeta(r)}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
