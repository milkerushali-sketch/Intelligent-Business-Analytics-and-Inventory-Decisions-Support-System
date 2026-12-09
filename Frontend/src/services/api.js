import axios from 'axios'

const REQUEST_TIMEOUT_MS = 10000
const LOCAL_API_BASE_URL = 'http://localhost:5000/api'

export class ApiConfigurationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ApiConfigurationError'
    this.code = 'API_CONFIGURATION_ERROR'
  }
}

export function normalizeApiBaseUrl(
  value,
  { development = false, production = false } = {},
) {
  const configuredValue = typeof value === 'string' ? value.trim() : ''
  const candidate = configuredValue || (development ? LOCAL_API_BASE_URL : '')
  if (!candidate) return null

  let url
  try {
    url = new URL(candidate)
  } catch {
    return null
  }

  if (
    !['http:', 'https:'].includes(url.protocol)
    || url.username
    || url.password
    || url.search
    || url.hash
    || (production && url.protocol !== 'https:')
  ) {
    return null
  }

  const pathSegments = url.pathname.split('/').filter(Boolean)
  while (pathSegments.at(-1)?.toLowerCase() === 'api') pathSegments.pop()
  pathSegments.push('api')
  url.pathname = `/${pathSegments.join('/')}`
  return `${url.origin}${url.pathname}`
}

export function normalizeApiPath(value) {
  const requestUrl = typeof value === 'string' ? value : ''
  const apiPrefixMatch = requestUrl.match(/^\/?api(?=\/|$)/i)
  if (!apiPrefixMatch) return requestUrl
  const path = requestUrl.slice(apiPrefixMatch[0].length)
  return path.startsWith('?') ? `/${path}` : path || '/'
}

const configuredApiBaseUrl = import.meta.env?.VITE_API_BASE_URL ?? ''

export const apiBaseUrl = normalizeApiBaseUrl(configuredApiBaseUrl, {
  development: import.meta.env?.DEV === true,
  production: import.meta.env?.PROD === true,
})

export const apiConfigurationError = apiBaseUrl
  ? null
  : new ApiConfigurationError(
    configuredApiBaseUrl.trim()
      ? 'VITE_API_BASE_URL must be an absolute HTTP(S) URL without credentials, query, or fragment; deployed builds require HTTPS.'
      : 'VITE_API_BASE_URL is required in deployed builds. Set it to the backend origin; the /api prefix is added automatically.',
  )

function validationDetails(data) {
  if (!data?.errors || typeof data.errors !== 'object') return ''
  return Object.entries(data.errors)
    .map(([field, detail]) => `${field.replaceAll('_', ' ')}: ${detail}`)
    .join(' ')
}

export function classifyApiError(error) {
  if (error?.code === 'API_CONFIGURATION_ERROR') {
    return {
      category: 'configuration',
      message: error.message,
      status: null,
      code: error.code,
    }
  }

  const response = error?.response
  if (!response) {
    if (['ECONNABORTED', 'ETIMEDOUT'].includes(error?.code)) {
      return {
        category: 'timeout',
        message: 'The API request timed out. Check backend and database health, then try again.',
        status: null,
        code: error.code,
      }
    }
    if (error?.code === 'ERR_CANCELED') {
      return {
        category: 'cancelled',
        message: 'The API request was cancelled.',
        status: null,
        code: error.code,
      }
    }
    return {
      category: 'network',
      message: 'Could not reach the backend API. Check that the backend is running, the API URL is correct, and CORS allows this frontend origin.',
      status: null,
      code: error?.code ?? 'NETWORK_ERROR',
    }
  }

  const { status, data } = response
  const code = typeof data?.code === 'string' ? data.code : null
  const details = validationDetails(data)
  const serverMessage = typeof data?.message === 'string' ? data.message : ''
  const fallbackMessage = details
    ? `Request validation failed. ${details}`
    : serverMessage

  if (code === 'AUTHENTICATION_NOT_CONFIGURED') {
    return {
      category: 'configuration',
      message: 'Backend authentication is not configured. Set a stable SESSION_SECRET and verify the PostgreSQL session store before retrying.',
      status,
      code,
    }
  }
  if (
    code === 'DATABASE_NOT_CONFIGURED'
    || code === 'DATABASE_UNAVAILABLE'
    || code === 'DATABASE_SCHEMA_MISMATCH'
  ) {
    return {
      category: 'database',
      message: serverMessage || (
        code === 'DATABASE_SCHEMA_MISMATCH'
          ? 'The database schema is incompatible with this backend version.'
          : 'The database is not configured or is unavailable.'
      ),
      status,
      code,
    }
  }
  if (code === 'DATABASE_QUERY_FAILED') {
    return {
      category: 'database',
      message: 'The backend could not complete a database operation. Check database schema and service logs.',
      status,
      code,
    }
  }
  if (status === 401) {
    return {
      category: 'authentication',
      message: serverMessage || 'Your session has expired or you are not signed in.',
      status,
      code,
    }
  }
  if (status === 403 && code === 'CSRF_TOKEN_INVALID') {
    return {
      category: 'csrf',
      message: serverMessage || 'The security token is invalid or expired. Refresh the page and try again.',
      status,
      code,
    }
  }
  if (status === 403) {
    return {
      category: 'authorization',
      message: serverMessage || 'You are not authorized to access this business resource.',
      status,
      code,
    }
  }
  if (status === 404) {
    return {
      category: 'not_found',
      message: serverMessage === 'Route not found.'
        ? 'The backend API endpoint was not found. Check the API path and deployed backend version.'
        : serverMessage || 'The requested resource was not found.',
      status,
      code,
    }
  }
  if (status === 400 || status === 422) {
    return {
      category: 'validation',
      message: fallbackMessage || 'The request contains invalid values.',
      status,
      code,
    }
  }
  if (status === 409) {
    return {
      category: 'conflict',
      message: serverMessage || 'The request conflicts with the current business data.',
      status,
      code,
    }
  }
  if (status === 429) {
    return {
      category: 'rate_limit',
      message: serverMessage || 'The request limit was reached. Wait before trying again.',
      status,
      code,
    }
  }
  if (status === 502 || status === 503 || status === 504) {
    return {
      category: code?.startsWith('AI_ASSISTANT_') ? 'external_service' : 'service_unavailable',
      message: serverMessage || `A required service is unavailable (HTTP ${status}).`,
      status,
      code,
    }
  }
  if (status >= 500) {
    return {
      category: 'server',
      message: 'The backend received the request but failed while processing it. Check the backend service logs.',
      status,
      code,
    }
  }
  return {
    category: 'http',
    message: serverMessage || `The API request failed (HTTP ${status}).`,
    status,
    code,
  }
}

export function getApiErrorMessage(error) {
  return classifyApiError(error).message
}

const api = axios.create({
  baseURL: apiBaseUrl ?? undefined,
  timeout: REQUEST_TIMEOUT_MS,
  withCredentials: true,
})

async function refreshCsrfToken() {
  const response = await api.get('/auth/csrf')
  const token = response.data?.csrfToken
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('The CSRF token endpoint returned no token.')
  }
  return token
}

api.interceptors.request.use(async (config) => {
  if (apiConfigurationError) return Promise.reject(apiConfigurationError)
  config.url = normalizeApiPath(config.url)

  if (!['get', 'head', 'options'].includes(config.method?.toLowerCase())) {
    config.headers.set('X-CSRF-Token', await refreshCsrfToken())
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const requestUrl = error.config?.url?.replace(/^\/+/, '')
    const isAuthRequest = requestUrl?.startsWith('auth/')
    if (
      error.response?.status === 401
      && !isAuthRequest
      && typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new Event('auth:unauthorized'))
    }
    return Promise.reject(error)
  },
)

export default api
