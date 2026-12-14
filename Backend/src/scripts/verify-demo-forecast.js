import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { closeDatabasePool, pool } from '../config/database.js';
import app from '../app.js';

const DEMO_EMAIL = 'demo@inventory.local';
const DEMO_BUSINESS_NAME = 'Power BI Sample Business';
const DEMO_BUSINESS_MARKER = 'power-bi-sample@sample.invalid';
const localDatabaseHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function assertLocalDemoEnvironment() {
  const host = env.databaseUrl
    ? new URL(env.databaseUrl).hostname.toLowerCase()
    : '';
  assert.equal(env.nodeEnv, 'development', 'Verification is local-development only.');
  assert.ok(localDatabaseHosts.has(host), 'Refusing to verify a non-local database.');
  assert.ok(pool, 'DATABASE_URL is not configured.');
}

async function loadDemoPassword() {
  const readme = await readFile(
    fileURLToPath(new URL('../../../README.md', import.meta.url)),
    'utf8',
  );
  const match = readme.match(/^- \*\*Password:\*\* `([^`]+)`$/m);
  assert.ok(match, 'README.md must document the demo account password.');
  return match[1];
}

async function verifyDemoForecast() {
  assertLocalDemoEnvironment();
  const originalTrainingToken = process.env.FORECAST_TRAINING_TOKEN;
  const trainingToken = randomBytes(32).toString('hex');
  process.env.FORECAST_TRAINING_TOKEN = trainingToken;

  const client = await pool.connect();
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  let server;
  let transactionStarted = false;
  let poolPatched = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    const account = await client.query(
      `SELECT b.id::text AS business_id
       FROM app_users u
       JOIN business_memberships bm ON bm.user_id = u.id
       JOIN businesses b ON b.id = bm.business_id
       WHERE LOWER(u.email) = LOWER($1)
         AND u.is_active = TRUE
         AND bm.is_active = TRUE
         AND bm.role = 'owner'
         AND b.name = $2
         AND b.contact_email = $3`,
      [DEMO_EMAIL, DEMO_BUSINESS_NAME, DEMO_BUSINESS_MARKER],
    );
    assert.equal(account.rowCount, 1, 'Expected exactly one active demo owner business.');
    const businessId = account.rows[0].business_id;

    let queryQueue = Promise.resolve();
    const apiClient = {
      query(query, values) {
        const result = queryQueue.then(async () => {
          if (typeof query === 'string') {
            const command = query.trim().toUpperCase();
            if (command === 'BEGIN' || command.startsWith('BEGIN ISOLATION LEVEL')) {
              return client.query('SAVEPOINT demo_forecast_api_request');
            }
            if (command === 'COMMIT') {
              return client.query('RELEASE SAVEPOINT demo_forecast_api_request');
            }
            if (command === 'ROLLBACK') {
              await client.query('ROLLBACK TO SAVEPOINT demo_forecast_api_request');
              return client.query('RELEASE SAVEPOINT demo_forecast_api_request');
            }
          }
          return client.query(query, values);
        });
        queryQueue = result.catch(() => undefined);
        return result;
      },
      release() {},
    };
    pool.connect = async () => apiClient;
    pool.query = (...args) => apiClient.query(...args);
    poolPatched = true;

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    let cookie = '';
    let csrfToken = '';
    async function request(method, route, body, extraHeaders = {}) {
      const headers = { ...extraHeaders };
      if (body) headers['content-type'] = 'application/json';
      if (cookie) headers.cookie = cookie;
      if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        headers['x-csrf-token'] = csrfToken;
      }
      const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';', 1)[0];
      const responseBody = await response.json();
      if (responseBody.csrfToken) csrfToken = responseBody.csrfToken;
      return { status: response.status, body: responseBody };
    }

    const csrf = await request('GET', '/auth/csrf');
    assert.equal(csrf.status, 200);
    const login = await request('POST', '/auth/login', {
      email: DEMO_EMAIL,
      password: await loadDemoPassword(),
    });
    assert.equal(login.status, 200, 'The README demo credentials must authenticate.');

    const initialOverview = await request('GET', '/forecast/overview');
    assert.equal(initialOverview.status, 200);
    const before = initialOverview.body.data;
    assert.equal(before.summary.total_products, 12);
    assert.equal(before.coverage.status, 'verified');
    assert.equal(before.coverage.data_source, 'synthetic_demo');
    assert.equal(before.coverage.verified_calendar_days, 120);
    assert.equal(before.summary.products_with_sufficient_history, 12);

    const training = await request(
      'POST',
      '/forecast/train',
      {},
      { 'x-forecast-training-token': trainingToken },
    );
    assert.equal(training.status, 200, training.body.message);
    assert.equal(training.body.data.models_trained, 12);

    const [overviewResponse, performanceResponse] = await Promise.all([
      request('GET', '/forecast/overview'),
      request('GET', '/forecast/model-performance'),
    ]);
    assert.equal(overviewResponse.status, 200);
    assert.equal(performanceResponse.status, 200);
    const overview = overviewResponse.body.data;
    const performance = performanceResponse.body.data;
    assert.equal(overview.status, 'ready');
    assert.equal(overview.summary.products_with_trained_models, 12);
    assert.equal(overview.summary.products_requiring_attention, 0);
    assert.equal(performance.status, 'available');
    assert.equal(performance.trained_models, 12);
    assert.equal(performance.coverage.data_source, 'synthetic_demo');

    for (const model of performance.models) {
      assert.equal(model.evaluation_status, 'validated');
      assert.equal(model.coverage_source, 'synthetic_demo');
      assert.ok(model.training_observations >= 21);
      assert.equal(model.validation_observations, 7);
      assert.equal(model.test_observations, 7);
      assert.equal(model.selected_test_predictions.length, 7);
      assert.ok(Number.isFinite(model.selected_test_metrics.mae));
      assert.ok(Number.isFinite(model.selected_test_metrics.rmse));
      assert.ok(model.training_data_through < model.evaluation_test_from);
    }

    const productId = performance.models[0].product_id;
    const productForecast = await request(
      'GET',
      `/forecast/products/${productId}?horizon_days=7`,
    );
    assert.equal(productForecast.status, 200);
    assert.equal(productForecast.body.data.status, 'ready');
    assert.equal(productForecast.body.data.coverage_status, 'verified');
    assert.ok(productForecast.body.data.historical.length > 0);
    assert.equal(productForecast.body.data.forecast.length, 7);

    console.log(JSON.stringify({
      status: 'verified',
      business_id: businessId,
      readiness: overview.summary,
      coverage: {
        source: performance.coverage.data_source,
        source_reference: performance.coverage.source_reference,
        days: performance.coverage.verified_calendar_days,
        first_date: performance.coverage.first_verified_date,
        last_date: performance.coverage.latest_verified_date,
      },
      models: performance.models.map((model) => ({
        product_id: model.product_id,
        product_name: model.product_name,
        algorithm: model.algorithm,
        training_observations: model.training_observations,
        holdout_observations: model.test_observations,
        holdout_from: model.evaluation_test_from,
        holdout_through: model.evaluation_test_through,
        metrics: model.selected_test_metrics,
      })),
      selected_product_forecast: {
        product_id: productId,
        horizon_days: productForecast.body.data.forecast.length,
        historical_observations: productForecast.body.data.historical.length,
        status: productForecast.body.data.status,
      },
      login: 'passed',
      database_transaction: 'rolled back; model artifacts retained',
    }));
  } finally {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    if (poolPatched) {
      pool.connect = originalConnect;
      pool.query = originalQuery;
    }
    if (originalTrainingToken === undefined) {
      delete process.env.FORECAST_TRAINING_TOKEN;
    } else {
      process.env.FORECAST_TRAINING_TOKEN = originalTrainingToken;
    }
    try {
      if (transactionStarted) await client.query('ROLLBACK');
    } finally {
      client.release();
      await closeDatabasePool();
    }
  }
}

verifyDemoForecast().catch((error) => {
  console.error(
    'Demo forecast verification failed:',
    error.name,
    error.message,
  );
  process.exitCode = 1;
});
