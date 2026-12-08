import axios from 'axios'

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL
  ?.replace(/([^:]\/)\/+/g, '$1')
  .replace(/\/+$/, '')

async function refreshCsrfToken() {
  const response = await axios.get('/auth/csrf', {
    baseURL: apiBaseUrl,
    timeout: 10000,
    withCredentials: true,
  })
  const token = response.data?.csrfToken
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('The CSRF token endpoint returned no token.')
  }
  return token
}

const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 10000,
  withCredentials: true,
})

api.interceptors.request.use(async (config) => {
  if (!['get', 'head', 'options'].includes(config.method?.toLowerCase())) {
    config.headers.set('X-CSRF-Token', await refreshCsrfToken())
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthRequest = error.config?.url?.startsWith('/auth/')
    if (error.response?.status === 401 && !isAuthRequest) {
      window.dispatchEvent(new Event('auth:unauthorized'))
    }
    return Promise.reject(error)
  },
)

export default api
