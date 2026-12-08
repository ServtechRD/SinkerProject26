import { formatMonth } from '../../utils/dateTime'

/** 檔期資料表格：品項 × 期間各月（箱數、備註）＋檔期合計＋編輯 */
export default function PeriodForecastGrid({ grid, canEdit, onEdit }) {
  const rows = grid?.rows ?? []
  if (rows.length === 0) return <div className="forecast-empty">尚無資料</div>

  return (
    <div className="forecast-table-wrap">
      <table className="forecast-table">
        <thead>
          <tr>
            <th>品號</th>
            <th>品名</th>
            {grid.months.map((m) => [
              <th key={`${m}-q`} className="align-right">{formatMonth(m)} 箱數</th>,
              <th key={`${m}-r`}>{formatMonth(m)} 備註</th>,
            ])}
            <th className="align-right">檔期合計</th>
            <th className="actions-cell">編輯</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.product_code}>
              <td>{row.product_code}</td>
              <td>{row.product_name}</td>
              {row.cells.map((c) => [
                <td key={`${c.month}-q`} className="align-right">{c.id != null ? c.quantity : ''}</td>,
                <td key={`${c.month}-r`}>{c.id != null ? c.remark ?? '' : ''}</td>,
              ])}
              <td className="align-right">{row.total}</td>
              <td className="actions-cell">
                <button
                  type="button"
                  className="btn btn--outline btn--small"
                  disabled={!canEdit}
                  onClick={() => onEdit(row)}
                >
                  編輯
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
