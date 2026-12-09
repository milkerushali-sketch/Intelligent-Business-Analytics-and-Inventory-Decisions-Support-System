import {
  answerAssistantQuestion,
  getAssistantStatus,
} from '../services/assistant.service.js';
import { WatsonxIntegrationError } from '../services/watsonx.service.js';

function sendIntegrationError(error, res, next) {
  if (error instanceof WatsonxIntegrationError) {
    const messages = {
      not_configured: 'IBM watsonx.ai is not configured for this application.',
      misconfigured: 'IBM watsonx.ai configuration is incomplete.',
      unavailable: 'IBM watsonx.ai is temporarily unavailable.',
    };
    return res.status(503).json({
      code: `AI_ASSISTANT_${error.status.toUpperCase()}`,
      message: messages[error.status] ?? messages.unavailable,
    });
  }
  return next(error);
}

export function getStatus(_req, res) {
  const integration = getAssistantStatus();
  const message = integration.status === 'not_configured'
    ? 'IBM watsonx.ai is not configured for this application.'
    : integration.status === 'misconfigured'
      ? 'IBM watsonx.ai configuration is incomplete.'
      : null;
  return res.status(200).json({ data: { ...integration, message } });
}

export async function postChat(req, res, next) {
  try {
    const result = await answerAssistantQuestion({
      businessId: req.businessId,
      ...req.assistantInput,
    });
    if (!result) {
      return res.status(404).json({ message: 'Business not found.' });
    }
    if (result.status !== 'answered') {
      const message = result.status === 'misconfigured'
        ? 'IBM watsonx.ai configuration is incomplete.'
        : 'IBM watsonx.ai is not configured for this application.';
      return res.status(503).json({
        code: `AI_ASSISTANT_${result.status.toUpperCase()}`,
        message,
      });
    }
    return res.status(200).json({ data: result });
  } catch (error) {
    return sendIntegrationError(error, res, next);
  }
}
