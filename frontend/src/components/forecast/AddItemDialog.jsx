import { useState, useEffect } from 'react'
import { createForecastItem } from '../../api/forecast'
import ProductPicker from './ProductPicker'
import './AddItemDialog.css'

export default function AddItemDialog({ open, month, channel, onClose, onSuccess, createItemApi }) {
  const [formData, setFormData] = useState({
    category: '',
    spec: '',
    productCode: '',
    productName: '',
    warehouseLocation: '',
    quantity: 0,
    remark: '',
  })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) {
      setFormData({
        category: '',
        spec: '',
        productCode: '',
        productName: '',
        warehouseLocation: '',
        quantity: 0,
        remark: '',
      })
      setErrors({})
    }
  }, [open])

  const validateForm = () => {
    const newErrors = {}
    const codeTrim = formData.productCode.trim()
    const nameTrim = formData.productName.trim()
    if (!codeTrim || !nameTrim) {
      newErrors.general = '未正確選到品號，無法新增'
    } else {
      const qty = Number(formData.quantity)
      if (isNaN(qty) || qty < 0) {
        newErrors.quantity = '箱數小計不可為負數'
      }
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validateForm()) return
    setSubmitting(true)
    try {
      const payload = {
        month,
        channel,
        category: formData.category || null,
        spec: formData.spec || null,
        productCode: formData.productCode,
        productName: formData.productName,
        warehouseLocation: formData.warehouseLocation || null,
        quantity: Number(formData.quantity),
        remark: formData.remark,
      }
      const createItem = createItemApi || createForecastItem
      const created = await createItem(payload)
      onSuccess(created)
    } catch (err) {
      setErrors({ general: err.response?.data?.message || err.response?.data?.error || '新增失敗，請重試' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  const handleProductChange = (p) => {
    setFormData((prev) => ({
      ...prev,
      productCode: p.code,
      category: p.categoryName,
      spec: p.spec,
      productName: p.name,
      warehouseLocation: p.warehouseLocation,
    }))
    if (errors.productCode) setErrors((prev) => ({ ...prev, productCode: undefined }))
  }

  if (!open) return null

  return (
    <div className="dialog-overlay">
      <div
        className="dialog dialog--add-item"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-item-title"
      >
        <div className="dialog-title-row">
          <h3 id="add-item-title" className="dialog-title">
            新增項目
          </h3>
          <button
            type="button"
            className="dialog-close-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="關閉"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="add-item-form">
          {errors.general && (
            <div className="form-error" role="alert">
              {errors.general}
            </div>
          )}

          <ProductPicker
            id="productCode"
            value={formData.productCode}
            onChange={handleProductChange}
            error={errors.productCode}
            disabled={submitting}
          />

          <div className="form-field">
            <label htmlFor="category">中類名稱</label>
            <input
              type="text"
              id="category"
              className="form-input form-input--readonly"
              value={formData.category}
              readOnly
              tabIndex={-1}
              onFocus={(e) => e.target.blur()}
              disabled={submitting}
              placeholder="依品號選擇後自動帶出"
            />
          </div>

          <div className="form-field">
            <label htmlFor="spec">貨品規格</label>
            <input
              type="text"
              id="spec"
              className="form-input form-input--readonly"
              value={formData.spec}
              readOnly
              tabIndex={-1}
              onFocus={(e) => e.target.blur()}
              disabled={submitting}
              placeholder="依品號選擇後自動帶出"
            />
          </div>

          <div className="form-field">
            <label htmlFor="productName">
              品名 <span className="required">*</span>
            </label>
            <input
              type="text"
              id="productName"
              className={`form-input form-input--readonly ${errors.productName ? 'form-input--error' : ''}`}
              value={formData.productName}
              readOnly
              tabIndex={-1}
              onFocus={(e) => e.target.blur()}
              disabled={submitting}
              placeholder="依品號選擇後自動帶出"
            />
            {errors.productName && (
              <span className="field-error" role="alert">
                {errors.productName}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="warehouseLocation">庫位</label>
            <input
              type="text"
              id="warehouseLocation"
              className="form-input form-input--readonly"
              value={formData.warehouseLocation}
              readOnly
              tabIndex={-1}
              onFocus={(e) => e.target.blur()}
              disabled={submitting}
              placeholder="依品號選擇後自動帶出"
            />
          </div>

          <div className="form-field">
            <label htmlFor="quantity">
              箱數小計 <span className="required">*</span>
            </label>
            <input
              type="number"
              id="quantity"
              className={`form-input ${errors.quantity ? 'form-input--error' : ''}`}
              value={formData.quantity}
              onChange={(e) => handleChange('quantity', e.target.value)}
              disabled={submitting}
              min="0"
            />
            {errors.quantity && (
              <span className="field-error" role="alert">
                {errors.quantity}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="add-item-remark">備註（選填，200 字內）</label>
            <textarea
              id="add-item-remark"
              className="form-input"
              rows={2}
              maxLength={200}
              value={formData.remark}
              onChange={(e) => handleChange('remark', e.target.value)}
              disabled={submitting}
            />
            <div className="form-hint">{formData.remark.length} / 200</div>
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn btn--secondary" onClick={onClose} disabled={submitting}>
              取消
            </button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? '處理中...' : '儲存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
