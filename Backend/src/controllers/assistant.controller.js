import { randomUUID } from 'node:crypto';
import {
  answerAssistantQuestion,
  getAssistantStatus,
} from '../services/assistant.service.js';
import { AssistantProviderError } from '../services/ai-provider.service.js';
import { WatsonxIntegrationError } from '../services/watsonx.service.js';

function sendIntegrationError(error, res, next) {
  if (error instanceof AssistantProviderError) {
    if (error.status === 'cancelled' || res.destroyed) return undefined;
    const invalidRequest = error.status === 'invalid_request';
    const code = {
      invalid_request: 'AI_ASSISTANT_INVALID_REQUEST',
      misconfigured: 'AI_ASSISTANT_CONFIGURATION',
      not_configured: 'AI_ASSISTANT_FALLBACK_NOT_CONFIGURED',
      usage_limit: 'AI_ASSISTANT_USAGE_LIMIT',
      unavailable: 'AI_ASSISTANT_UNAVAILABLE',
    }[error.status] ?? 'AI_ASSISTANT_UNAVAILABLE';
    return res.status(invalidRequest ? 400 : 503).json({
      code,
      message: error.status === 'invalid_request'
        ? 'The AI assistant request or provider configuration is invalid.'
        : error.status === 'misconfigured'
          ? 'Gemini provider configuration or permissions are invalid.'
          : error.status === 'not_configured'
            ? 'Gemini is temporarily unavailable and the watsonx.ai fallback is not configured.'
            : error.status === 'usage_limit'
              ? 'The AI assistant has reached a provider usage limit. Please try again later.'
              : 'The AI assistant is temporarily unavailable. Please try again later.',
    });
  }
  if (error instanceof WatsonxIntegrationError) {
    const messages = {
      not_configured: 'IBM watsonx.ai is not configured for this application.',
      misconfigured: 'IBM watsonx.ai configuration is incomplete.',
      credentials_rejected: 'IBM watsonx.ai rejected its configured credentials or access. Verify the backend API key, project/model access, and account permissions.',
      unavailable: 'IBM watsonx.ai is temporarily unavailable.',
      usage_limit: 'The AI assistant has reached a provider usage limit. Please try again later.',
      invalid_request: 'The AI assistant request or provider configuration is invalid.',
      cancelled: 'The assistant request was cancelled.',
    };
    const invalidRequest = error.status === 'invalid_request';
    return res.status(invalidRequest ? 400 : 503).json({
      code: invalidRequest
        ? 'AI_ASSISTANT_INVALID_REQUEST'
        : `AI_ASSISTANT_${error.status.toUpperCase()}`,
      message: messages[error.status] ?? messages.unavailable,
    });
  }
  return next(error);
}

export function getStatus(_req, res) {
  const integration = getAssistantStatus();
  const message = integration.available
    ? null
    : integration.status === 'not_configured'
      ? 'Gemini is not configured and the watsonx.ai fallback is unavailable.'
      : integration.status === 'misconfigured'
        ? 'Gemini configuration is invalid and the watsonx.ai fallback is unavailable.'
        : null;
  return res.status(200).json({ data: { ...integration, message } });
}

export async function postChat(req, res, next) {
  const controller = new AbortController();
  const abortOnDisconnect = () => {
    if (!res.writableEnded) controller.abort();
  };
  req.once('aborted', abortOnDisconnect);
  res.once('close', abortOnDisconnect);

  try {
    const result = await answerAssistantQuestion({
      businessId: req.businessId,
      ...req.assistantInput,
      requestId: randomUUID(),
      signal: controller.signal,
    });
    if (!result) {
      return res.status(404).json({ message: 'Business not found.' });
    }
    if (result.status !== 'answered') {
      const message = result.status === 'misconfigured'
        ? 'Gemini configuration is invalid and the watsonx.ai fallback is unavailable.'
        : 'Gemini and watsonx.ai are not configured for this application.';
      return res.status(503).json({
        code: `AI_ASSISTANT_${result.status.toUpperCase()}`,
        message,
      });
    }
    return res.status(200).json({ data: result });
  } catch (error) {
    return sendIntegrationError(error, res, next);
  } finally {
    req.removeListener('aborted', abortOnDisconnect);
    res.removeListener('close', abortOnDisconnect);
  }
}
