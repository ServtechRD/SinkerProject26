import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { listConfigs } from '../../api/forecastConfig'
import { listPeriods } from '../../api/forecastPeriod'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../components/Toast'
import CreateMonthsDialog from './CreateMonthsDialog'
import EditConfigDialog from './EditConfigDialog'
import CreatePeriodDialog from './CreatePeriodDialog'
import EditPeriodDialog from './EditPeriodDialog'
import { formatLocalDateTime, formatTaipeiDateTime, formatMonth } from '../../utils/dateTime'
import './ForecastConfig.css'

const PAGE_SIZE = 10

function hasPermission(user, perm) {
  return Boolean(user?.permissions && Array.isArray(user.permissions) && user.permissions.includes(perm))
}

export default function ForecastConfigPage() {
  const { user } = useAuth()
  const toast = useToast()

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [accessDenied, setAccessDenied] = useState(false)
  const [page, setPage] = useState(1)

  const [showCreate, setShowCreate] = useState(false)
  const [editTarget, setEditTarget] = useState(null)
  const [showCreatePeriod, setShowCreatePeriod] = useState(false)
  const [editPeriodTarget, setEditPeriodTarget] = useState(null)

  const canView = hasPermission(user, 'sales_forecast_config.view')
  const canEdit = hasPermission(user, 'sales_forecast_config.edit')

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const startIndex = (page - 1) * PAGE_SIZE
  const pageRows = rows.slice(startIndex, startIndex + PAGE_SIZE)

  const fetchConfigs = useCallback(async () => {
    setLoading(true)
    try {
      const [data, periods] = await Promise.all([listConfigs(), listPeriods()])
      // 檔期成員月不單獨列出，與檔期合併後依起始月份倒序
      const merged = [
        ...data
          .filter((c) => c.periodId == null)
          .map((c) => ({ kind: 'MONTH', key: `m${c.id}`, startMonth: c.month, raw: c })),
        ...periods.map((p) => ({ kind: 'PERIOD', key: `p${p.id}`, startMonth: p.startMonth, raw: p })),
      ].sort((a, b) => (b.startMonth > a.startMonth ? 1 : b.startMonth < a.startMonth ? -1 : 0))
      setRows(merged)
      setAccessDenied(false)
    } catch (err) {
      if (err.response?.status === 403) {
        setAccessDenied(true)
      } else {
        toast.error('無法載入設定資料')
      }
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchConfigs()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (page > totalPages && totalPages >= 1) setPage(totalPages)
  }, [rows.length, totalPages, page])

  if (accessDenied || (!loading && !canView)) {
    return (
      <div className="forecast-page">
        <h1>銷售預估量-表單設定</h1>
        <div className="forecast-access-denied" role="alert">
          您沒有權限檢視此頁面
        </div>
      </div>
    )
  }

  return (
    <div className="forecast-page">
      <div className="forecast-page-header">
        <h1>銷售預估量-表單設定</h1>
        {canEdit && (
          <div>
            <button
              className="btn btn--primary"
              onClick={() => setShowCreate(true)}
            >
              新增填寫月份
            </button>{' '}
            <button
              className="btn btn--primary"
              onClick={() => setShowCreatePeriod(true)}
            >
              新增檔期
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="forecast-loading" role="status">載入中...</div>
      ) : rows.length === 0 ? (
        <div className="forecast-empty">
          尚無設定資料，請建立第一個月份。
        </div>
      ) : (
        <>
          <div className="forecast-table-wrap">
            <table className="forecast-table">
            <thead>
              <tr>
                <th>類型</th>
                <th>表單名稱</th>
                <th>涵蓋月份</th>
                <th>自動結束新增設定時間</th>
                <th>結束新增設定</th>
                <th>最後編輯時間</th>
                {canEdit && <th className="actions-cell">編輯</th>}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => {
                const c = row.raw
                const isPeriod = row.kind === 'PERIOD'
                return (
                  <tr key={row.key}>
                    <td><span className="badge--type">{isPeriod ? '檔期' : '月份'}</span></td>
                    <td>
                      {isPeriod ? (
                        <Link to={`/sales-forecast/period/${c.id}`}>{c.name}</Link>
                      ) : (
                        <Link to={`/sales-forecast/config/${c.id}`}>{c.month}</Link>
                      )}
                    </td>
                    <td>
                      {isPeriod
                        ? `${formatMonth(c.startMonth)} – ${formatMonth(c.endMonth)}`
                        : formatMonth(c.month)}
                    </td>
                    <td>{formatLocalDateTime(c.autoCloseAt)}</td>
                    <td>
                      <span className={c.isClosed ? 'badge--closed' : 'badge--open'}>
                        {c.isClosed ? '已結束新增設定' : '開放中'}
                      </span>
                      {c.isClosed && c.activeReopenCount > 0 && (
                        <span className="badge--reopen">補登中 {c.activeReopenCount} 通路</span>
                      )}
                    </td>
                    {/* 檔期的 closedAt 以台灣時間儲存，單月沿用 UTC */}
                    <td>{isPeriod ? formatLocalDateTime(c.closedAt) : formatTaipeiDateTime(c.closedAt)}</td>
                    {canEdit && (
                      <td className="actions-cell">
                        <button
                          className="btn btn--small btn--outline"
                          onClick={() => (isPeriod ? setEditPeriodTarget(c) : setEditTarget(c))}
                        >
                          編輯
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="form-hint">
          檔期內的月份不再另開單月表單；同一月份僅能屬於一張表單（單月或檔期）。
        </p>
        {rows.length > PAGE_SIZE && (
          <div className="forecast-pagination">
            <span className="forecast-pagination-info">
              第 {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, rows.length)} 筆，共 {rows.length} 筆
            </span>
            <div className="forecast-pagination-buttons">
              <button
                type="button"
                className="btn btn--small btn--outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一頁
              </button>
              <span className="forecast-pagination-page">
                第 {page} / {totalPages} 頁
              </span>
              <button
                type="button"
                className="btn btn--small btn--outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                下一頁
              </button>
            </div>
          </div>
        )}
        </>
      )}

      <CreateMonthsDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onSuccess={() => {
          setShowCreate(false)
          fetchConfigs()
        }}
      />

      <CreatePeriodDialog
        open={showCreatePeriod}
        onClose={() => setShowCreatePeriod(false)}
        onSuccess={() => {
          setShowCreatePeriod(false)
          fetchConfigs()
        }}
      />

      <EditPeriodDialog
        open={!!editPeriodTarget}
        period={editPeriodTarget}
        onClose={() => setEditPeriodTarget(null)}
        onSuccess={() => {
          setEditPeriodTarget(null)
          fetchConfigs()
        }}
      />

      <EditConfigDialog
        open={!!editTarget}
        config={editTarget}
        onClose={() => setEditTarget(null)}
        onSuccess={() => {
          setEditTarget(null)
          fetchConfigs()
        }}
      />
    </div>
  )
}
