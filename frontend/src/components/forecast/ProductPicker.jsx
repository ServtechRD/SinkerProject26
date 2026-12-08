import { useState, useEffect, useRef } from 'react'
import { getProducts } from '../../api/reference'
import './AddItemDialog.css'

const MIN_PRODUCT_CHARS = 3

/**
 * 品號搜尋下拉（含標籤）。value = 目前品號。
 * onChange(product)：product = { code, name, categoryName, spec, warehouseLocation }
 *  - 輸入中：code 維持原值，其餘欄位清空
 *  - 點選：帶入該商品
 *  - 點外面關閉：品號改為輸入文字，並以完全相符的商品帶入其餘欄位
 * 商品清單於掛載時載入；父層關閉對話框即卸載，輸入狀態自然重置。
 */
export default function ProductPicker({ id, value, onChange, error, disabled }) {
  const [products, setProducts] = useState([])
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    getProducts()
      .then((data) => setProducts(Array.isArray(data) ? data : []))
      .catch(() => setProducts([]))
  }, [])

  const filterTrim = filter.trim()
  const filtered =
    filterTrim.length >= MIN_PRODUCT_CHARS
      ? products.filter(
          (p) =>
            (p.code || '').toLowerCase().includes(filterTrim.toLowerCase()) ||
            (p.name || '').toLowerCase().includes(filterTrim.toLowerCase())
        )
      : []

  useEffect(() => {
    function handleClickOutside(e) {
      if (!ref.current || ref.current.contains(e.target)) return
      setOpen(false)
      if (filterTrim === value) return
      const exact = products.find((p) => (p.code || '').trim() === filterTrim)
      onChange({
        code: filterTrim,
        name: exact?.name || '',
        categoryName: exact?.categoryName || '',
        spec: exact?.spec || '',
        warehouseLocation: exact?.warehouseLocation || '',
      })
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [filterTrim, value, products, onChange])

  const select = (p) => {
    onChange({
      code: p.code,
      name: p.name || '',
      categoryName: p.categoryName || '',
      spec: p.spec || '',
      warehouseLocation: p.warehouseLocation || '',
    })
    setFilter(p.code)
    setOpen(false)
  }

  return (
    <div className="form-field" ref={ref}>
      <label htmlFor={id}>
        品號 <span className="required">*</span>
      </label>
      <input
        type="text"
        id={id}
        className={`form-input ${error ? 'form-input--error' : ''}`}
        value={open ? filter : value}
        onChange={(e) => {
          setFilter(e.target.value)
          setOpen(true)
          onChange({ code: value, name: '', categoryName: '', spec: '', warehouseLocation: '' })
        }}
        onFocus={() => {
          setOpen(true)
          if (value) setFilter(value)
        }}
        disabled={disabled}
        placeholder="輸入至少 3 碼以查詢"
        autoComplete="off"
      />
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
      {open && filterTrim.length >= MIN_PRODUCT_CHARS && (
        <ul className="add-item-dropdown">
          {filtered.length === 0 ? (
            <li className="add-item-dropdown-empty">無符合項目</li>
          ) : (
            filtered.slice(0, 50).map((p) => (
              <li key={p.code} className="add-item-dropdown-item" onClick={() => select(p)}>
                <span className="add-item-product-code">{p.code}</span>
                <span className="add-item-product-name">{p.name}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
