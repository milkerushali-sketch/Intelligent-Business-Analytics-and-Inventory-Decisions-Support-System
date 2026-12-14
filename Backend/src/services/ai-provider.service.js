import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import {
  answerBusinessQuestion,
  buildBusinessAssistantMessages,
  getWatsonxStatus,
  WatsonxIntegrationError,
} from './watsonx.service.js';

const GEMINI_REQUEST_TIMEOUT_MS = 90000;

export class AssistantProviderError extends Error {
  constructor(status = 'unavailable', details = {}) {
    super('The AI assistant is temporarily unavailable.', {
      cause: details.cause,
    });
    this.name = 'AssistantProviderError';
    this.status = status;
    this.httpStatus = details.httpStatus ?? null;
    this.providerCode = details.providerCode ?? null;
    this.retryAfter = details.retryAfter ?? null;
    this.failureType = details.failureType ?? 'unknown';
    this.retryable = details.retryable ?? false;
    this.exceptionName = details.exceptionName ?? details.cause?.name ?? null;
    this.networkCode = details.networkCode ?? details.cause?.code ?? null;
    this.diagnostic = details.diagnostic ?? null;
    this.fallbackError = details.fallbackError;
  }
}

export function getGeminiStatus() {
  if (!env.geminiApiKey?.trim()) return 'not_configured';
  if (!env.geminiModel?.trim()) return 'misconfigured';
  return 'available';
}

export function createGeminiClient() {
  return new GoogleGenAI({ apiKey: env.geminiApiKey });
}

function timeoutSignal(parentSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(
    () => {
      timedOut = true;
      controller.abort(new Error('Gemini provider request timed out.'));
    },
    GEMINI_REQUEST_TIMEOUT_MS,
  );
  const abortFromParent = () => controller.abort(parentSignal.reason);
  if (parentSignal?.aborted) abortFromParent();
  parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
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

function responseErrorPayload(error) {
  if (error?.error && typeof error.error === 'object') {
    return error.error.error ?? error.error;
  }
  if (typeof error?.body === 'string') {
    try {
      const body = JSON.parse(error.body);
      return body.error?.error ?? body.error ?? body;
    } catch {
      return null;
    }
  }
  return null;
}

function safeDiagnostic(error) {
  let message = typeof error?.message === 'string'
    ? error.message
    : 'Gemini request failed without an error message.';
  if (env.geminiApiKey) message = message.replaceAll(env.geminiApiKey, '[REDACTED]');
  return message
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/(x-goog-api-key|authorization)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[PROVIDER_URL]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 240);
}

function geminiErrorDetails(error) {
  const payload = responseErrorPayload(error);
  const providerCodeValue = payload?.status
    ?? payload?.code
    ?? error?.code
    ?? null;
  const providerCode = typeof providerCodeValue === 'string'
    ? providerCodeValue.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 100) || null
    : null;
  const message = payload?.message ?? error?.message ?? '';
  const errorText = `${providerCode ?? ''} ${message}`;
  const httpStatusValue = error?.status
    ?? error?.statusCode
    ?? error?.rawResponse?.status
    ?? error?.response?.status;
  const httpStatus = Number.isInteger(httpStatusValue) ? httpStatusValue : null;
  let networkCode = null;
  for (let cause = error, depth = 0; cause && !networkCode && depth < 5; depth += 1) {
    if (typeof cause.code === 'string') networkCode = cause.code.slice(0, 100);
    cause = cause.cause;
  }
  const timeout = /timeout|timed out|aborted/i
    .test(`${error?.name ?? ''} ${errorText}`);
  const networkFailure = /connection|network|dns|socket|fetch/i
    .test(`${error?.name ?? ''} ${networkCode ?? ''}`);
  const authenticationFailure = httpStatus === 401
    || /unauthenticated|invalid.?api.?key|api key not valid|invalid api key/i
      .test(errorText);
  const permissionFailure = httpStatus === 403
    || /permission.?denied|forbidden|access.?denied/i.test(errorText);
  const quotaFailure = /quota|billing|usage.?limit|insufficient.?quota|resource.?exhausted|account.?limit|hard.?limit|requests per day|daily.{0,30}limit|free tier/i
    .test(errorText);
  const unsupportedModel = /MODEL_(?:NOT_FOUND|UNSUPPORTED)|model.{0,30}(not found|unsupported|not available)|(?:not found|unsupported).{0,30}model/i
    .test(errorText);
  const invalidRequest = httpStatus === 400
    || httpStatus === 404
    || httpStatus === 422;
  const failureType = timeout
    ? 'timeout'
    : authenticationFailure
      ? 'authentication'
      : permissionFailure
        ? 'permission'
        : quotaFailure
          ? 'quota'
          : unsupportedModel
            ? 'unsupported_model'
            : networkFailure && httpStatus === null
              ? 'network'
              : invalidRequest
                ? 'invalid_request'
                : httpStatus !== null && httpStatus >= 500
                  ? 'provider_server'
                  : httpStatus === 429
                    ? 'rate_limit'
                    : 'unknown';
  const retryable = failureType === 'timeout'
    || failureType === 'network'
    || failureType === 'provider_server'
    || failureType === 'rate_limit';
  return {
    status: authenticationFailure || permissionFailure
      ? 'misconfigured'
      : quotaFailure
        ? 'usage_limit'
        : unsupportedModel || invalidRequest
          ? 'invalid_request'
          : 'unavailable',
    failureType,
    httpStatus,
    providerCode,
    retryAfter: retryAfterValue(error?.headers),
    retryable,
    exceptionName: error?.name ?? 'Error',
    networkCode,
    diagnostic: safeDiagnostic(error),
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

export async function generateGeminiText({
  input,
  systemInstruction,
  generationConfig,
  signal,
}) {
  const status = getGeminiStatus();
  if (status !== 'available') {
    throw new AssistantProviderError(status, {
      failureType: status,
    });
  }
  if (signal?.aborted) throw new AssistantProviderError('cancelled');

  const request = timeoutSignal(signal);
  try {
    const interaction = await createGeminiClient().interactions.create(
      {
        model: env.geminiModel,
        ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
        input,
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
      throw new AssistantProviderError('unavailable', {
        failureType: 'empty_response',
        diagnostic: 'Gemini returned no text output.',
        retryable: true,
      });
    }
    return answer.slice(0, 4000);
  } catch (error) {
    if (error instanceof AssistantProviderError) throw error;
    if (signal?.aborted) {
      throw new AssistantProviderError('cancelled', {
        cause: error,
        exceptionName: error?.name,
        diagnostic: safeDiagnostic(error),
      });
    }
    const details = geminiErrorDetails(error);
    throw new AssistantProviderError(details.status, {
      ...details,
      cause: error,
      failureType: request.didTimeout() ? 'timeout' : details.failureType,
      retryable: request.didTimeout() || details.retryable,
      diagnostic: request.didTimeout()
        ? 'Gemini request exceeded the configured timeout.'
        : details.diagnostic,
    });
  } finally {
    request.dispose();
  }
}

export async function answerWithGemini({
  question,
  history,
  context,
  signal,
}) {
  const status = getGeminiStatus();
  if (status !== 'available') {
    throw new AssistantProviderError(status, { failureType: status });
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

  return generateGeminiText({
    input: inputSteps,
    systemInstruction: systemMessage?.content,
    generationConfig,
    signal,
  });
}

export function createAssistantProviderManager({
  getPrimaryStatus = getGeminiStatus,
  getFallbackStatus = getWatsonxStatus,
  callPrimary = answerWithGemini,
  callFallback = answerBusinessQuestion,
  logger = console,
} = {}) {
  return async function answerWithProvider(input, { requestId, signal } = {}) {
    const primaryStatus = getPrimaryStatus();
    if (signal?.aborted) throw new AssistantProviderError('cancelled');

    let primaryError;
    if (primaryStatus === 'available') {
      try {
        const answer = await callPrimary({ ...input, signal });
        return { answer, provider: 'gemini', fallbackUsed: false };
      } catch (error) {
        if (signal?.aborted || error?.status === 'cancelled') {
          throw new AssistantProviderError('cancelled');
        }
        if (!(error instanceof AssistantProviderError)) throw error;
        primaryError = error;
      }
    } else {
      primaryError = new AssistantProviderError(primaryStatus, {
        failureType: primaryStatus,
      });
    }

    logger.warn('AI provider attempt failed', {
      requestId,
      provider: 'gemini',
      status: primaryError.status,
      httpStatus: primaryError.httpStatus,
      providerCode: primaryError.providerCode,
      retryAfterMs: primaryError.retryAfter,
      retryable: primaryError.retryable,
      failureType: primaryError.failureType,
      exceptionName: primaryError.exceptionName,
      networkCode: primaryError.networkCode,
      diagnostic: primaryError.diagnostic,
      model: env.geminiModel,
    });

    if (signal?.aborted) throw new AssistantProviderError('cancelled');
    const fallbackStatus = getFallbackStatus();
    if (fallbackStatus !== 'available') throw primaryError;

    try {
      const answer = await callFallback({ ...input, signal });
      return { answer, provider: 'watsonx', fallbackUsed: true };
    } catch (fallbackError) {
      if (signal?.aborted || fallbackError?.status === 'cancelled') {
        throw new AssistantProviderError('cancelled');
      }
      if (!(fallbackError instanceof WatsonxIntegrationError)) throw fallbackError;
      logger.warn('AI provider attempt failed', {
        requestId,
        provider: 'watsonx',
        status: fallbackError.status ?? 'unavailable',
        httpStatus: fallbackError.httpStatus ?? null,
        providerCode: fallbackError.providerCode ?? null,
        retryAfterMs: fallbackError.retryAfter ?? null,
        retryable: fallbackError.retryable ?? false,
        failureType: fallbackError.failureType ?? 'unknown',
        exceptionName: fallbackError.exceptionName ?? null,
        networkCode: fallbackError.networkCode ?? null,
        diagnostic: fallbackError.diagnostic ?? null,
      });
      throw new AssistantProviderError(primaryError.status, {
        cause: primaryError,
        fallbackError,
        httpStatus: primaryError.httpStatus,
        providerCode: primaryError.providerCode,
        retryAfter: primaryError.retryAfter,
        failureType: primaryError.failureType,
        retryable: primaryError.retryable,
        exceptionName: primaryError.exceptionName,
        networkCode: primaryError.networkCode,
        diagnostic: primaryError.diagnostic,
      });
    }
  };
}

export const answerWithAssistantProvider = createAssistantProviderManager();
