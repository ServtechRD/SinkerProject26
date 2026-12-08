/**
 * 預估期間下拉選單：沿用原月份下拉的原生 select 樣式，選項含單月與檔期。
 * 選中時回傳該 option，選回「請選擇預估期間」時回傳 null。
 */
export default function PeriodSelect({ options, value, onChange, id = 'period-select' }) {
  function handleChange(e) {
    onChange(options.find((o) => o.ref === e.target.value) || null)
  }

  return (
    <>
      <label htmlFor={id}>*預估期間</label>
      <select id={id} className="form-select" value={value?.ref ?? ''} onChange={handleChange}>
        <option value="">請選擇預估期間</option>
        {options.map((o) => (
          <option key={o.ref} value={o.ref}>
            {o.label}
          </option>
        ))}
      </select>
    </>
  )
}
