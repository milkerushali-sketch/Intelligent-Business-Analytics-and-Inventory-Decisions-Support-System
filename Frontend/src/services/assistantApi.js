import api from './api.js'

export async function getAssistantStatus(businessId) {
  const response = await api.get('/assistant/status', {
    params: { business_id: businessId },
  })
  return response.data.data
}

export async function sendAssistantMessage(
  businessId,
  question,
  history,
) {
  const response = await api.post('/assistant/chat', {
    business_id: businessId,
    question,
    history,
  }, { timeout: 105000 })
  return response.data.data
}
