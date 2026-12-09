import api, { getApiErrorMessage } from './api.js'

function localDateBoundary(value, endOfDay) {
  if (!value) return undefined
  const time = endOfDay ? '23:59:59.999' : '00:00:00.000'
  const date = new Date(`${value}T${time}`)
  return Number.isNaN(date.getTime()) ? value : date.toISOString()
}

export async function listSales(businessId, { page, limit, startDate, endDate }) {
  const response = await api.get('/sales', {
    params: {
      business_id: businessId,
      page,
      limit,
      ...(startDate ? { start_date: localDateBoundary(startDate, false) } : {}),
      ...(endDate ? { end_date: localDateBoundary(endDate, true) } : {}),
    },
  })
  return response.data
}

export async function getSale(businessId, saleId) {
  const response = await api.get(`/sales/${saleId}`, {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function createSale(sale) {
  const response = await api.post('/sales', sale)
  return response.data.data
}

export function getSalesApiErrorMessage(error) {
  const available = error.response?.data?.available_quantity
  const requested = error.response?.data?.requested_quantity
  const stockDetails = available !== undefined && requested !== undefined
    ? ` Available: ${available}; requested: ${requested}.`
    : ''
  return `${getApiErrorMessage(error)}${stockDetails}`
}
