import { env } from '../config/env.js';

const REQUEST_TIMEOUT_MS = 15000;

function isConfigured() {
  return Boolean(
    env.watsonxApiUrl
    && env.watsonxApiKey
    && env.watsonxProjectId
    && env.watsonxModelId,
  );
}

function fallback(status, message) {
  return {
    status,
    source: 'fallback',
    text: message,
  };
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function explainForecast(context) {
  if (!isConfigured()) {
    return fallback(
      'not_configured',
      'The numerical forecast remains authoritative. IBM watsonx.ai is not configured, so no generated explanation is available.',
    );
  }

  try {
    const tokenResponse = await fetchWithTimeout(
      'https://iam.cloud.ibm.com/identity/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ibm:params:oauth:grant-type:apikey',
          apikey: env.watsonxApiKey,
        }),
      },
    );
    if (!tokenResponse.ok) {
      console.error('watsonx IAM token request failed:', tokenResponse.status);
      return fallback(
        'unavailable',
        'The numerical forecast remains available, but an AI explanation could not be generated.',
      );
    }

    const tokenPayload = await tokenResponse.json();
    if (typeof tokenPayload.access_token !== 'string') {
      console.error('watsonx IAM response did not contain an access token.');
      return fallback(
        'unavailable',
        'The numerical forecast remains available, but an AI explanation could not be generated.',
      );
    }

    const apiUrl = new URL(
      '/ml/v1/text/generation',
      `${env.watsonxApiUrl.replace(/\/+$/, '')}/`,
    );
    apiUrl.searchParams.set('version', env.watsonxApiVersion);
    const prompt = [
      'Explain the supplied inventory forecast in one or two concise business sentences.',
      'Use only the supplied facts. Do not invent values, dates, causes, or recommendations.',
      'The numeric forecast and inventory rule are authoritative; do not alter them.',
      `Facts: ${JSON.stringify(context)}`,
    ].join('\n');
    const generationResponse = await fetchWithTimeout(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenPayload.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model_id: env.watsonxModelId,
        project_id: env.watsonxProjectId,
        input: prompt,
        parameters: {
          decoding_method: 'greedy',
          max_new_tokens: 160,
          temperature: 0.2,
        },
      }),
    });
    if (!generationResponse.ok) {
      console.error(
        'watsonx text generation request failed:',
        generationResponse.status,
      );
      return fallback(
        'unavailable',
        'The numerical forecast remains available, but an AI explanation could not be generated.',
      );
    }

    const generationPayload = await generationResponse.json();
    const text = generationPayload.results?.[0]?.generated_text?.trim();
    if (!text) {
      console.error('watsonx response did not contain generated text.');
      return fallback(
        'unavailable',
        'The numerical forecast remains available, but an AI explanation could not be generated.',
      );
    }
    return { status: 'available', source: 'watsonx', text: text.slice(0, 1500) };
  } catch (error) {
    console.error('watsonx explanation request failed:', error.name);
    return fallback(
      'unavailable',
      'The numerical forecast remains available, but an AI explanation could not be generated.',
    );
  }
}
