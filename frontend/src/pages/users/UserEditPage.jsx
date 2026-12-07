import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getUserById, updateUser, listRoles } from '../../api/users'
import { getChannels } from '../../api/channels'
import { useToast } from '../../components/Toast'
import './UserPages.css'

export default function UserEditPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const [channelList, setChannelList] = useState([])
  useEffect(() => {
    getChannels()
      .then(setChannelList)
      .catch((err) => toast.error(err.response?.data?.message || '無法載入通路清單'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [roles, setRoles] = useState([])
  const [form, setForm] = useState({
    username: '', email: '', password: '', fullName: '',
    roleId: '', department: '', phone: '', channels: [],
  })
  const [errors, setErrors] = useState({})
  const [apiError, setApiError] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    Promise.all([getUserById(id), listRoles()])
      .then(([user, roleList]) => {
        setRoles(roleList)
        setForm({
          username: user.username || '',
          email: user.email || '',
          password: '',
          fullName: user.fullName || '',
          roleId: user.role?.id ? String(user.role.id) : '',
          department: user.department || '',
          phone: user.phone || '',
          channels: user.channels || [],
        })
      })
      .catch(() => {
        setApiError('無法載入使用者資料')
      })
      .finally(() => setLoading(false))
  }, [id])

  const selectedRole = roles.find((r) => String(r.id) === String(form.roleId))
  const isSales = selectedRole?.code === 'sales'

  // sales 角色預設勾選所有通路（當後端回傳 channels 為空時）
  useEffect(() => {
    setForm((prev) => {
      if (isSales) {
        if (channelList.length === 0) return prev
        if (prev.channels && prev.channels.length > 0) return prev
        return { ...prev, channels: [...channelList] }
      }
      return { ...prev, channels: [] }
    })
  }, [isSales, channelList])

  function handleChange(e) {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => ({ ...prev, [name]: '' }))
  }

  function handleChannelToggle(ch) {
    setForm((prev) => {
      const channels = prev.channels.includes(ch)
        ? prev.channels.filter((c) => c !== ch)
        : [...prev.channels, ch]
      return { ...prev, channels }
    })
    setErrors((prev) => ({ ...prev, channels: '' }))
  }

  function handleChannelsSelectAll() {
    setForm((prev) => ({ ...prev, channels: [...channelList] }))
    setErrors((prev) => ({ ...prev, channels: '' }))
  }

  function handleChannelsSelectNone() {
    setForm((prev) => ({ ...prev, channels: [] }))
    setErrors((prev) => ({ ...prev, channels: '' }))
  }

  function validate() {
    const errs = {}
    if (!form.username.trim()) errs.username = '帳號為必填'
    else if (form.username.trim().length > 50) errs.username = '帳號不得超過 50 字元'
    if (!form.email.trim()) errs.email = 'Email 為必填'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errs.email = 'Email 格式無效'
    if (form.password && form.password.length < 6) errs.password = '密碼至少 6 個字元'
    if (!form.fullName.trim()) errs.fullName = '姓名為必填'
    if (!form.roleId) errs.roleId = '角色為必填'
    if (isSales && form.channels.length === 0) errs.channels = '業務角色需選擇至少一個通路'
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setApiError('')
    if (!validate()) return

    setSubmitting(true)
    try {
      const payload = {
        username: form.username.trim(),
        email: form.email.trim(),
        fullName: form.fullName.trim(),
        roleId: Number(form.roleId),
        department: form.department.trim() || undefined,
        phone: form.phone.trim() || undefined,
      }
      if (form.password) {
        payload.password = form.password
      }
      if (isSales && form.channels.length > 0) {
        payload.channels = form.channels
      }
      await updateUser(id, payload)
      toast.success('使用者更新成功')
      navigate('/users')
    } catch (err) {
      const msg = err.response?.data?.message || '更新失敗，請稍後再試'
      setApiError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <div className="user-loading">載入中...</div>

  return (
    <div className="user-form-page">
      <h1>編輯使用者</h1>

      {apiError && <div className="form-api-error" role="alert">{apiError}</div>}

      <form onSubmit={handleSubmit} noValidate>
        <div className="form-group">
          <label htmlFor="username">帳號 <span className="required">*</span></label>
          <input id="username" name="username" className={`form-input${errors.username ? ' error' : ''}`}
            value={form.username} onChange={handleChange} maxLength={50} disabled={submitting} />
          {errors.username && <div className="form-error">{errors.username}</div>}
        </div>

        <div className="form-group">
          <label htmlFor="email">Email <span className="required">*</span></label>
          <input id="email" name="email" type="email" className={`form-input${errors.email ? ' error' : ''}`}
            value={form.email} onChange={handleChange} disabled={submitting} />
          {errors.email && <div className="form-error">{errors.email}</div>}
        </div>

        <div className="form-group">
          <label htmlFor="password">密碼</label>
          <input id="password" name="password" type="password" className={`form-input${errors.password ? ' error' : ''}`}
            value={form.password} onChange={handleChange} placeholder="留空則不變更密碼" disabled={submitting} />
          {errors.password && <div className="form-error">{errors.password}</div>}
          <div className="form-hint">留空則不變更密碼</div>
        </div>

        <div className="form-group">
          <label htmlFor="fullName">姓名 <span className="required">*</span></label>
          <input id="fullName" name="fullName" className={`form-input${errors.fullName ? ' error' : ''}`}
            value={form.fullName} onChange={handleChange} disabled={submitting} />
          {errors.fullName && <div className="form-error">{errors.fullName}</div>}
        </div>

        <div className="form-group">
          <label htmlFor="roleId">角色 <span className="required">*</span></label>
          <select id="roleId" name="roleId" className={`form-select${errors.roleId ? ' error' : ''}`}
            value={form.roleId} onChange={handleChange} disabled={submitting}>
            <option value="">請選擇角色</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
          {errors.roleId && <div className="form-error">{errors.roleId}</div>}
        </div>

        {isSales && (
          <div className="form-group">
            <label>通路 <span className="required">*</span></label>
            <div className="channel-toolbar">
              <button
                type="button"
                className="btn btn--small btn--outline"
                onClick={handleChannelsSelectAll}
                disabled={submitting}
              >
                全選
              </button>
              <button
                type="button"
                className="btn btn--small btn--outline"
                onClick={handleChannelsSelectNone}
                disabled={submitting}
              >
                全不選
              </button>
            </div>
            <div className="channel-checkboxes">
              {channelList.map((ch) => (
                <label key={ch}>
                  <input type="checkbox" checked={form.channels.includes(ch)}
                    onChange={() => handleChannelToggle(ch)} disabled={submitting} />
                  {ch}
                </label>
              ))}
            </div>
            {errors.channels && <div className="form-error">{errors.channels}</div>}
          </div>
        )}

        <div className="form-group">
          <label htmlFor="department">部門</label>
          <input id="department" name="department" className="form-input"
            value={form.department} onChange={handleChange} disabled={submitting} />
        </div>

        <div className="form-group">
          <label htmlFor="phone">電話</label>
          <input id="phone" name="phone" className="form-input"
            value={form.phone} onChange={handleChange} disabled={submitting} />
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? '更新中...' : '更新'}
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => navigate('/users')} disabled={submitting}>
            取消
          </button>
        </div>
      </form>
    </div>
  )
}
