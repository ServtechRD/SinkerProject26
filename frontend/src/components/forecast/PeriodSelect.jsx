import { useState } from 'react'

/**
 * 預估期間關鍵字選單：input + datalist（原生依 label 包含關鍵字過濾）。
 * 輸入文字完全等於某個 label 時回傳該 option，否則回傳 null。
 */
export default function PeriodSelect({ options, value, onChange, id = 'period-select' }) {
  const [text, setText] = useState(value?.label ?? '')
  const [syncedLabel, setSyncedLabel] = useState(value?.label)
  const listId = `${id}-list`

  // value 變成另一個有值選項時同步輸入文字；value 為 null（打字中間態）不動，避免清掉使用者輸入
  // 在 render 期間依前值調整 state，避免 effect 內 setState 造成連鎖重繪
  if (value?.label && value.label !== syncedLabel) {
    setSyncedLabel(value.label)
    setText(value.label)
  }

  function handleChange(e) {
    const t = e.target.value
    setText(t)
    onChange(options.find((o) => o.label === t) || null)
  }

  return (
    <>
      <label htmlFor={id}>*預估期間（輸入關鍵字查詢）</label>
      <input
        id={id}
        list={listId}
        className="form-input"
        autoComplete="off"
        value={text}
        onChange={handleChange}
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o.ref} value={o.label} />
        ))}
      </datalist>
    </>
  )
}
