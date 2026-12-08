import { useState } from 'react'
import { formatMonth } from '../../utils/dateTime'
import ProductPicker from './ProductPicker'
import './AddItemDialog.css'

/**
 * 檔期品項編輯／新增視窗：每月一組箱數與備註。
 * row 為 null = 新增（需輸入品號）。onSave(values, productCode)，values = [{ month, id, quantity, remark }]。
 * 關閉時整個卸載，state 於下次開啟自然重置。
 */
export default function PeriodItemDialog({ open, ...props }) {
  return open ? <DialogBody {...props} /> : null
}

function DialogBody({ months, row, onClose, onSave }) {
  const isNew = !row
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  // 輸入框一律用字串；無資料的月份為空字串
  const [cells, setCells] = useState(() =>
    months.map((m) => {
      const c = row?.cells?.find((x) => x.month === m)
      return { month: m, id: c?.id ?? null, quantity: c?.quantity == null ? '' : String(c.quantity), remark: c?.remark ?? '' }
    })
  )
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const setCell = (i, patch) => setCells((prev) => prev.map((c, idx) => (idx === i ? { ...c, ...patch } : c)))

  async function handleSubmit(e) {
    e.preventDefault()
    const productCode = isNew ? code.trim() : row.product_code
    if (!productCode) return setError('請輸入品號')
    const values = cells.map((c) => ({ ...c, quantity: c.quantity === '' ? 0 : Number(c.quantity) }))
    if (values.some((v) => isNaN(v.quantity) || v.quantity < 0)) return setError('箱數小計不可為負數')
    setError('')
    setSubmitting(true)
    try {
      await onSave(values, productCode)
    } catch (err) {
      // 頁面以丟錯回報驗證失敗（如查無品號），留在對話框顯示
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog dialog--add-item" role="dialog" aria-modal="true" aria-labelledby="period-item-title">
        <div className="dialog-title-row">
          <h3 id="period-item-title" className="dialog-title">{isNew ? '新增項目' : '編輯項目'}</h3>
          <button type="button" className="dialog-close-btn" onClick={onClose} disabled={submitting} aria-label="關閉">
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit} className="add-item-form" noValidate>
          {error && <div className="form-error" role="alert">{error}</div>}
          {isNew ? (
            <>
              <ProductPicker
                id="period-item-code"
                value={code}
                onChange={(p) => {
                  setCode(p.code)
                  setName(p.name)
                }}
                disabled={submitting}
              />
              <div className="form-field">
                <label htmlFor="period-item-name">品名</label>
                <input
                  id="period-item-name"
                  type="text"
                  className="form-input form-input--readonly"
                  value={name}
                  readOnly
                  tabIndex={-1}
                  placeholder="依品號選擇後自動帶出"
                />
              </div>
            </>
          ) : (
            <div className="form-field">
              <label>品號</label>
              <div>{row.product_code} {row.product_name}</div>
            </div>
          )}
          {cells.map((c, i) => (
            <div className="form-field" key={c.month}>
              <label htmlFor={`pq-${c.month}`}>{formatMonth(c.month)} 箱數</label>
              <input
                id={`pq-${c.month}`}
                type="number"
                min="0"
                className="form-input"
                value={c.quantity}
                onChange={(e) => setCell(i, { quantity: e.target.value })}
                disabled={submitting}
              />
              <label htmlFor={`pr-${c.month}`}>{formatMonth(c.month)} 備註</label>
              <input
                id={`pr-${c.month}`}
                type="text"
                maxLength={200}
                className="form-input"
                value={c.remark}
                onChange={(e) => setCell(i, { remark: e.target.value })}
                disabled={submitting}
              />
            </div>
          ))}
          <div className="dialog-actions">
            <button type="button" className="btn btn--secondary" onClick={onClose} disabled={submitting}>取消</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? '處理中...' : '儲存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
