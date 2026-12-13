import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AssistantProviderError,
  answerWithGemini,
  createAssistantProviderManager,
  getGeminiStatus,
} from '../src/services/ai-provider.service.js';
import {
  answerBusinessQuestion,
  getWatsonxStatus,
  WatsonxIntegrationError,
} from '../src/services/watsonx.service.js';
import { env } from '../src/config/env.js';
import { getAssistantStatus } from '../src/services/assistant.service.js';

function providerError(status, details = {}) {
  return new WatsonxIntegrationError(status, details);
}

function managerFor({
  primaryStatus = 'available',
  fallbackStatus = 'available',
  callPrimary = async () => 'IBM answer',
  callFallback = async () => 'Gemini answer',
  warnings = [],
} = {}) {
  return createAssistantProviderManager({
    getPrimaryStatus: () => primaryStatus,
    getFallbackStatus: () => fallbackStatus,
    callPrimary,
    callFallback,
    logger: { warn: (...args) => warnings.push(args) },
  });
}

const input = {
  question: 'Which products need attention?',
  history: [{ role: 'user', content: 'Show stock.' }],
  context: { inventory: { products: [] } },
};

test('IBM success returns normalized response and does not call Gemini', async () => {
  let fallbackCalls = 0;
  const answer = managerFor({
    callFallback: async () => {
      fallbackCalls += 1;
      return 'unexpected';
    },
  });

  assert.deepEqual(await answer(input), {
    answer: 'IBM answer',
    provider: 'watsonx',
    fallbackUsed: false,
  });
  assert.equal(fallbackCalls, 0);
});

for (const [label, failure] of [
  ['temporary 429', providerError('unavailable', {
    httpStatus: 429,
    retryable: true,
    retryAfter: 1000,
  })],
  ['temporary 503', providerError('unavailable', {
    httpStatus: 503,
    retryable: true,
  })],
  ['timeout', providerError('unavailable', { retryable: true })],
]) {
  test(`IBM ${label} invokes Gemini fallback`, async () => {
    let fallbackCalls = 0;
    const answer = managerFor({
      callPrimary: async () => { throw failure; },
      callFallback: async () => {
        fallbackCalls += 1;
        return 'Gemini answer';
      },
    });

    assert.deepEqual(await answer(input), {
      answer: 'Gemini answer',
      provider: 'gemini',
      fallbackUsed: true,
    });
    assert.equal(fallbackCalls, 1);
  });
}

for (const [label, failure] of [
  ['incomplete configuration', providerError('misconfigured')],
  ['rejected credentials', providerError('credentials_rejected', { httpStatus: 401 })],
  ['invalid provider request', providerError('invalid_request', { httpStatus: 400 })],
  ['usage limit', providerError('usage_limit', { httpStatus: 429 })],
]) {
  test(`IBM ${label} invokes Gemini fallback`, async () => {
    let fallbackCalls = 0;
    const answer = managerFor({
      callPrimary: async () => { throw failure; },
      callFallback: async () => {
        fallbackCalls += 1;
        return 'Gemini answer';
      },
    });

    assert.deepEqual(await answer(input), {
      answer: 'Gemini answer',
      provider: 'gemini',
      fallbackUsed: true,
    });
    assert.equal(fallbackCalls, 1);
  });
}

test('user cancellation never invokes Gemini fallback', async () => {
  let fallbackCalls = 0;
  const cancelled = managerFor({
    callPrimary: async () => {
      throw providerError('cancelled');
    },
    callFallback: async () => { fallbackCalls += 1; },
  });

  await assert.rejects(cancelled(input), { status: 'cancelled' });
  assert.equal(fallbackCalls, 0);
});

test('both provider failures return a safe error and log no prompt data', async () => {
  const warnings = [];
  const answer = managerFor({
    callPrimary: async () => {
      throw providerError('unavailable', {
        httpStatus: 503,
        retryable: true,
        providerCode: 'busy',
      });
    },
    callFallback: async () => {
      throw new AssistantProviderError('unavailable', {
        httpStatus: 500,
        providerCode: 'server_error',
      });
    },
    warnings,
  });

  await assert.rejects(answer(input, { requestId: 'safe-correlation-id' }), {
    status: 'unavailable',
    message: 'The AI assistant is temporarily unavailable.',
  });
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every(([, metadata]) => (
    metadata.requestId === 'safe-correlation-id'
    && !Object.hasOwn(metadata, 'prompt')
    && !Object.hasOwn(metadata, 'businessData')
  )));
});

test('fallback configuration and request errors remain classified', async () => {
  for (const status of ['misconfigured', 'invalid_request', 'usage_limit']) {
    const answer = managerFor({
      callPrimary: async () => {
        throw providerError('unavailable', {
          httpStatus: 503,
          retryable: true,
        });
      },
      callFallback: async () => {
        throw new AssistantProviderError(status);
      },
    });

    await assert.rejects(answer(input), { status });
  }
});

test('missing Gemini configuration leaves IBM primary available', async () => {
  let primaryCalls = 0;
  const answer = managerFor({
    fallbackStatus: 'not_configured',
    callPrimary: async () => {
      primaryCalls += 1;
      throw providerError('unavailable', {
        httpStatus: 503,
        retryable: true,
      });
    },
  });

  await assert.rejects(answer(input), { status: 'unavailable' });
  assert.equal(primaryCalls, 1);
});

test('missing IBM configuration uses configured Gemini fallback', async () => {
  let primaryCalls = 0;
  let fallbackCalls = 0;
  const answer = managerFor({
    primaryStatus: 'not_configured',
    callPrimary: async () => { primaryCalls += 1; },
    callFallback: async () => {
      fallbackCalls += 1;
      return 'Gemini answer';
    },
  });

  assert.deepEqual(await answer(input), {
    answer: 'Gemini answer',
    provider: 'gemini',
    fallbackUsed: true,
  });
  assert.equal(primaryCalls, 0);
  assert.equal(fallbackCalls, 1);
});

test('partially configured IBM also uses configured Gemini fallback', async () => {
  const answer = managerFor({
    primaryStatus: 'misconfigured',
    callPrimary: async () => assert.fail('IBM should not be called'),
    callFallback: async () => 'Gemini answer',
  });

  assert.deepEqual(await answer(input), {
    answer: 'Gemini answer',
    provider: 'gemini',
    fallbackUsed: true,
  });
});

test('missing IBM and Gemini configurations do not call either provider', async () => {
  let primaryCalls = 0;
  let fallbackCalls = 0;
  const answer = managerFor({
    primaryStatus: 'not_configured',
    fallbackStatus: 'not_configured',
    callPrimary: async () => { primaryCalls += 1; },
    callFallback: async () => { fallbackCalls += 1; },
  });

  await assert.rejects(answer(input), { status: 'not_configured' });
  assert.equal(primaryCalls, 0);
  assert.equal(fallbackCalls, 0);
});

test('provider configuration statuses distinguish missing and partial settings', () => {
  const saved = {
    watsonxApiUrl: env.watsonxApiUrl,
    watsonxApiKey: env.watsonxApiKey,
    watsonxProjectId: env.watsonxProjectId,
    watsonxModelId: env.watsonxModelId,
    geminiApiKey: env.geminiApiKey,
    geminiModel: env.geminiModel,
  };
  try {
    env.watsonxApiUrl = '';
    env.watsonxApiKey = '';
    env.watsonxProjectId = '';
    env.watsonxModelId = '';
    env.geminiApiKey = '';
    env.geminiModel = '';
    assert.equal(getWatsonxStatus(), 'not_configured');
    assert.equal(getGeminiStatus(), 'not_configured');
    assert.equal(getAssistantStatus().available, false);

    env.watsonxApiKey = 'test-key';
    env.geminiApiKey = 'test-key';
    assert.equal(getWatsonxStatus(), 'misconfigured');
    assert.equal(getGeminiStatus(), 'misconfigured');

    env.geminiModel = 'gemini-3.8-flash';
    const fallbackOnlyStatus = getAssistantStatus();
    assert.equal(fallbackOnlyStatus.available, true);
    assert.equal(fallbackOnlyStatus.primaryAvailable, false);
    assert.equal(fallbackOnlyStatus.fallbackConfigured, true);
  } finally {
    env.watsonxApiUrl = saved.watsonxApiUrl;
    env.watsonxApiKey = saved.watsonxApiKey;
    env.watsonxProjectId = saved.watsonxProjectId;
    env.watsonxModelId = saved.watsonxModelId;
    env.geminiApiKey = saved.geminiApiKey;
    env.geminiModel = saved.geminiModel;
  }
});

test('Gemini integration sends configured model and authorized conversation context', async () => {
  const saved = {
    apiKey: env.geminiApiKey,
    model: env.geminiModel,
    fetch: globalThis.fetch,
  };
  let requestUrl;
  let apiKeyHeader;
  let requestBody;
  try {
    env.geminiApiKey = 'mock-gemini-key';
    env.geminiModel = 'gemini-3.8-flash';
    globalThis.fetch = async (req, init) => {
      const request = req instanceof Request ? req : new Request(req, init);
      requestUrl = request.url;
      apiKeyHeader = request.headers.get('x-goog-api-key');
      requestBody = JSON.parse(await request.text());
      return new Response(JSON.stringify({
        id: 'interaction-test-1',
        status: 'completed',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: 'Mocked Gemini response' }],
          },
        ],
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    assert.equal(await answerWithGemini(input), 'Mocked Gemini response');
    assert.match(requestUrl, /\/v1(?:beta)?\/interactions$/);
    assert.equal(apiKeyHeader, 'mock-gemini-key');
    assert.equal(requestBody.model, 'gemini-3.8-flash');
    assert.equal(requestBody.store, false);
    assert.equal(requestBody.generation_config.thinking_level, 'low');
    assert.ok(requestBody.system_instruction.includes('BUSINESS DATA'));
    assert.ok(requestBody.input.some((step) => (
      step.type === 'user_input'
      && step.content.some((part) => part.text.includes(JSON.stringify(input.context)))
    )));
    assert.ok(requestBody.input.some((step) => (
      step.type === 'user_input'
      && step.content.some((part) => part.text.includes(input.question))
    )));
    assert.ok(requestBody.input.some((step) => (
      step.type === 'user_input'
      && step.content.some((part) => part.text.includes(input.history[0].content))
    )));
  } finally {
    env.geminiApiKey = saved.apiKey;
    env.geminiModel = saved.model;
    globalThis.fetch = saved.fetch;
  }
});

test('Gemini error responses map to classified AssistantProviderError statuses', async () => {
  const saved = {
    apiKey: env.geminiApiKey,
    model: env.geminiModel,
    fetch: globalThis.fetch,
  };
  try {
    env.geminiApiKey = 'mock-gemini-key';
    env.geminiModel = 'gemini-3.8-flash';

    for (const [statusCode, payload, expectedStatus] of [
      [401, { error: { code: 401, status: 'UNAUTHENTICATED', message: 'Invalid key' } }, 'misconfigured'],
      [429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }, 'usage_limit'],
      [400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Bad model' } }, 'invalid_request'],
      [503, { error: { code: 503, status: 'UNAVAILABLE', message: 'Busy' } }, 'unavailable'],
    ]) {
      globalThis.fetch = async () => new Response(JSON.stringify(payload), {
        status: statusCode,
        headers: { 'content-type': 'application/json' },
      });

      await assert.rejects(answerWithGemini(input), { status: expectedStatus });
    }
  } finally {
    env.geminiApiKey = saved.apiKey;
    env.geminiModel = saved.model;
    globalThis.fetch = saved.fetch;
  }
});

test('conversation history and business context are passed to both providers', async () => {
  let fallbackInput;
  const answer = managerFor({
    callPrimary: async () => {
      throw providerError('unavailable', { retryable: true });
    },
    callFallback: async (received) => {
      fallbackInput = received;
      return 'Gemini answer';
    },
  });

  await answer(input);
  assert.deepEqual(fallbackInput.question, input.question);
  assert.deepEqual(fallbackInput.history, input.history);
  assert.deepEqual(fallbackInput.context, input.context);
});

async function withWatsonxFetch(mockFetch, run) {
  const saved = {
    apiUrl: env.watsonxApiUrl,
    apiKey: env.watsonxApiKey,
    projectId: env.watsonxProjectId,
    modelId: env.watsonxModelId,
    fetch: globalThis.fetch,
  };
  env.watsonxApiUrl = 'https://watsonx.example.test';
  env.watsonxApiKey = 'test-key';
  env.watsonxProjectId = 'test-project';
  env.watsonxModelId = 'test-model';
  globalThis.fetch = mockFetch;
  try {
    await run();
  } finally {
    env.watsonxApiUrl = saved.apiUrl;
    env.watsonxApiKey = saved.apiKey;
    env.watsonxProjectId = saved.projectId;
    env.watsonxModelId = saved.modelId;
    globalThis.fetch = saved.fetch;
  }
}

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), { status, headers });
}

test('watsonx temporary HTTP failures are marked retryable with Retry-After', async () => {
  await withWatsonxFetch(async (url) => {
    if (String(url).includes('identity/token')) {
      return jsonResponse({ access_token: 'test-token' });
    }
    return jsonResponse(
      { errors: [{ code: 'rate_limit_exceeded' }] },
      429,
      { 'retry-after': '2' },
    );
  }, async () => {
    await assert.rejects(
      answerBusinessQuestion(input),
      (error) => error.retryable
        && error.httpStatus === 429
        && error.retryAfter === 2000,
    );
  });
});

test('watsonx service errors and connection timeouts are retryable', async () => {
  await withWatsonxFetch(async (url) => {
    if (String(url).includes('identity/token')) {
      return jsonResponse({ access_token: 'test-token' });
    }
    return jsonResponse({ errors: [{ code: 'service_unavailable' }] }, 503);
  }, async () => {
    await assert.rejects(
      answerBusinessQuestion(input),
      (error) => error.retryable && error.httpStatus === 503,
    );
  });

  await withWatsonxFetch(async () => {
    throw new TypeError('network failure');
  }, async () => {
    await assert.rejects(
      answerBusinessQuestion(input),
      (error) => error.retryable,
    );
  });

  await withWatsonxFetch(async () => {
    const error = new Error('timeout');
    error.name = 'AbortError';
    throw error;
  }, async () => {
    await assert.rejects(
      answerBusinessQuestion(input),
      (error) => error.retryable,
    );
  });
});

test('watsonx credentials and usage-limit failures are not retryable', async () => {
  await withWatsonxFetch(async (url) => (
    String(url).includes('identity/token')
      ? jsonResponse({ error: 'invalid credentials' }, 401)
      : jsonResponse({})
  ), async () => {
    await assert.rejects(
      answerBusinessQuestion(input),
      (error) => error.status === 'credentials_rejected' && !error.retryable,
    );
  });

  await withWatsonxFetch(async (url) => {
    if (String(url).includes('identity/token')) {
      return jsonResponse({ access_token: 'test-token' });
    }
    return jsonResponse(
      { errors: [{ code: 'usage_limit_exceeded' }] },
      429,
    );
  }, async () => {
    await assert.rejects(
      answerBusinessQuestion(input),
      (error) => error.status === 'usage_limit' && !error.retryable,
    );
  });
});
