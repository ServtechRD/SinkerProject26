import api from './axios'

// 通路清單（後端設定檔 app.channels）；同一分頁只呼叫一次，失敗時清除快取以便重試
let cached = null

export function getChannels() {
  if (!cached) {
    cached = api.get('/api/channels').then((r) => r.data).catch((err) => {
      cached = null
      throw err
    })
  }
  return cached
}
