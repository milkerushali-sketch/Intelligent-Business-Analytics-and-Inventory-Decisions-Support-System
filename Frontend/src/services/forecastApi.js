import api from './api.js'

function scopeParams(businessId, horizonDays, options = {}) {
  return {
    business_id: businessId,
    horizon_days: horizonDays,
    ...(options.includeExplanation
      ? { include_explanation: true }
      : {}),
  }
}

export async function getForecastOverview(businessId) {
  const response = await api.get('/forecast/overview', {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function getProductForecast(
  businessId,
  productId,
  horizonDays,
) {
  const response = await api.get(`/forecast/products/${productId}`, {
    params: scopeParams(businessId, horizonDays, { includeExplanation: true }),
  })
  return response.data.data
}

export async function getForecastModelPerformance(businessId) {
  const response = await api.get('/forecast/model-performance', {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function getForecastRecommendations(businessId, horizonDays) {
  const response = await api.get('/forecast/recommendations', {
    params: {
      business_id: businessId,
      horizon_days: horizonDays,
    },
  })
  return response.data.data
}
