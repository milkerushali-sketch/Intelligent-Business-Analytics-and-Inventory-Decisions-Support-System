import { env } from '../config/env.js';
import {
  answerBusinessQuestion,
  buildBusinessAssistantMessages,
  getWatsonxStatus,
  WatsonxIntegrationError,
} from './watsonx.service.js';

const OPENAI_REQUEST_TIMEOUT_MS = 15000;
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

export class AssistantProviderError extends Error {
  constructor(status = 'unavailable', details = {}) {
    super('The AI assistant is temporarily unavailable.');
    this.name = 'AssistantProviderError';
    this.status = status;
    this.httpStatus = details.httpStatus ?? null;
    this.providerCode = details.providerCode ?? null;
    this.retryAfter = details.retryAfter ?? null;
  }
}

export function getOpenAIStatus() {
  const configuredSettings = [env.openaiApiKey, env.openaiModel].filter(Boolean).length;
  if (configuredSettings === 0) return 'not_configured';
  if (configuredSettings !== 2) return 'misconfigured';
  return 'available';
}

function timeoutSignal(parentSignal) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error('Provider request timed out.')),
    OPENAI_REQUEST_TIMEOUT_MS,
  );
  const abortFromParent = () => controller.abort(parentSignal.reason);
  if (parentSignal?.aborted) abortFromParent();
  parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timeout);
      parentSignal?.removeEventListener('abort', abortFromParent);
    },
  };
}

function retryAfterValue(response) {
  const value = response.headers.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

async function openAIErrorDetails(response) {
  try {
    const payload = await response.clone().json();
    const providerCode = payload.error?.code ?? payload.error?.type;
    const errorText = `${providerCode ?? ''} ${payload.error?.message ?? ''}`;
    const usageLimit = /quota|billing|usage.?limit|insufficient.?quota|resource.?exhausted|account.?limit|hard.?limit/i
      .test(errorText);
    return {
      providerCode: typeof providerCode === 'string'
        ? (usageLimit ? 'usage_limit' : providerCode.slice(0, 100))
        : (usageLimit ? 'usage_limit' : null),
    };
  } catch {
    return { providerCode: null };
  }
}

export async function answerWithOpenAI({
  question,
  history,
  context,
  signal,
}) {
  if (getOpenAIStatus() !== 'available') {
    throw new AssistantProviderError('not_configured');
  }
  if (signal?.aborted) throw new AssistantProviderError('cancelled');

  const request = timeoutSignal(signal);
  try {
    const response = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.openaiModel,
        messages: buildBusinessAssistantMessages({ question, history, context }),
        max_completion_tokens: 500,
      }),
      signal: request.signal,
    });

    if (!response.ok) {
      const { providerCode } = await openAIErrorDetails(response);
      throw new AssistantProviderError(
        response.status === 401 || response.status === 403
          ? 'misconfigured'
          : providerCode === 'usage_limit'
            ? 'usage_limit'
            : response.status === 400 || response.status === 404 || response.status === 422
              ? 'invalid_request'
              : 'unavailable',
        {
          httpStatus: response.status,
          providerCode,
          retryAfter: retryAfterValue(response),
        },
      );
    }

    const payload = await response.json();
    const answer = payload.choices?.[0]?.message?.content?.trim();
    if (typeof answer !== 'string' || answer.length === 0) {
      throw new AssistantProviderError('unavailable');
    }
    return answer.slice(0, 4000);
  } catch (error) {
    if (error instanceof AssistantProviderError) throw error;
    if (signal?.aborted) throw new AssistantProviderError('cancelled');
    throw new AssistantProviderError('unavailable');
  } finally {
    request.dispose();
  }
}

export function createAssistantProviderManager({
  getPrimaryStatus = getWatsonxStatus,
  getFallbackStatus = getOpenAIStatus,
  callPrimary = answerBusinessQuestion,
  callFallback = answerWithOpenAI,
  logger = console,
} = {}) {
  return async function answerWithProvider(input, { requestId, signal } = {}) {
    const primaryStatus = getPrimaryStatus();
    if (signal?.aborted) throw new AssistantProviderError('cancelled');

    let primaryError = null;
    if (primaryStatus === 'available') {
      try {
        const answer = await callPrimary({ ...input, signal });
        return { answer, provider: 'watsonx', fallbackUsed: false };
      } catch (error) {
        if (signal?.aborted || error.status === 'cancelled') {
          throw new AssistantProviderError('cancelled');
        }
        if (!(error instanceof WatsonxIntegrationError)) throw error;
        primaryError = error;
      }
    } else {
      primaryError = new WatsonxIntegrationError(primaryStatus);
    }

    logger.warn('AI provider attempt failed', {
      requestId,
      provider: 'watsonx',
      status: primaryError.status,
      httpStatus: primaryError.httpStatus,
      providerCode: primaryError.providerCode,
      retryAfterMs: primaryError.retryAfter,
      retryable: primaryError.retryable,
    });

    if (signal?.aborted) throw new AssistantProviderError('cancelled');
    if (getFallbackStatus() !== 'available') throw primaryError;

    try {
      const answer = await callFallback({ ...input, signal });
      return { answer, provider: 'openai', fallbackUsed: true };
    } catch (fallbackError) {
      if (signal?.aborted || fallbackError.status === 'cancelled') {
        throw new AssistantProviderError('cancelled');
      }
      logger.warn('AI provider attempt failed', {
        requestId,
        provider: 'openai',
        status: fallbackError.status ?? 'unavailable',
        httpStatus: fallbackError.httpStatus ?? null,
        providerCode: fallbackError.providerCode ?? null,
        retryAfterMs: fallbackError.retryAfter ?? null,
        retryable: false,
      });
      const safeStatus = [
        'invalid_request',
        'misconfigured',
        'not_configured',
        'usage_limit',
      ].includes(fallbackError.status)
        ? fallbackError.status
        : 'unavailable';
      throw new AssistantProviderError(safeStatus);
    }
  };
}

export const answerWithAssistantProvider = createAssistantProviderManager();
