import api from './api.js'

function scopeParams(businessId, period) {
  return {
    business_id: businessId,
    ...(period.startDate ? { start_date: period.startDate } : {}),
    ...(period.endDate ? { end_date: period.endDate } : {}),
  }
}

export async function getAnalyticsOverview(businessId, period) {
  const response = await api.get('/analytics/overview', {
    params: scopeParams(businessId, period),
  })
  return response.data.data
}

export async function getSalesTrends(businessId, period, granularity) {
  const response = await api.get('/analytics/sales-trends', {
    params: { ...scopeParams(businessId, period), granularity },
  })
  return response.data.data
}

export async function getTopProducts(businessId, period, limit = 5) {
  const response = await api.get('/analytics/top-products', {
    params: {
      ...scopeParams(businessId, period),
      page: 1,
      limit,
      sort_by: 'revenue',
    },
  })
  return response.data
}

export async function getStockMovementAnalytics(
  businessId,
  period,
  granularity,
) {
  const response = await api.get('/analytics/stock-movements', {
    params: {
      ...scopeParams(businessId, period),
      page: 1,
      limit: 5,
      granularity,
    },
  })
  return response.data.data
}
