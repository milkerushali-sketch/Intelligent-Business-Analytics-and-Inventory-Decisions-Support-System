import { env } from '../config/env.js';
import {
  generateGeminiText,
  getGeminiStatus,
} from '../services/ai-provider.service.js';

const startedAt = Date.now();
const apiKeyConfigured = Boolean(env.geminiApiKey?.trim());

if (getGeminiStatus() !== 'available') {
  console.error(JSON.stringify({
    outcome: 'failure',
    model: env.geminiModel,
    apiKeyConfigured,
    status: getGeminiStatus(),
    message: 'GEMINI_API_KEY and a Gemini model must be configured in the backend environment.',
  }));
  process.exitCode = 1;
} else {
  try {
    const response = await generateGeminiText({
      input: 'Reply with a short confirmation that Gemini text generation works.',
      generationConfig: {
        max_output_tokens: 32,
        ...(env.geminiModel.startsWith('gemini-3')
        || env.geminiModel.startsWith('gemini-4')
          ? { thinking_level: 'low' }
          : {}),
      },
    });

    console.log(JSON.stringify({
      outcome: 'success',
      apiKeyConfigured,
      model: env.geminiModel,
      elapsedMs: Date.now() - startedAt,
      response,
    }));
  } catch (error) {
    console.error(JSON.stringify({
      outcome: 'failure',
      apiKeyConfigured,
      model: env.geminiModel,
      elapsedMs: Date.now() - startedAt,
      status: error.status ?? 'unavailable',
      failureType: error.failureType ?? 'unknown',
      httpStatus: error.httpStatus ?? null,
      providerCode: error.providerCode ?? null,
      exceptionName: error.exceptionName ?? error.name ?? null,
      causeName: error.cause?.name ?? null,
      networkCode: error.networkCode ?? error.cause?.cause?.code ?? null,
      retryable: error.retryable ?? false,
      diagnostic: error.diagnostic ?? 'No safe diagnostic was available.',
    }));
    process.exitCode = 1;
  }
}
