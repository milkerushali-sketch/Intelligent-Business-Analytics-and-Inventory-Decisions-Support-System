import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import {
  answerBusinessQuestion,
  buildBusinessAssistantMessages,
  getWatsonxStatus,
  WatsonxIntegrationError,
} from './watsonx.service.js';

const GEMINI_REQUEST_TIMEOUT_MS = 20000;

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

export function getGeminiStatus() {
  if (!env.geminiApiKey?.trim()) return 'not_configured';
  if (!env.geminiModel?.trim()) return 'misconfigured';
  return 'available';
}

function timeoutSignal(parentSignal) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error('Provider request timed out.')),
    GEMINI_REQUEST_TIMEOUT_MS,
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

function retryAfterValue(headers) {
  const value = headers?.get?.('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function geminiErrorDetails(error) {
  const payload = error?.error;
  const inner = payload?.error ?? payload;
  const rawCode = inner?.status ?? inner?.code ?? error?.code;
  const message = inner?.message ?? error?.message ?? '';
  const errorText = `${rawCode ?? ''} ${message} ${error?.body ?? ''}`;
  const usageLimit = /quota|billing|usage.?limit|insufficient.?quota|resource.?exhausted|account.?limit|hard.?limit/i
    .test(errorText);
  const invalidApiKey = /api.?key.?invalid|api key not valid|invalid api key/i
    .test(errorText);
  const providerCode = typeof rawCode === 'string'
    ? (usageLimit ? 'usage_limit' : rawCode.slice(0, 100))
    : (usageLimit ? 'usage_limit' : null);
  return {
    httpStatus: error?.status ?? error?.statusCode ?? null,
    providerCode,
    invalidApiKey,
    retryAfter: retryAfterValue(error?.headers),
  };
}

function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const modelSteps = Array.isArray(interaction?.steps)
    ? interaction.steps.filter((step) => step?.type === 'model_output')
    : [];
  const lastModelStep = modelSteps.at(-1);
  if (!Array.isArray(lastModelStep?.content)) return '';
  return lastModelStep.content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
}

export async function answerWithGemini({
  question,
  history,
  context,
  signal,
}) {
  if (getGeminiStatus() !== 'available') {
    throw new AssistantProviderError('not_configured');
  }
  if (signal?.aborted) throw new AssistantProviderError('cancelled');

  const messages = buildBusinessAssistantMessages({ question, history, context });
  const systemMessage = messages.find((message) => message.role === 'system');
  const inputSteps = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      type: message.role === 'assistant' ? 'model_output' : 'user_input',
      content: [{ type: 'text', text: message.content }],
    }));

  const generationConfig = {
    max_output_tokens: 1024,
    ...(env.geminiModel.startsWith('gemini-3') || env.geminiModel.startsWith('gemini-4')
      ? { thinking_level: 'low' }
      : {}),
  };

  const request = timeoutSignal(signal);
  try {
    const client = new GoogleGenAI({ apiKey: env.geminiApiKey });
    const interaction = await client.interactions.create(
      {
        model: env.geminiModel,
        system_instruction: systemMessage?.content,
        input: inputSteps,
        store: false,
        generation_config: generationConfig,
      },
      {
        maxRetries: 0,
        signal: request.signal,
      },
    );

    const answer = extractInteractionText(interaction);
    if (typeof answer !== 'string' || answer.length === 0) {
      throw new AssistantProviderError('unavailable');
    }
    return answer.slice(0, 4000);
  } catch (error) {
    if (error instanceof AssistantProviderError) throw error;
    if (signal?.aborted) throw new AssistantProviderError('cancelled');

    const {
      httpStatus,
      providerCode,
      invalidApiKey,
      retryAfter,
    } = geminiErrorDetails(error);

    if (httpStatus !== null) {
      throw new AssistantProviderError(
        httpStatus === 401 || httpStatus === 403 || invalidApiKey
          ? 'misconfigured'
          : providerCode === 'usage_limit'
            ? 'usage_limit'
            : httpStatus === 400 || httpStatus === 404 || httpStatus === 422
              ? 'invalid_request'
              : 'unavailable',
        {
          httpStatus,
          providerCode,
          retryAfter,
        },
      );
    }

    throw new AssistantProviderError('unavailable');
  } finally {
    request.dispose();
  }
}

export function createAssistantProviderManager({
  getPrimaryStatus = getWatsonxStatus,
  getFallbackStatus = getGeminiStatus,
  callPrimary = answerBusinessQuestion,
  callFallback = answerWithGemini,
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
      return { answer, provider: 'gemini', fallbackUsed: true };
    } catch (fallbackError) {
      if (signal?.aborted || fallbackError.status === 'cancelled') {
        throw new AssistantProviderError('cancelled');
      }
      logger.warn('AI provider attempt failed', {
        requestId,
        provider: 'gemini',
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
