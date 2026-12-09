import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { closeDatabasePool, pool } from '../config/database.js';
import app from '../app.js';

async function verifyContextApis() {
  if (!pool) throw new Error('DATABASE_URL is not configured.');

  const client = await pool.connect();
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const suffix = randomUUID();
  let server;
  let transactionStarted = false;
  let poolPatched = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    const businessResult = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`context-api-verification-${suffix}`],
    );
    const businessId = businessResult.rows[0].id;
    const userResult = await client.query(
      `INSERT INTO app_users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id`,
      [
        `context-api-${suffix}@example.test`,
        await bcrypt.hash('ContextApiTestPassword-123', 12),
      ],
    );
    await client.query(
      `INSERT INTO business_memberships (user_id, business_id, role)
       VALUES ($1, $2, 'owner')`,
      [userResult.rows[0].id, businessId],
    );

    let queryQueue = Promise.resolve();
    const apiClient = {
      query(query, values) {
        const result = queryQueue.then(async () => {
          if (typeof query === 'string') {
            const command = query.trim().toUpperCase();
            if (command === 'BEGIN' || command.startsWith('BEGIN ISOLATION LEVEL')) {
              return client.query('SAVEPOINT context_api_request');
            }
            if (command === 'COMMIT') {
              return client.query('RELEASE SAVEPOINT context_api_request');
            }
            if (command === 'ROLLBACK') {
              await client.query('ROLLBACK TO SAVEPOINT context_api_request');
              return client.query('RELEASE SAVEPOINT context_api_request');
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
    async function request(method, path, body) {
      const headers = {};
      if (body) headers['content-type'] = 'application/json';
      if (cookie) headers.cookie = cookie;
      if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        headers['x-csrf-token'] = csrfToken;
      }
      const response = await fetch(`${baseUrl}${path}`, {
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
      email: `context-api-${suffix}@example.test`,
      password: 'ContextApiTestPassword-123',
    });
    assert.equal(login.status, 200);

    const scope = `business_id=${businessId}`;
    const forecastOverview = await request(
      'GET',
      `/forecast/overview?${scope}`,
    );
    assert.equal(forecastOverview.status, 200);
    assert.equal(forecastOverview.body.data.status, 'no_products');

    const forecastPerformance = await request(
      'GET',
      `/forecast/model-performance?${scope}`,
    );
    assert.equal(forecastPerformance.status, 200);
    assert.equal(forecastPerformance.body.data.status, 'not_trained');
    assert.deepEqual(forecastPerformance.body.data.models, []);

    const forecastRecommendations = await request(
      'GET',
      `/forecast/recommendations?${scope}&horizon_days=14`,
    );
    assert.equal(forecastRecommendations.status, 200);
    assert.ok(forecastRecommendations.body.data);

    const productForecast = await request(
      'GET',
      `/forecast/products/1?${scope}&horizon_days=7`,
    );
    assert.equal(productForecast.status, 404);

    const training = await request('POST', '/forecast/train', {
      business_id: businessId,
    });
    assert.ok([403, 503].includes(training.status));
    assert.notEqual(training.status, 200);

    const assistantStatus = await request(
      'GET',
      `/assistant/status?${scope}`,
    );
    assert.equal(assistantStatus.status, 200);
    assert.ok(['not_configured', 'misconfigured', 'available'].includes(
      assistantStatus.body.data.status,
    ));

    if (assistantStatus.body.data.status !== 'available') {
      const assistantChat = await request('POST', '/assistant/chat', {
        question: 'Summarize inventory status.',
      });
      assert.equal(assistantChat.status, 503);
      assert.match(assistantChat.body.code, /^AI_ASSISTANT_(NOT_CONFIGURED|MISCONFIGURED)$/);
    }

    console.log(
      `Forecast and assistant API verification passed: empty business readiness, model/recommendation states, invalid product, training gate, and assistant status. watsonx=${assistantStatus.body.data.status}.`,
    );
    console.log('Temporary user and business fixtures were rolled back.');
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
    try {
      if (transactionStarted) await client.query('ROLLBACK');
    } finally {
      client.release();
      await closeDatabasePool();
    }
  }
}

verifyContextApis().catch((error) => {
  console.error(
    'Forecast and assistant API verification failed:',
    error.code === 'ERR_ASSERTION' ? error.stack : error.code ?? error.name,
  );
  process.exitCode = 1;
});
