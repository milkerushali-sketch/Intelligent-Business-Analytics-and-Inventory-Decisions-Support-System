import api from './api.js'

function scopeParams(businessId, period) {
  return {
    business_id: businessId,
    ...(period.startDate ? { start_date: period.startDate } : {}),
    ...(period.endDate ? { end_date: period.endDate } : {}),
  }
}

export async function getAnalyticsOverview(businessId, period, { signal } = {}) {
  const response = await api.get('/analytics/overview', {
    params: scopeParams(businessId, period),
    signal,
  })
  return response.data.data
}

export async function getSalesTrends(businessId, period, granularity, { signal } = {}) {
  const response = await api.get('/analytics/sales-trends', {
    params: { ...scopeParams(businessId, period), granularity },
    signal,
  })
  return response.data.data
}

export async function getTopProducts(
  businessId,
  period,
  limit = 5,
  { sortBy = 'revenue', signal } = {},
) {
  const response = await api.get('/analytics/top-products', {
    params: {
      ...scopeParams(businessId, period),
      page: 1,
      limit,
      sort_by: sortBy,
    },
    signal,
  })
  return response.data
}

export async function getCategoryPerformance(
  businessId,
  period,
  limit = 20,
  { signal } = {},
) {
  const response = await api.get('/analytics/category-performance', {
    params: {
      ...scopeParams(businessId, period),
      page: 1,
      limit,
    },
    signal,
  })
  return response.data
}

export async function getInventoryAnalytics(
  businessId,
  { status = 'ALL', page = 1, limit = 100, signal } = {},
) {
  const response = await api.get('/analytics/inventory', {
    params: {
      business_id: businessId,
      status,
      page,
      limit,
    },
    signal,
  })
  return response.data
}

export async function getStockMovementAnalytics(
  businessId,
  period,
  granularity,
  { signal } = {},
) {
  const response = await api.get('/analytics/stock-movements', {
    params: {
      ...scopeParams(businessId, period),
      page: 1,
      limit: 5,
      granularity,
    },
    signal,
  })
  return response.data.data
}
