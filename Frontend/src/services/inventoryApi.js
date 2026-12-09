import api, { getApiErrorMessage } from './api.js'

const PAGE_SIZE = 100

export async function listCategories(businessId) {
  const response = await api.get('/categories', {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function listSuppliers(businessId) {
  const response = await api.get('/suppliers', {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function listAllProducts(businessId) {
  const firstPage = await api.get('/products', {
    params: { business_id: businessId, page: 1, limit: PAGE_SIZE },
  })
  const products = [...firstPage.data.data]
  const totalPages = firstPage.data.pagination.totalPages

  for (let page = 2; page <= totalPages; page += 1) {
    const response = await api.get('/products', {
      params: { business_id: businessId, page, limit: PAGE_SIZE },
    })
    products.push(...response.data.data)
  }

  return products
}

export async function getProduct(businessId, productId) {
  const response = await api.get(`/products/${productId}`, {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function createProduct(product) {
  const response = await api.post('/products', product)
  return response.data.data
}

export async function updateProduct(businessId, productId, product) {
  const response = await api.put(`/products/${productId}`, product, {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function deleteProduct(businessId, productId) {
  const response = await api.delete(`/products/${productId}`, {
    params: { business_id: businessId },
  })
  return response.data
}

export async function createStockMovement(movement) {
  const response = await api.post('/stock-movements', movement)
  return response.data
}

export async function listStockMovements(businessId, page, filters = {}) {
  const response = await api.get('/stock-movements', {
    params: {
      business_id: businessId,
      page,
      limit: 20,
      ...(filters.productId ? { product_id: filters.productId } : {}),
      ...(filters.movementType ? { movement_type: filters.movementType } : {}),
      ...(filters.startDate ? { start_date: filters.startDate } : {}),
      ...(filters.endDate ? { end_date: filters.endDate } : {}),
    },
  })
  return response.data
}

export async function getAlertSummary(businessId) {
  const response = await api.get('/alerts/summary', {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function listAlerts(type, businessId, page) {
  const response = await api.get(`/alerts/${type}`, {
    params: { business_id: businessId, page, limit: 20 },
  })
  return response.data
}

export { getApiErrorMessage }
