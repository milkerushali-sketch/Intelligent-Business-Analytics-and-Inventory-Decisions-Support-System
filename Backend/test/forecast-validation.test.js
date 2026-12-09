import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requireForecastTrainingToken,
  validateForecastProduct,
  validateForecastQuery,
  validateForecastTraining,
} from '../src/middleware/forecast-validation.js';

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('forecast query validates scope, horizon, and explanation option', () => {
  const req = {
    query: {
      business_id: '21',
      horizon_days: '14',
      include_explanation: 'true',
    },
    authorizedBusinessId: '21',
  };
  const res = responseRecorder();
  let continued = false;

  validateForecastQuery(req, res, () => { continued = true; });

  assert.equal(continued, true);
  assert.equal(req.businessId, '21');
  assert.deepEqual(req.forecastOptions, {
    horizonDays: 14,
    includeExplanation: true,
  });
});

test('forecast product rejects unsupported horizons and oversized IDs', () => {
  const req = {
    params: { id: '9223372036854775808' },
    query: { business_id: '21', horizon_days: '8' },
    authorizedBusinessId: '21',
  };
  const res = responseRecorder();
  let continued = false;

  validateForecastProduct(req, res, () => { continued = true; });

  assert.equal(continued, false);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(Object.keys(res.body.errors).sort(), [
    'horizon_days',
    'product_id',
  ]);
});

test('training request requires a valid business ID', () => {
  const req = {
    body: { business_id: '0' },
    authorizedBusinessId: '21',
  };
  const res = responseRecorder();
  let continued = false;

  validateForecastTraining(req, res, () => { continued = true; });

  assert.equal(continued, false);
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.errors.business_id);
});

test('forecast validation rejects a business ID outside the authenticated membership', () => {
  const req = {
    query: { business_id: '22', horizon_days: '7' },
    authorizedBusinessId: '21',
  };
  const res = responseRecorder();
  let continued = false;

  validateForecastQuery(req, res, () => { continued = true; });

  assert.equal(continued, false);
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.errors.business_id);
});

test('training token check rejects missing credentials and accepts a match', () => {
  const previous = process.env.FORECAST_TRAINING_TOKEN;
  process.env.FORECAST_TRAINING_TOKEN = 'local-test-token';
  try {
    const invalidResponse = responseRecorder();
    let invalidContinued = false;
    requireForecastTrainingToken(
      { get: () => 'wrong-token' },
      invalidResponse,
      () => { invalidContinued = true; },
    );
    assert.equal(invalidContinued, false);
    assert.equal(invalidResponse.statusCode, 403);

    const validResponse = responseRecorder();
    let validContinued = false;
    requireForecastTrainingToken(
      { get: () => 'local-test-token' },
      validResponse,
      () => { validContinued = true; },
    );
    assert.equal(validContinued, true);
    assert.equal(validResponse.statusCode, 200);
  } finally {
    if (previous === undefined) delete process.env.FORECAST_TRAINING_TOKEN;
    else process.env.FORECAST_TRAINING_TOKEN = previous;
  }
});
