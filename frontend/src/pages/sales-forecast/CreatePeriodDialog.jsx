import { useState } from 'react'
import { createPeriod } from '../../api/forecastPeriod'
import { useToast } from '../../components/Toast'
import { formatMonth } from '../../utils/dateTime'
import './ForecastConfig.css'

const MAX_MONTHS = 4

function getTodayString() {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/** 'YYYY-MM' 起迄 → 涵蓋月份清單（YYYY/MM）；起迄任一為空回傳 []，起 > 迄回傳 [] */
function listMonths(start, end) {
  if (!start || !end) return []
  const [sy, sm] = start.split('-').map(Number)
  const [ey, em] = end.split('-').map(Number)
  const result = []
  let idx = sy * 12 + (sm - 1)
  const endIdx = ey * 12 + (em - 1)
  // 最多多算一個月即可判斷是否超過上限，避免極端區間產生大量資料
  while (idx <= endIdx && result.length <= MAX_MONTHS) {
    result.push(formatMonth(`${Math.floor(idx / 12)}${String((idx % 12) + 1).padStart(2, '0')}`))
    idx += 1
  }
  return result
}

export default function CreatePeriodDialog({ open, onClose, onSuccess }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [startMonth, setStartMonth] = useState('')
  const [endMonth, setEndMonth] = useState('')
  const [autoCloseAt, setAutoCloseAt] = useState('')
  const [loading, setLoading] = useState(false)

  if (!open) return null

  const months = listMonths(startMonth, endMonth)
  let rangeError = ''
  if (startMonth && endMonth) {
    if (startMonth > endMonth) rangeError = '起始月份不可晚於結束月份'
    else if (months.length > MAX_MONTHS) rangeError = `最多 ${MAX_MONTHS} 個月`
  }
  const canSubmit =
    !loading && name.trim() !== '' && startMonth !== '' && endMonth !== '' && autoCloseAt !== '' && !rangeError

  function reset() {
    setName('')
    setStartMonth('')
    setEndMonth('')
    setAutoCloseAt('')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!canSubmit) return
    setLoading(true)
    try {
      // type="month" 回傳 YYYY-MM，後端要求 YYYYMM
      await createPeriod({
        name: name.trim(),
        startMonth: startMonth.replace('-', ''),
        endMonth: endMonth.replace('-', ''),
        autoCloseAt,
      })
      toast.success('檔期建立成功')
      reset()
      onSuccess()
    } catch (err) {
      const message = err.response?.data?.message
      toast.error(message || '建立檔期失敗')
    } finally {
      setLoading(false)
    }
  }

  function handleClose() {
    reset()
    onClose()
  }

  return (
    <div className="dialog-overlay" onClick={handleClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-period-dialog-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '480px' }}
      >
        <h3 id="create-period-dialog-title" className="dialog-title">新增檔期</h3>
        <form onSubmit={handleSubmit}>
          <div className="fc-dialog-field">
            <label htmlFor="periodName">*檔期名稱</label>
            <input
              id="periodName"
              className="form-input"
              type="text"
              maxLength={50}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={loading}
            />
          </div>
          <div className="fc-dialog-field">
            <label htmlFor="periodStart">*起始月份</label>
            <input
              id="periodStart"
              className="form-input"
              type="month"
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
              disabled={loading}
            />
          </div>
          <div className="fc-dialog-field">
            <label htmlFor="periodEnd">*結束月份</label>
            <input
              id="periodEnd"
              className={`form-input${rangeError ? ' error' : ''}`}
              type="month"
              value={endMonth}
              onChange={(e) => setEndMonth(e.target.value)}
              disabled={loading}
            />
            {rangeError && <div className="form-error">{rangeError}</div>}
            {!rangeError && months.length > 0 && (
              <div className="form-hint">
                {`涵蓋 ${months.length} 個月（上限 ${MAX_MONTHS} 個月）：${months.join('、')}`}
              </div>
            )}
          </div>
          <div className="fc-dialog-field">
            <label htmlFor="periodAutoCloseAt">*自動結束新增設定時間</label>
            <input
              id="periodAutoCloseAt"
              className="form-input"
              type="datetime-local"
              min={`${getTodayString()}T00:00`}
              value={autoCloseAt}
              onChange={(e) => setAutoCloseAt(e.target.value)}
              disabled={loading}
            />
          </div>
          <div className="fc-dialog-field">
            <label>適用表單</label>
            <label>
              <input type="checkbox" checked disabled readOnly /> 銷售預估量
            </label>
            <label>
              <input type="checkbox" checked disabled readOnly /> 禮品銷售預估量
            </label>
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn btn--secondary" onClick={handleClose} disabled={loading}>
              取消
            </button>
            <button type="submit" className="btn btn--primary" disabled={!canSubmit}>
              {loading ? '建立中...' : '建立'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
