import axios from 'axios'

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL

const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 10000,
})

export default api
