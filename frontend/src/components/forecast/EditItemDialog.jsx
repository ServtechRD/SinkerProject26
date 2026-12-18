import { useState } from 'react'
import './AddItemDialog.css'

/**
 * 上傳結果單筆編輯視窗：品號、品名唯讀，可改箱數小計與備註（200 字內）。
 * onSave(quantity, remark) 失敗時丟錯，錯誤訊息留在視窗內顯示。
 * 關閉時整個卸載，state 於下次開啟自然重置。
 */
export default function EditItemDialog({ item, ...props }) {
  return item ? <DialogBody item={item} {...props} /> : null
}

function DialogBody({ item, onClose, onSave }) {
  const [quantity, setQuantity] = useState(String(item.quantity ?? 0))
  const [remark, setRemark] = useState(item.remark ?? '')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    const qty = Number(quantity)
    if (quantity === '' || isNaN(qty) || qty < 0) return setError('箱數小計不可為負數')
    setError('')
    setSubmitting(true)
    try {
      await onSave(qty, remark)
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || '儲存失敗，請重試')
      setSubmitting(false)
    }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog dialog--add-item" role="dialog" aria-modal="true" aria-labelledby="edit-item-title">
        <div className="dialog-title-row">
          <h3 id="edit-item-title" className="dialog-title">編輯項目</h3>
          <button type="button" className="dialog-close-btn" onClick={onClose} disabled={submitting} aria-label="關閉">
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit} className="add-item-form" noValidate>
          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="form-field">
            <label htmlFor="edit-item-code">品號</label>
            <input
              id="edit-item-code"
              type="text"
              className="form-input form-input--readonly"
              value={(item.product_code ?? item.productCode) || ''}
              readOnly
              tabIndex={-1}
            />
          </div>
          <div className="form-field">
            <label htmlFor="edit-item-name">品名</label>
            <input
              id="edit-item-name"
              type="text"
              className="form-input form-input--readonly"
              value={(item.product_name ?? item.productName) || ''}
              readOnly
              tabIndex={-1}
            />
          </div>
          <div className="form-field">
            <label htmlFor="edit-item-quantity">
              箱數小計 <span className="required">*</span>
            </label>
            <input
              id="edit-item-quantity"
              type="number"
              min="0"
              className="form-input"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              disabled={submitting}
              autoFocus
            />
          </div>
          <div className="form-field">
            <label htmlFor="edit-item-remark">備註（選填，200 字內）</label>
            <textarea
              id="edit-item-remark"
              className="form-input"
              rows={2}
              maxLength={200}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              disabled={submitting}
            />
            <div className="form-hint">{remark.length} / 200</div>
          </div>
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
