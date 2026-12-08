import { useState, useEffect, useCallback, useRef } from 'react'
import { listConfigs, getEditStatus } from '../../api/forecastConfig'
import { listPeriodOptions } from '../../api/forecastPeriod'
import ForecastEditStatusBanner, { PlannerQtyCell } from '../../components/forecast/ForecastEditStatusBanner'
import {
  uploadGiftForecast,
  downloadGiftTemplate,
  getGiftForecastVersions,
  getGiftForecastList,
  updateGiftForecastItem,
  createGiftForecastItem,
  copyGiftVersion,
  saveGiftVersionReason,
  deleteGiftVersion,
  getGiftVersionDiff,
  getGiftPeriodGrid,
} from '../../api/giftForecast'
import { getProductByCode } from '../../api/reference'
import { formatMonth } from '../../utils/dateTime'
import { getChannels } from '../../api/channels'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../components/Toast'
import FileDropzone from '../../components/forecast/FileDropzone'
import PeriodSelect from '../../components/forecast/PeriodSelect'
import AddItemDialog from '../../components/forecast/AddItemDialog'
import PeriodForecastGrid from '../../components/forecast/PeriodForecastGrid'
import PeriodItemDialog from '../../components/forecast/PeriodItemDialog'
import '../../components/ConfirmDialog.css'
import './ForecastUpload.css'
import './ForecastList.css'

const RESULT_PAGE_SIZE_OPTIONS = [10, 20, 50]

function hasPermission(user, perm) {
  return Boolean(user?.permissions && Array.isArray(user.permissions) && user.permissions.includes(perm))
}

function escapeCsvCell(val) {
  if (val == null) return ''
  const s = String(val)
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"'
  }
  return s
}

function downloadForecastCsv(data, filename) {
  const headers = ['中類名稱', '貨品規格', '品號', '品名', '庫位', '箱數小計', '備註']
  const rows = data.map((item) => [
    item.category ?? '',
    item.spec ?? '',
    (item.product_code ?? item.productCode) ?? '',
    (item.product_name ?? item.productName) ?? '',
    (item.warehouse_location ?? item.warehouseLocation) ?? '',
    item.quantity ?? '',
    item.remark ?? '',
  ])
  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\n')
  const BOM = '\uFEFF'
  const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename || 'sales_forecast_export.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export default function GiftForecastUploadPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [channelList, setChannelList] = useState([])
  useEffect(() => {
    getChannels()
      .then(setChannelList)
      .catch((err) => toast.error(err.response?.data?.message || '無法載入通路清單'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const [configs, setConfigs] = useState([])
  const [loading, setLoading] = useState(true)
  const [accessDenied, setAccessDenied] = useState(false)

  // Block 1: 查詢
  const [periodOptions, setPeriodOptions] = useState([])
  const [optionsLoading, setOptionsLoading] = useState(true)
  const [selectedPeriod, setSelectedPeriod] = useState(null)
  // 最後一次選到的期間 ref：輸入中間態 selectedPeriod 為 null，需靠它判斷是否換了期間
  const lastPeriodRef = useRef(null)
  // 單月沿用既有邏輯：selectedMonth 取自選項的第一個月份；選檔期時為空（檔期走 periodGrid）
  const isPeriod = selectedPeriod?.kind === 'PERIOD'
  const selectedMonth = selectedPeriod && !isPeriod ? selectedPeriod.months[0] : ''
  const [selectedChannel, setSelectedChannel] = useState('')
  const [queryClicked, setQueryClicked] = useState(false)
  const [loadingQuery, setLoadingQuery] = useState(false)
  const [versions, setVersions] = useState([])
  const [selectedVersion, setSelectedVersion] = useState('')
  const [forecastData, setForecastData] = useState([])
  const [loadingData, setLoadingData] = useState(false)
  // 檔期表格：資料、載入中、編輯／新增視窗（periodDialog = { row } 或 null）
  const [periodGrid, setPeriodGrid] = useState(null)
  const [loadingGrid, setLoadingGrid] = useState(false)
  const [periodDialog, setPeriodDialog] = useState(null)

  // Block 2: 上傳
  const [selectedFile, setSelectedFile] = useState(null)
  const [fileError, setFileError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [downloadingTemplate, setDownloadingTemplate] = useState(false)

  // Block 3: 編輯/新增/分頁
  const [editingId, setEditingId] = useState(null)
  const [editingValue, setEditingValue] = useState('')
  const [editRemark, setEditRemark] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [resultPage, setResultPage] = useState(1)
  const [resultPageSize, setResultPageSize] = useState(10)
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [lastAddedIds, setLastAddedIds] = useState(new Set())
  const editInputRef = useRef(null)

  // UpdateAfterClosed: 編輯版次模式
  const [editingNewVersion, setEditingNewVersion] = useState(false)
  const [newVersionVersion, setNewVersionVersion] = useState('')
  const [showReasonDialog, setShowReasonDialog] = useState(false)
  const [reasonInput, setReasonInput] = useState('')
  const [savingVersionReason, setSavingVersionReason] = useState(false)
  const [showDiffDialog, setShowDiffDialog] = useState(false)
  const [diffData, setDiffData] = useState([])
  const [loadingDiff, setLoadingDiff] = useState(false)

  const canUpload = hasPermission(user, 'sales_forecast.upload')
  const canUpdateAfterClosed = hasPermission(user, 'sales_forecast.update_after_closed')
  const canCreate = hasPermission(user, 'sales_forecast.create')
  const canEdit = hasPermission(user, 'sales_forecast.edit')

  const userChannels = user?.channels || []
  const canViewAllChannels = hasPermission(user, 'sales_forecast.view')
  const availableChannels = canViewAllChannels
    ? channelList
    : channelList.filter((ch) => userChannels.includes(ch))

  const selectedConfig = configs.find((c) => c.month === selectedMonth)
  const [editStatus, setEditStatus] = useState(null)
  // 查詢後以後端判斷（含補登）為準；查詢前沿用月份設定
  const isMonthOpen = editStatus ? editStatus.status !== 'CLOSED' : Boolean(selectedConfig && !selectedConfig.isClosed)
  const showPlanner = Boolean(editStatus?.plannerQuantities)
  // 檔期以第一個月的編輯狀態為準（同一交易，各月狀態一致）；單月時等同 selectedMonth
  const statusMonth = selectedPeriod?.months[0] ?? ''
  const isPeriodClosed = editStatus?.status === 'CLOSED'

  // 請求序號：切換月份或通路時遞增，讓尚未回來的舊查詢失效
  const editStatusSeq = useRef(0)
  const gridLoadCount = useRef(0)
  useEffect(() => {
    editStatusSeq.current += 1
    setEditStatus(null)
  }, [statusMonth, selectedChannel])
  const isOwnerOfChannel = canViewAllChannels || userChannels.includes(selectedChannel)

  const canUploadSection = isOwnerOfChannel && selectedPeriod && selectedChannel && (isPeriod ? !isPeriodClosed : isMonthOpen)
  const canEditPeriod = isOwnerOfChannel && !isPeriodClosed && canEdit
  const canAddPeriod = isOwnerOfChannel && !isPeriodClosed && canCreate
  const canEditResult = (isOwnerOfChannel && isMonthOpen && canEdit) || (editingNewVersion && canEdit)
  const canAddResult = isOwnerOfChannel && ((isMonthOpen && canCreate) || (editingNewVersion && canCreate))

  const selectedVersionIndex = versions.indexOf(selectedVersion)
  const hasPreviousVersion = canUpdateAfterClosed && selectedVersion && selectedVersionIndex >= 0 && selectedVersionIndex < versions.length - 1

  const resultTotalPages = Math.max(1, Math.ceil(forecastData.length / resultPageSize))
  const resultStart = (resultPage - 1) * resultPageSize
  const pageData = forecastData.slice(resultStart, resultStart + resultPageSize)

  const fetchConfigs = useCallback(async () => {
    setLoading(true)
    try {
      const data = await listConfigs()
      const sorted = [...data].sort((a, b) => (b.month > a.month ? 1 : b.month < a.month ? -1 : 0))
      setConfigs(sorted)
      setAccessDenied(false)
    } catch (err) {
      if (err.response?.status === 403) setAccessDenied(true)
      else toast.error('無法載入月份設定')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchConfigs()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listPeriodOptions()
      .then((data) => setPeriodOptions(Array.isArray(data) ? data : []))
      .catch(() => toast.error('無法載入預估期間'))
      .finally(() => setOptionsLoading(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (resultPage > resultTotalPages && resultTotalPages >= 1) {
      setResultPage(resultTotalPages)
    }
  }, [forecastData.length, resultTotalPages, resultPage, resultPageSize])

  const runQuery = useCallback(async (optVersion) => {
    if (!selectedMonth || !selectedChannel) return
    setQueryClicked(true)
    setLastAddedIds(new Set())
    setResultPage(1)
    setEditingNewVersion(false)
    setNewVersionVersion('')
    setLoadingQuery(true)
    const seq = ++editStatusSeq.current
    getEditStatus(selectedMonth, selectedChannel)
      .then((s) => { if (seq === editStatusSeq.current) setEditStatus(s) })
      .catch(() => { if (seq === editStatusSeq.current) setEditStatus(null) })
    setVersions([])
    setSelectedVersion('')
    setForecastData([])
    try {
      const data = await getGiftForecastVersions(selectedMonth, selectedChannel)
      const versionStrings = (Array.isArray(data) ? data : [])
        .map((item) => (typeof item === 'string' ? item : item?.version))
        .filter(Boolean)
      setVersions(versionStrings)
      const versionToUse = optVersion ?? (versionStrings.length > 0 ? versionStrings[0] : '')
      setSelectedVersion(versionToUse)
      setLoadingData(true)
      try {
        const list = await getGiftForecastList(selectedMonth, selectedChannel, versionToUse || undefined)
        setForecastData(Array.isArray(list) ? list : [])
      } catch (e) {
        toast.error('無法載入上傳結果')
        setForecastData([])
      } finally {
        setLoadingData(false)
      }
    } catch (err) {
      toast.error('查詢失敗')
      setVersions([])
      setForecastData([])
    } finally {
      setLoadingQuery(false)
    }
  }, [selectedMonth, selectedChannel, toast])

  const fetchResultList = useCallback(async () => {
    if (!selectedMonth || !selectedChannel || !selectedVersion) return
    setLoadingData(true)
    try {
      const list = await getGiftForecastList(selectedMonth, selectedChannel, selectedVersion)
      setForecastData(Array.isArray(list) ? list : [])
    } catch (err) {
      toast.error('無法載入上傳結果')
      setForecastData([])
    } finally {
      setLoadingData(false)
    }
  }, [selectedMonth, selectedChannel, selectedVersion, toast])

  // 檔期：載入表格並以第一個月查編輯狀態
  const loadPeriodGrid = useCallback(async () => {
    if (!selectedPeriod || selectedPeriod.kind !== 'PERIOD' || !selectedChannel) return
    setQueryClicked(true)
    setLoadingGrid(true)
    const seq = ++editStatusSeq.current
    const gridLoadSeq = ++gridLoadCount.current
    // 檔期成員月由 F131 同步截止、結束與補登（單月端點已擋成員月），故以第一個月代表整個檔期的編輯狀態
    getEditStatus(selectedPeriod.months[0], selectedChannel)
      .then((s) => { if (seq === editStatusSeq.current) setEditStatus(s) })
      .catch(() => { if (seq === editStatusSeq.current) setEditStatus(null) })
    try {
      const grid = await getGiftPeriodGrid(selectedPeriod.ref, selectedChannel)
      if (seq === editStatusSeq.current) setPeriodGrid(grid)
    } catch (err) {
      if (seq === editStatusSeq.current) {
        toast.error(err.response?.data?.message || '無法載入檔期資料')
        setPeriodGrid(null)
      }
    } finally {
      // loading 只由最後一次載入收尾（資料是否採用另由 seq 判斷）
      if (gridLoadSeq === gridLoadCount.current) setLoadingGrid(false)
    }
  }, [selectedPeriod, selectedChannel, toast])

  // 檔期儲存：逐月送出，有 id 更新；無 id 且有數量或備註才新增。
  // 某月失敗不中斷其餘月份（已成功的不回滾），結束後彙整錯誤訊息並重新載入表格
  const handleSavePeriodItem = async (values, productCode) => {
    const row = periodDialog?.row
    // 編輯：有 id 且數量或備註與原值不同才送（null 與空字串視為相同）；新增：數量非 0 或備註非空才送
    const toSend = values.filter((v) => {
      if (!v.id) return v.quantity !== 0 || v.remark
      const orig = row?.cells?.find((c) => c.month === v.month)
      return v.quantity !== Number(orig?.quantity ?? 0) || (v.remark || '') !== (orig?.remark || '')
    })
    if (!toSend.length) {
      toast.info('沒有變更')
      setPeriodDialog(null)
      return
    }
    let product = null
    if (!row || toSend.some((v) => !v.id)) {
      try {
        product = await getProductByCode(productCode)
      } catch (err) {
        toast.error(err.response?.data?.message || '查詢品號失敗')
        return
      }
      // 新增模式查無品號：丟錯給對話框顯示，不送出也不關閉
      if (!product && !row) throw new Error('查無此品號')
    }
    const errors = []
    for (const v of toSend) {
      try {
        if (v.id) {
          await updateGiftForecastItem(v.id, { quantity: v.quantity, remark: v.remark })
        } else {
          await createGiftForecastItem({
            month: v.month,
            channel: selectedChannel,
            productCode,
            productName: product?.name || row?.product_name || null,
            category: product?.categoryName || null,
            spec: product?.spec || null,
            warehouseLocation: product?.warehouseLocation || null,
            quantity: v.quantity,
            remark: v.remark,
          })
        }
      } catch (err) {
        errors.push(`${formatMonth(v.month)} ${err.response?.data?.message || err.response?.data?.error || '儲存失敗'}`)
      }
    }
    if (errors.length) toast.error(errors.join('；'))
    else toast.success('已儲存')
    setPeriodDialog(null)
    await loadPeriodGrid()
  }

  useEffect(() => {
    if (selectedVersion && queryClicked && selectedMonth && selectedChannel) {
      fetchResultList()
    }
  }, [selectedVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleFileChange = (file) => {
    setFileError('')
    if (!file) {
      setSelectedFile(null)
      return
    }
    const ext = file.name.toLowerCase()
    if (!ext.endsWith('.xlsx') && !ext.endsWith('.csv')) {
      setFileError('請上傳 Excel (.xlsx) 或 CSV 檔案')
      return
    }
    const maxSize = 10 * 1024 * 1024
    if (file.size > maxSize) {
      setFileError('檔案大小超過 10MB 上限')
      return
    }
    setSelectedFile(file)
  }

  const handleDownloadTemplate = async () => {
    if (!selectedChannel || !selectedPeriod) return
    setDownloadingTemplate(true)
    try {
      await downloadGiftTemplate(selectedChannel, selectedPeriod.ref)
      toast.success('範本下載成功')
    } catch (err) {
      let msg = err?.message || '下載範本失敗'
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text()
          const body = JSON.parse(text)
          if (Array.isArray(body.details)) msg = body.details.join('; ')
          else if (body.message) msg = body.message
        } catch (_) {}
      }
      toast.error(msg)
    } finally {
      setDownloadingTemplate(false)
    }
  }

  const handleUpload = async () => {
    if (!selectedPeriod || !selectedChannel || !selectedFile) return
    if (!isOwnerOfChannel) {
      toast.error('非負責的通路')
      return
    }
    setUploading(true)
    try {
      const response = await uploadGiftForecast(selectedFile, selectedPeriod.ref, selectedChannel)
      toast.success(`成功上傳 ${response.rows_processed} 筆資料`)
      setSelectedFile(null)
      setFileError('')
      if (isPeriod) await loadPeriodGrid()
      else await runQuery()
    } catch (err) {
      if (err.response?.data?.details && Array.isArray(err.response.data.details)) {
        toast.error(err.response.data.details.join('; '))
      } else if (err.response?.data?.message) {
        toast.error(err.response.data.message)
      } else if (err.response?.data?.error) {
        toast.error(err.response.data.error)
      } else {
        toast.error('上傳失敗，請重試')
      }
    } finally {
      setUploading(false)
    }
  }

  const startEditing = (item) => {
    if (!canEditResult) return
    setEditingId(item.id)
    setEditingValue(String(item.quantity))
    setEditRemark(item.remark ?? '')
    setTimeout(() => editInputRef.current?.focus(), 0)
  }

  const cancelEditing = () => {
    setEditingId(null)
    setEditingValue('')
    setEditRemark('')
  }

  const saveEdit = async (id) => {
    const numValue = Number(editingValue)
    if (isNaN(numValue) || numValue < 0) {
      toast.error('箱數小計不可為負數')
      return
    }
    setSavingEdit(true)
    try {
      await updateGiftForecastItem(id, { quantity: numValue, remark: editRemark })
      toast.success('已儲存')
      await fetchResultList()
      cancelEditing()
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.error || '儲存失敗，請重試')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleEditKeyDown = (e, id) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      saveEdit(id)
    } else if (e.key === 'Escape') cancelEditing()
  }

  const handleAddSuccess = async (createdItem) => {
    toast.success('項目已新增')
    setShowAddDialog(false)
    const addedId = createdItem?.id != null ? createdItem.id : null
    // 查詢為空時 selectedVersion 可能為 ''，fetchResultList 會直接 return；改跑 runQuery 重新取版本並載入列表
    await runQuery()
    if (addedId != null) {
      setLastAddedIds(new Set([addedId]))
    }
  }

  const handleExportExcel = () => {
    const name = `gift_sales_forecast_${selectedMonth}_${(selectedChannel || '').replace(/\//g, '_')}.csv`
    downloadForecastCsv(forecastData, name)
    toast.success('已匯出 CSV')
  }

  const handleStartEditVersion = async () => {
    if (!selectedMonth || !selectedChannel) return
    try {
      const res = await copyGiftVersion(selectedMonth, selectedChannel)
      setNewVersionVersion(res.version)
      setEditingNewVersion(true)
      setSelectedVersion(res.version)
      setVersions((prev) => [res.version, ...prev])
      setLoadingData(true)
      try {
        const list = await getGiftForecastList(selectedMonth, selectedChannel, res.version)
        setForecastData(Array.isArray(list) ? list : [])
      } catch (e) {
        toast.error('無法載入新版本資料')
        setForecastData([])
      } finally {
        setLoadingData(false)
      }
      toast.success('已建立新版本，可編輯或新增後儲存')
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.error || '建立版本失敗')
    }
  }

  const handleSaveVersionWithReason = () => {
    setShowReasonDialog(true)
  }

  const handleConfirmReason = async () => {
    const reason = (reasonInput || '').trim()
    if (!reason) {
      toast.error('請輸入修改原因')
      return
    }
    if (!selectedMonth || !selectedChannel || !newVersionVersion) return
    setSavingVersionReason(true)
    try {
      await saveGiftVersionReason(selectedMonth, selectedChannel, newVersionVersion, reason)
      toast.success('已儲存版本與修改原因')
      setShowReasonDialog(false)
      setReasonInput('')
      setEditingNewVersion(false)
      setNewVersionVersion('')
      await runQuery()
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.error || '儲存失敗')
    } finally {
      setSavingVersionReason(false)
    }
  }

  const handleCancelEditVersion = async () => {
    if (!selectedMonth || !selectedChannel || !newVersionVersion) return
    try {
      await deleteGiftVersion(selectedMonth, selectedChannel, newVersionVersion)
      toast.success('已取消，新版本資料已刪除')
      setEditingNewVersion(false)
      setNewVersionVersion('')
      await runQuery()
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.error || '取消失敗')
    }
  }

  const handleShowDiff = async () => {
    if (!selectedMonth || !selectedChannel || !selectedVersion) return
    setShowDiffDialog(true)
    setLoadingDiff(true)
    setDiffData([])
    try {
      const list = await getGiftVersionDiff(selectedMonth, selectedChannel, selectedVersion)
      setDiffData(Array.isArray(list) ? list : [])
    } catch (err) {
      toast.error('無法載入差異')
      setDiffData([])
    } finally {
      setLoadingDiff(false)
    }
  }

  if (accessDenied || (!loading && !canUpload && !canUpdateAfterClosed)) {
    return (
      <div className="forecast-upload-page">
        <h1>禮品銷售預估量表單</h1>
        <div className="forecast-access-denied" role="alert">
          您沒有權限檢視此頁面
        </div>
      </div>
    )
  }

  return (
    <div className="forecast-upload-page">
      <h1>禮品銷售預估量表單上傳</h1>

      {loading || optionsLoading ? (
        <div className="forecast-loading" role="status">載入中...</div>
      ) : (
        <>
          {/* Block 1: 查詢 */}
          <section className="upload-block upload-block--query">
            <h2 className="upload-block-title">查詢</h2>
            <div className="upload-block-filters">
              <div className="filter-field">
                <PeriodSelect
                  id="query-period"
                  options={periodOptions}
                  value={selectedPeriod}
                  onChange={(opt) => {
                    setSelectedPeriod(opt)
                    // 輸入中間態（null）保留通路；實際換了期間才重設通路與查詢狀態
                    if (opt && opt.ref !== lastPeriodRef.current) {
                      setSelectedChannel('')
                      setQueryClicked(false)
                    }
                    if (opt) lastPeriodRef.current = opt.ref
                  }}
                />
              </div>
              <div className="filter-field">
                <label htmlFor="query-channel">*銷售預估量通路</label>
                <select
                  id="query-channel"
                  className="form-select"
                  value={selectedChannel}
                  onChange={(e) => {
                    setSelectedChannel(e.target.value)
                    setQueryClicked(false)
                  }}
                  disabled={!selectedPeriod}
                >
                  <option value="">請選擇通路</option>
                  {availableChannels.map((ch) => (
                    <option key={ch} value={ch}>{ch}</option>
                  ))}
                </select>
              </div>
              {/* 版本選項在此頁隱藏，不顯示 */}
              <div className="filter-field filter-field--button">
                <label>&nbsp;</label>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => (isPeriod ? loadPeriodGrid() : runQuery())}
                  disabled={!selectedPeriod || !selectedChannel || loadingQuery || loadingGrid}
                >
                  {loadingQuery || loadingGrid ? '查詢中...' : '查詢'}
                </button>
              </div>
            </div>
          </section>

          {/* Block 2: 禮品銷售預估量表單上傳 */}
          <section className="upload-block upload-block--upload">
            <h2 className="upload-block-title">禮品銷售預估量表單上傳</h2>
            <div className="upload-block-current">
              預估期間：{selectedPeriod ? selectedPeriod.label : '—'}　銷售預估量通路：{selectedChannel || '—'}
            </div>
            <div className="upload-form">
              <div className="upload-form-field">
                <label>檔案</label>
                <FileDropzone
                  file={selectedFile}
                  onFileChange={handleFileChange}
                  error={fileError}
                  disabled={uploading || !canUploadSection}
                  accept=".xlsx,.csv"
                  acceptHint="支援 .xlsx、.csv，檔案大小上限 10MB"
                />
              </div>
              <div className="upload-form-actions">
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={handleDownloadTemplate}
                  disabled={!selectedPeriod || !selectedChannel || downloadingTemplate}
                >
                  {downloadingTemplate ? '下載中...' : '下載 Excel 範本'}
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={handleUpload}
                  disabled={!selectedPeriod || !selectedChannel || !selectedFile || !!fileError || uploading || !canUploadSection}
                >
                  {uploading ? (
                    <>
                      <span className="upload-spinner"></span>
                      上傳中...
                    </>
                  ) : (
                    '上傳'
                  )}
                </button>
                {/* 此頁隱藏所有需 update_after_closed 權限的功能：編輯/儲存/取消（月份已結束時）不顯示 */}
              </div>
            </div>
            {!isMonthOpen && selectedMonth && (
              <p className="upload-block-hint">該月份已結束新增設定，無法上傳。</p>
            )}
            {selectedChannel && !isOwnerOfChannel && (
              <p className="upload-block-hint">您並非此通路負責人，無法上傳。</p>
            )}
          </section>

          {/* 選檔期：檔期表格；選單月：既有上傳結果區塊 */}
          {isPeriod && (
            <>
              <ForecastEditStatusBanner status={editStatus} month={statusMonth} />
              <section className="upload-block upload-block--result">
                <h2 className="upload-block-title">檔期資料</h2>
                {!queryClicked ? (
                  <p className="upload-block-hint">請在上方選擇預估期間與通路並點擊「查詢」後顯示結果。</p>
                ) : loadingGrid ? (
                  <div className="forecast-loading" role="status">載入中...</div>
                ) : (
                  <>
                    {selectedChannel && !isOwnerOfChannel && (
                      <div className="forecast-banner forecast-banner--readonly" role="alert">
                        您並非此通路負責人，僅可檢視不可編輯與新增。
                      </div>
                    )}
                    <div className="forecast-table-toolbar">
                      <button
                        type="button"
                        className="btn btn--primary btn--small"
                        disabled={!canAddPeriod || !periodGrid}
                        onClick={() => setPeriodDialog({ row: null })}
                      >
                        新增項目
                      </button>
                    </div>
                    {periodGrid && (
                      <PeriodForecastGrid
                        grid={periodGrid}
                        canEdit={canEditPeriod}
                        onEdit={(row) => setPeriodDialog({ row })}
                      />
                    )}
                  </>
                )}
              </section>
              <PeriodItemDialog
                open={Boolean(periodDialog)}
                months={periodGrid?.months ?? []}
                row={periodDialog?.row ?? null}
                onClose={() => setPeriodDialog(null)}
                onSave={handleSavePeriodItem}
              />
            </>
          )}
          {!isPeriod && (<>
          <ForecastEditStatusBanner status={editStatus} month={selectedMonth} />
          {/* Block 3: 上傳結果 */}
          <section className="upload-block upload-block--result">
            <h2 className="upload-block-title">上傳結果</h2>
            {!queryClicked ? (
              <p className="upload-block-hint">請在上方選擇月份與通路並點擊「查詢」後顯示結果。</p>
            ) : (
              <>
                {loadingData ? (
                  <div className="forecast-loading" role="status">載入中...</div>
                ) : (
                  <>
                    {!isMonthOpen && selectedMonth && (
                      <div className="forecast-banner forecast-banner--readonly" role="alert">
                        該月份已結束新增設定，僅可檢視不可編輯與新增。
                      </div>
                    )}
                    {selectedChannel && !isOwnerOfChannel && (
                      <div className="forecast-banner forecast-banner--readonly" role="alert">
                        您並非此通路負責人，僅可檢視不可編輯與新增。
                      </div>
                    )}
                    {forecastData.length === 0 ? (
                      <>
                        {canAddResult && (
                          <div className="forecast-table-toolbar">
                            <button
                              type="button"
                              className="btn btn--primary btn--small"
                              onClick={() => setShowAddDialog(true)}
                            >
                              新增項目
                            </button>
                          </div>
                        )}
                        <div className="forecast-empty">尚無上傳資料</div>
                      </>
                    ) : (
                      <>
                        <div className="forecast-table-toolbar">
                          {canAddResult && (
                            <button
                              type="button"
                              className="btn btn--primary btn--small"
                              onClick={() => setShowAddDialog(true)}
                            >
                              新增項目
                            </button>
                          )}
                          <div className="forecast-table-toolbar-right">
                            <button
                              type="button"
                              className="btn btn--outline btn--small"
                              onClick={handleExportExcel}
                            >
                              匯出 Excel (CSV)
                            </button>
                          </div>
                        </div>
                        <div className="forecast-table-wrap">
                          <table className="forecast-table">
                            <thead>
                              <tr>
                                <th>中類名稱</th>
                                <th>貨品規格</th>
                                <th>品號</th>
                                <th>品名</th>
                                <th>庫位</th>
                                <th className="align-right">箱數小計</th>
                                {showPlanner && <th className="align-right">生管最新版數量</th>}
                                <th>備註</th>
                                {canEditResult && <th className="actions-cell">編輯</th>}
                              </tr>
                            </thead>
                            <tbody>
                              {pageData.map((item) => {
                                const isEditing = editingId === item.id
                                const isNewRow = lastAddedIds.has(item.id)
                                const isQuantityZero = item.quantity === 0 || item.quantity === '0'
                                return (
                                  <tr key={item.id} className={isNewRow ? 'row-added' : ''}>
                                    <td>{item.category || '-'}</td>
                                    <td>{item.spec || '-'}</td>
                                    <td>{(item.product_code ?? item.productCode) || '-'}</td>
                                    <td>{(item.product_name ?? item.productName) || '-'}</td>
                                    <td>{(item.warehouse_location ?? item.warehouseLocation) || '-'}</td>
                                    <td className={`align-right${isQuantityZero ? ' quantity-cell--zero' : ''}`}>
                                      {isEditing ? (
                                        <input
                                          ref={editInputRef}
                                          type="number"
                                          className="quantity-input"
                                          value={editingValue}
                                          onChange={(e) => setEditingValue(e.target.value)}
                                          onKeyDown={(e) => handleEditKeyDown(e, item.id)}
                                          min="0"
                                          disabled={savingEdit}
                                        />
                                      ) : (
                                        <span
                                          className={canEditResult ? 'quantity-editable' : ''}
                                          onClick={() => startEditing(item)}
                                          role={canEditResult ? 'button' : undefined}
                                          tabIndex={canEditResult ? 0 : undefined}
                                        >
                                          {item.quantity}
                                        </span>
                                      )}
                                    </td>
                                    {showPlanner && <PlannerQtyCell item={item} planner={editStatus.plannerQuantities} />}
                                    <td>
                                      {isEditing ? (
                                        <input
                                          type="text"
                                          className="form-input"
                                          maxLength={200}
                                          aria-label="備註"
                                          value={editRemark}
                                          onChange={(e) => setEditRemark(e.target.value)}
                                          onKeyDown={(e) => handleEditKeyDown(e, item.id)}
                                          disabled={savingEdit}
                                        />
                                      ) : (
                                        item.remark || '-'
                                      )}
                                    </td>
                                    {canEditResult && (
                                      <td className="actions-cell">
                                        {isEditing ? (
                                          <span className="upload-result-edit-actions">
                                            <button
                                              type="button"
                                              className="btn btn--small btn--primary"
                                              onClick={() => saveEdit(item.id)}
                                              disabled={savingEdit}
                                            >
                                              {savingEdit ? '儲存中...' : '儲存'}
                                            </button>
                                            <button
                                              type="button"
                                              className="btn btn--small btn--outline"
                                              onClick={cancelEditing}
                                              disabled={savingEdit}
                                            >
                                              取消
                                            </button>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            className="btn btn--small btn--outline"
                                            onClick={() => startEditing(item)}
                                          >
                                            編輯
                                          </button>
                                        )}
                                      </td>
                                    )}
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div className="forecast-pagination">
                          <div className="filter-field filter-field--inline">
                            <select
                              id="result-page-size"
                              className="form-select form-select--sm"
                              value={resultPageSize}
                              aria-label="每頁筆數"
                              onChange={(e) => {
                                const val = Number(e.target.value)
                                setResultPageSize(val)
                                setResultPage(1)
                              }}
                            >
                              {RESULT_PAGE_SIZE_OPTIONS.map((n) => (
                                <option key={n} value={n}>{n}</option>
                              ))}
                            </select>
                          </div>
                          <span className="forecast-pagination-info">
                            第 {resultStart + 1}–{Math.min(resultStart + resultPageSize, forecastData.length)} 筆，共 {forecastData.length} 筆
                          </span>
                          <div className="forecast-pagination-buttons">
                            <button
                              type="button"
                              className="btn btn--small btn--outline"
                              disabled={resultPage <= 1}
                              onClick={() => setResultPage((p) => Math.max(1, p - 1))}
                            >
                              上一頁
                            </button>
                            <span className="forecast-pagination-page">
                              第 {resultPage} / {resultTotalPages} 頁
                            </span>
                            <button
                              type="button"
                              className="btn btn--small btn--outline"
                              disabled={resultPage >= resultTotalPages}
                              onClick={() => setResultPage((p) => Math.min(resultTotalPages, p + 1))}
                            >
                              下一頁
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </section>
          </>)}

          <AddItemDialog
            open={showAddDialog}
            month={selectedMonth}
            channel={selectedChannel}
            onClose={() => setShowAddDialog(false)}
            onSuccess={handleAddSuccess}
            createItemApi={createGiftForecastItem}
          />

          {showReasonDialog && (
            <div className="dialog-overlay" role="dialog" aria-modal="true" onClick={() => !savingVersionReason && setShowReasonDialog(false)}>
              <div className="dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
                <h3 className="dialog-title">修改原因</h3>
                <div className="upload-form-field">
                  <label htmlFor="reason-input">請輸入修改原因</label>
                  <textarea
                    id="reason-input"
                    className="form-input"
                    rows={4}
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    placeholder="輸入本次版本修改原因..."
                    disabled={savingVersionReason}
                  />
                </div>
                <div className="dialog-actions">
                  <button
                    type="button"
                    className="btn btn--outline"
                    onClick={() => !savingVersionReason && setShowReasonDialog(false)}
                    disabled={savingVersionReason}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={handleConfirmReason}
                    disabled={savingVersionReason}
                  >
                    {savingVersionReason ? '儲存中...' : '確定'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {showDiffDialog && (
            <div className="dialog-overlay" role="dialog" aria-modal="true" onClick={() => setShowDiffDialog(false)}>
              <div className="dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 860 }}>
                <h3 className="dialog-title">和前版差異</h3>
                {loadingDiff ? (
                  <div className="forecast-loading">載入中...</div>
                ) : diffData.length === 0 ? (
                  <p className="upload-block-hint">目前版次與前一版數量皆相同，無差異。</p>
                ) : (
                  <div className="forecast-table-wrap">
                    <table className="forecast-table">
                      <thead>
                        <tr>
                          <th>中類名稱</th>
                          <th>貨品規格</th>
                          <th>品號</th>
                          <th>品名</th>
                          <th>庫位</th>
                          <th className="align-right">本版箱數</th>
                          <th className="align-right">前版箱數</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diffData.map((row, i) => (
                          <tr key={i}>
                            <td>{row.category ?? '-'}</td>
                            <td>{row.spec ?? '-'}</td>
                            <td>{row.product_code ?? row.productCode ?? '-'}</td>
                            <td>{row.product_name ?? row.productName ?? '-'}</td>
                            <td>{row.warehouse_location ?? row.warehouseLocation ?? '-'}</td>
                            <td className="align-right">{row.current_quantity ?? row.currentQuantity ?? '-'}</td>
                            <td className="align-right">{row.previous_quantity ?? row.previousQuantity ?? '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="dialog-actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn btn--primary" onClick={() => setShowDiffDialog(false)}>
                    關閉
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
