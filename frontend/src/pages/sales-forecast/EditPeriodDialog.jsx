import { useState, useEffect } from 'react'
import { updatePeriod } from '../../api/forecastPeriod'
import { useToast } from '../../components/Toast'
import ConfirmDialog from '../../components/ConfirmDialog'
import { toDateTimeLocalValue } from '../../utils/dateTime'
import './ForecastConfig.css'

/** YYYYMM → 顯示用 YYYY/MM */
function fmt(m) {
  const s = String(m ?? '')
  return /^\d{6}$/.test(s) ? `${s.slice(0, 4)}/${s.slice(4, 6)}` : s
}

export default function EditPeriodDialog({ open, period, onClose, onSuccess }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [autoCloseAt, setAutoCloseAt] = useState('')
  const [isClosed, setIsClosed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)

  useEffect(() => {
    if (period) {
      setName(period.name ?? '')
      setAutoCloseAt(toDateTimeLocalValue(period.autoCloseAt))
      setIsClosed(!!period.isClosed)
      setError('')
      setCloseConfirmOpen(false)
    }
  }, [period])

  if (!open || !period) return null

  const hasChanges =
    name.trim() !== period.name ||
    autoCloseAt !== toDateTimeLocalValue(period.autoCloseAt) ||
    isClosed !== !!period.isClosed
  const canSubmit = !loading && name.trim() !== '' && autoCloseAt !== '' && hasChanges

  async function handleSubmit(e) {
    e.preventDefault()
    if (!canSubmit) return
    setLoading(true)
    setError('')
    try {
      await updatePeriod(period.id, { name: name.trim(), autoCloseAt, isClosed })
      toast.success('檔期已更新')
      onSuccess()
    } catch (err) {
      const message = err.response?.data?.message
      setError(message || '更新失敗')
      toast.error(message || '更新失敗')
    } finally {
      setLoading(false)
    }
  }

  function handleClose() {
    setError('')
    setCloseConfirmOpen(false)
    onClose()
  }

  // 結束新增只能開不能關
  function handleIsClosedChange(wantClosed) {
    if (period.isClosed) return
    if (wantClosed) setCloseConfirmOpen(true)
    else setIsClosed(false)
  }

  return (
    <>
      <div
        className="dialog-overlay"
        onClick={() => {
          if (!closeConfirmOpen) handleClose()
        }}
      >
        <div
          className="dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-period-dialog-title"
          onClick={(e) => e.stopPropagation()}
          style={{ maxWidth: '480px' }}
        >
          <h3 id="edit-period-dialog-title" className="dialog-title">編輯檔期</h3>
          {error && <div className="fc-dialog-api-error" role="alert">{error}</div>}
          <form onSubmit={handleSubmit}>
            <div className="fc-dialog-field">
              <label htmlFor="editPeriodName">檔期名稱</label>
              <input
                id="editPeriodName"
                className="form-input"
                type="text"
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
              />
            </div>
            <div className="fc-dialog-field">
              <label htmlFor="editPeriodMonths">涵蓋月份</label>
              <input
                id="editPeriodMonths"
                className="form-input"
                type="text"
                value={`${fmt(period.startMonth)} – ${fmt(period.endMonth)}`}
                disabled
                readOnly
              />
            </div>
            <div className="fc-dialog-field">
              <label htmlFor="editPeriodAutoCloseAt">自動結束新增設定時間</label>
              <input
                id="editPeriodAutoCloseAt"
                className="form-input"
                type="datetime-local"
                value={autoCloseAt}
                onChange={(e) => setAutoCloseAt(e.target.value)}
                disabled={loading}
              />
            </div>
            <div className="fc-switch-row">
              <label htmlFor="editPeriodIsClosed">結束新增設定</label>
              <label className="fc-switch">
                <input
                  id="editPeriodIsClosed"
                  type="checkbox"
                  checked={isClosed}
                  onChange={(e) => handleIsClosedChange(e.target.checked)}
                  disabled={loading || !!period.isClosed}
                />
                <span className="fc-switch-slider" />
              </label>
            </div>
            {period.isClosed && (
              <div className="form-hint">已結束新增設定，無法再開放；需要業務再填請到明細頁「開放補登」。</div>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn btn--secondary" onClick={handleClose} disabled={loading}>
                取消
              </button>
              <button type="submit" className="btn btn--primary" disabled={!canSubmit}>
                {loading ? '儲存中...' : '儲存'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={closeConfirmOpen}
        title="確認結束新增設定"
        message={`確定要結束新增設定檔期「${period.name}」嗎？關閉表單後業務同仁就無法再編輯。`}
        onConfirm={() => {
          setIsClosed(true)
          setCloseConfirmOpen(false)
        }}
        onCancel={() => setCloseConfirmOpen(false)}
        confirmText="確定"
        confirmButtonClass="btn--primary"
      />
    </>
  )
}
