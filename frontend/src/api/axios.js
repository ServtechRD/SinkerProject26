import axios from 'axios'

const api = axios.create({
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('authToken')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // 登入失敗也回 401，交給 LoginPage 顯示錯誤，不可導頁
    const isLoginRequest = error.config?.url === '/api/auth/login'
    if (error.response?.status === 401 && !isLoginRequest) {
      localStorage.removeItem('authToken')
      localStorage.removeItem('user')
      // 整頁導向讓 AuthContext 從清空的 localStorage 重新初始化
      window.location.assign('/login')
    }
    return Promise.reject(error)
  }
)

export default api
