import api from './api.js'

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
  const response = error.response
  if (response?.data?.message) {
    const { errors, available_quantity: available, requested_quantity: requested } =
      response.data
    const validationDetails = errors
      ? Object.entries(errors)
        .map(([field, message]) => `${field}: ${message}`)
        .join(' ')
      : ''
    const stockDetails = available !== undefined && requested !== undefined
      ? ` Available: ${available}; requested: ${requested}.`
      : ''
    return `${response.data.message}${validationDetails ? ` ${validationDetails}` : ''}${stockDetails}`
  }
  if (error.code === 'ECONNABORTED') {
    return 'The sales service took too long to respond. Please try again.'
  }
  if (!response) {
    return 'Unable to reach the sales service. Check the API URL and backend status.'
  }
  return 'The sales request could not be completed. Please try again.'
}
