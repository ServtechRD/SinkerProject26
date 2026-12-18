import { useEffect, useRef, useState } from 'react'
import './AddItemDialog.css'

/**
 * 預估期間關鍵字查詢：輸入如「2027」即在下方列出符合的單月與檔期（沿用品號搜尋下拉樣式）。
 * 點選或輸入文字完全等於某選項 label 時回傳該 option，其餘（輸入中）回傳 null。
 */
export default function PeriodSelect({ options, value, onChange, id = 'period-select' }) {
  const [text, setText] = useState(value?.label ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const ref = useRef(null)

  // 外部選定期間時同步顯示；value 為 null 時保留輸入中的文字，避免打字被清空
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    setPrevValue(value)
    if (value) setText(value.label)
  }

  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // 有輸入關鍵字才列出選單；已選定（文字等於 label）時不列出
  const keyword = value?.label === text ? '' : text.trim().toLowerCase()
  const filtered = options.filter((o) => o.label.toLowerCase().includes(keyword))

  function handleChange(e) {
    const t = e.target.value
    setText(t)
    setOpen(true)
    setActive(0)
    onChange(options.find((o) => o.label === t) || null)
  }

  function select(o) {
    setText(o.label)
    setOpen(false)
    onChange(o)
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) return setOpen(true)
      setActive((i) => Math.min(i + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && open && filtered[active]) {
      e.preventDefault()
      select(filtered[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={ref} style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <label htmlFor={id}>*預估期間</label>
      <input
        id={id}
        type="search"
        className="form-select"
        role="combobox"
        aria-expanded={Boolean(open && keyword)}
        aria-controls={`${id}-options`}
        value={text}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder="輸入關鍵字查詢，例：2027"
        autoComplete="off"
      />
      {open && keyword && (
        <ul id={`${id}-options`} className="add-item-dropdown" role="listbox">
          {filtered.length === 0 ? (
            <li className="add-item-dropdown-empty">無符合項目</li>
          ) : (
            filtered.map((o, i) => (
              <li
                key={o.ref}
                role="option"
                aria-selected={i === active}
                className="add-item-dropdown-item"
                style={i === active ? { background: '#e3f2fd' } : undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(o)}
              >
                {o.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
