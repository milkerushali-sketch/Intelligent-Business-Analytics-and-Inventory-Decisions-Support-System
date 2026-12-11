import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AssistantProviderError,
  answerWithOpenAI,
  createAssistantProviderManager,
  getOpenAIStatus,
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
  callFallback = async () => 'OpenAI answer',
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

test('IBM success returns normalized response and does not call OpenAI', async () => {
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
  test(`IBM ${label} invokes OpenAI fallback`, async () => {
    let fallbackCalls = 0;
    const answer = managerFor({
      callPrimary: async () => { throw failure; },
      callFallback: async () => {
        fallbackCalls += 1;
        return 'OpenAI answer';
      },
    });

    assert.deepEqual(await answer(input), {
      answer: 'OpenAI answer',
      provider: 'openai',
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
  test(`IBM ${label} invokes OpenAI fallback`, async () => {
    let fallbackCalls = 0;
    const answer = managerFor({
      callPrimary: async () => { throw failure; },
      callFallback: async () => {
        fallbackCalls += 1;
        return 'OpenAI answer';
      },
    });

    assert.deepEqual(await answer(input), {
      answer: 'OpenAI answer',
      provider: 'openai',
      fallbackUsed: true,
    });
    assert.equal(fallbackCalls, 1);
  });
}

test('user cancellation never invokes OpenAI fallback', async () => {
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

test('missing OpenAI configuration leaves IBM primary available', async () => {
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

test('missing IBM configuration uses configured OpenAI fallback', async () => {
  let primaryCalls = 0;
  let fallbackCalls = 0;
  const answer = managerFor({
    primaryStatus: 'not_configured',
    callPrimary: async () => { primaryCalls += 1; },
    callFallback: async () => {
      fallbackCalls += 1;
      return 'OpenAI answer';
    },
  });

  assert.deepEqual(await answer(input), {
    answer: 'OpenAI answer',
    provider: 'openai',
    fallbackUsed: true,
  });
  assert.equal(primaryCalls, 0);
  assert.equal(fallbackCalls, 1);
});

test('partially configured IBM also uses configured OpenAI fallback', async () => {
  const answer = managerFor({
    primaryStatus: 'misconfigured',
    callPrimary: async () => assert.fail('IBM should not be called'),
    callFallback: async () => 'OpenAI answer',
  });

  assert.deepEqual(await answer(input), {
    answer: 'OpenAI answer',
    provider: 'openai',
    fallbackUsed: true,
  });
});

test('missing IBM and OpenAI configurations do not call either provider', async () => {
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
    openaiApiKey: env.openaiApiKey,
    openaiModel: env.openaiModel,
  };
  try {
    env.watsonxApiUrl = '';
    env.watsonxApiKey = '';
    env.watsonxProjectId = '';
    env.watsonxModelId = '';
    env.openaiApiKey = '';
    env.openaiModel = '';
    assert.equal(getWatsonxStatus(), 'not_configured');
    assert.equal(getOpenAIStatus(), 'not_configured');
    assert.equal(getAssistantStatus().available, false);

    env.watsonxApiKey = 'test-key';
    env.openaiApiKey = 'test-key';
    assert.equal(getWatsonxStatus(), 'misconfigured');
    assert.equal(getOpenAIStatus(), 'misconfigured');

    env.openaiModel = 'test-model';
    const fallbackOnlyStatus = getAssistantStatus();
    assert.equal(fallbackOnlyStatus.available, true);
    assert.equal(fallbackOnlyStatus.primaryAvailable, false);
    assert.equal(fallbackOnlyStatus.fallbackConfigured, true);
  } finally {
    env.watsonxApiUrl = saved.watsonxApiUrl;
    env.watsonxApiKey = saved.watsonxApiKey;
    env.watsonxProjectId = saved.watsonxProjectId;
    env.watsonxModelId = saved.watsonxModelId;
    env.openaiApiKey = saved.openaiApiKey;
    env.openaiModel = saved.openaiModel;
  }
});

test('OpenAI integration sends configured model and authorized conversation context', async () => {
  const saved = {
    apiKey: env.openaiApiKey,
    model: env.openaiModel,
    fetch: globalThis.fetch,
  };
  let requestBody;
  try {
    env.openaiApiKey = 'mock-openai-key';
    env.openaiModel = 'mock-supported-model';
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/chat/completions');
      assert.equal(options.headers.Authorization, 'Bearer mock-openai-key');
      requestBody = JSON.parse(options.body);
      return jsonResponse({
        choices: [{ message: { content: 'Mocked OpenAI response' } }],
      });
    };

    assert.equal(await answerWithOpenAI(input), 'Mocked OpenAI response');
    assert.equal(requestBody.model, 'mock-supported-model');
    assert.ok(requestBody.messages.some((message) => (
      message.content.includes(JSON.stringify(input.context))
    )));
    assert.ok(requestBody.messages.some((message) => (
      message.role === 'user'
      && message.content.includes(input.question)
    )));
    assert.ok(requestBody.messages.some((message) => (
      message.role === 'user'
      && message.content.includes(input.history[0].content)
    )));
  } finally {
    env.openaiApiKey = saved.apiKey;
    env.openaiModel = saved.model;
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
      return 'OpenAI answer';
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
