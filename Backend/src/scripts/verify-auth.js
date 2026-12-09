import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closeDatabasePool, pool } from '../config/database.js';
import app from '../app.js';

function cookieFrom(response) {
  const value = response.headers.get('set-cookie');
  return value ? value.split(';', 1)[0] : '';
}

function sessionIdFrom(cookie) {
  const value = decodeURIComponent(cookie.split('=', 2)[1] ?? '');
  assert.ok(value.startsWith('s:'));
  return value.slice(2, value.lastIndexOf('.'));
}

async function verifyAuthentication() {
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

    const apiClient = {
      async query(query, values) {
        if (typeof query === 'string') {
          const command = query.trim().toUpperCase();
          if (command === 'BEGIN' || command.startsWith('BEGIN ISOLATION LEVEL')) {
            return client.query('SAVEPOINT auth_api_request');
          }
          if (command === 'COMMIT') {
            return client.query('RELEASE SAVEPOINT auth_api_request');
          }
          if (command === 'ROLLBACK') {
            await client.query('ROLLBACK TO SAVEPOINT auth_api_request');
            return client.query('RELEASE SAVEPOINT auth_api_request');
          }
        }
        return client.query(query, values);
      },
      release() {},
    };

    pool.connect = async () => apiClient;
    pool.query = (...args) => client.query(...args);
    poolPatched = true;

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    async function request(method, path, options = {}) {
      const headers = { ...options.headers };
      if (options.cookie) headers.cookie = options.cookie;
      if (options.csrf) headers['x-csrf-token'] = options.csrf;
      if (options.body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
      });
      const text = await response.text();
      return {
        status: response.status,
        cookie: cookieFrom(response),
        body: text ? JSON.parse(text) : null,
      };
    }

    async function startCsrfSession() {
      const response = await request('GET', '/auth/csrf');
      assert.equal(response.status, 200);
      assert.ok(response.cookie);
      return {
        cookie: response.cookie,
        csrf: response.body.csrfToken,
      };
    }

    const unauthenticated = await request(
      'GET',
      '/products?business_id=1',
      { headers: { 'x-user-id': '1' } },
    );
    assert.equal(unauthenticated.status, 401);
    const health = await request('GET', '/health');
    assert.equal(health.status, 200);
    const invalidSession = await request(
      'GET',
      '/auth/me',
      { cookie: 'ibads.sid=invalid-session' },
    );
    assert.equal(invalidSession.status, 401);

    const registrationA = await startCsrfSession();
    const invalidRegistration = await request('POST', '/auth/register', {
      cookie: registrationA.cookie,
      csrf: registrationA.csrf,
      body: {
        email: 'not-an-email',
        password: 'short',
        business_name: '   ',
      },
    });
    assert.equal(invalidRegistration.status, 400);
    assert.deepEqual(
      Object.keys(invalidRegistration.body.errors).sort(),
      ['business_name', 'email', 'password'],
    );

    const accountAResponse = await request('POST', '/auth/register', {
      cookie: registrationA.cookie,
      csrf: registrationA.csrf,
      body: {
        email: `auth-a-${suffix}@example.test`,
        password: 'TestPasswordA-123',
        business_name: `Auth verification A ${suffix}`,
      },
    });
    assert.equal(accountAResponse.status, 201);
    assert.equal(accountAResponse.body.user.email, `auth-a-${suffix}@example.test`);
    assert.ok(!('password_hash' in accountAResponse.body.user));
    const accountA = accountAResponse.body;

    const registrationB = await startCsrfSession();
    const accountBResponse = await request('POST', '/auth/register', {
      cookie: registrationB.cookie,
      csrf: registrationB.csrf,
      body: {
        email: `auth-b-${suffix}@example.test`,
        password: 'TestPasswordB-456',
        business_name: `Auth verification B ${suffix}`,
      },
    });
    assert.equal(accountBResponse.status, 201);
    const accountB = accountBResponse.body;
    const businessA = accountA.businesses[0].business_id;
    const businessB = accountB.businesses[0].business_id;
    assert.notEqual(businessA, businessB);

    const ownBusiness = await request(
      'GET',
      `/categories?business_id=${businessA}`,
      {
        cookie: accountAResponse.cookie,
        headers: { 'x-user-id': accountB.user.id },
      },
    );
    assert.equal(ownBusiness.status, 200);

    const crossBusiness = await request(
      'GET',
      `/categories?business_id=${businessB}`,
      { cookie: accountAResponse.cookie },
    );
    assert.equal(crossBusiness.status, 403);

    const injection = await request(
      'GET',
      '/categories?business_id=1%20OR%201%3D1',
      { cookie: accountAResponse.cookie },
    );
    assert.equal(injection.status, 403);

    const forgedBusiness = await request('POST', '/products', {
      cookie: accountAResponse.cookie,
      csrf: accountAResponse.body.csrfToken,
      body: { business_id: businessB, name: 'must not be created' },
    });
    assert.equal(forgedBusiness.status, 403);

    const missingCsrf = await request('POST', '/sales', {
      cookie: accountAResponse.cookie,
      body: { business_id: businessA, items: [] },
    });
    assert.equal(missingCsrf.status, 403);

    const loginSession = await startCsrfSession();
    const invalidLogin = await request('POST', '/auth/login', {
      cookie: loginSession.cookie,
      csrf: loginSession.csrf,
      body: { email: `auth-a-${suffix}@example.test`, password: 'wrong-password' },
    });
    assert.equal(invalidLogin.status, 401);
    assert.equal(invalidLogin.body.message, 'Invalid email or password.');

    const validLogin = await request('POST', '/auth/login', {
      cookie: loginSession.cookie,
      csrf: loginSession.csrf,
      body: {
        email: `auth-a-${suffix}@example.test`,
        password: 'TestPasswordA-123',
      },
    });
    assert.equal(validLogin.status, 200);
    assert.ok(validLogin.cookie);
    assert.notEqual(
      sessionIdFrom(loginSession.cookie),
      sessionIdFrom(validLogin.cookie),
      'Login must rotate the session identifier.',
    );

    const currentSession = await request(
      'GET',
      '/auth/me',
      { cookie: validLogin.cookie },
    );
    assert.equal(currentSession.status, 200);
    assert.equal(currentSession.body.user.email, `auth-a-${suffix}@example.test`);
    assert.ok(
      currentSession.body.businesses.some(
        (business) => business.business_id === businessA,
      ),
    );

    const previousSession = await request(
      'GET',
      '/auth/me',
      { cookie: loginSession.cookie },
    );
    assert.equal(previousSession.status, 401);

    const csrfRejected = await request('POST', '/sales', {
      cookie: validLogin.cookie,
      csrf: 'invalid-csrf-token',
      body: { business_id: businessA, items: [] },
    });
    assert.equal(csrfRejected.status, 403);

    const rateLimitSession = await startCsrfSession();
    const failedLoginAttempts = 4;
    for (let attempt = 0; attempt < failedLoginAttempts; attempt += 1) {
      const failedLogin = await request('POST', '/auth/login', {
        cookie: rateLimitSession.cookie,
        csrf: rateLimitSession.csrf,
        body: {
          email: `auth-a-${suffix}@example.test`,
          password: 'another-wrong-password',
        },
      });
      assert.equal(failedLogin.status, 401);
    }
    const limitedLogin = await request('POST', '/auth/login', {
      cookie: rateLimitSession.cookie,
      csrf: rateLimitSession.csrf,
      body: {
        email: `auth-a-${suffix}@example.test`,
        password: 'another-wrong-password',
      },
    });
    assert.equal(limitedLogin.status, 429);

    await client.query(
      'UPDATE user_sessions SET expire = CURRENT_TIMESTAMP - INTERVAL \'1 minute\' WHERE sid = $1',
      [sessionIdFrom(validLogin.cookie)],
    );
    const expiredSession = await request(
      'GET',
      '/auth/me',
      { cookie: validLogin.cookie },
    );
    assert.equal(expiredSession.status, 401);

    const logout = await request('POST', '/auth/logout', {
      cookie: accountBResponse.cookie,
      csrf: accountBResponse.body.csrfToken,
    });
    assert.equal(logout.status, 204);
    const loggedOutSession = await request(
      'GET',
      '/auth/me',
      { cookie: accountBResponse.cookie },
    );
    assert.equal(loggedOutSession.status, 401);

    console.log('Authentication, CSRF, rate-limit, and business-isolation checks passed.');
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    if (poolPatched) {
      pool.connect = originalConnect;
      pool.query = originalQuery;
    }
    if (transactionStarted) await client.query('ROLLBACK');
    client.release();
    await closeDatabasePool();
  }
}

verifyAuthentication().catch((error) => {
  console.error('Authentication verification failed:', error);
  process.exitCode = 1;
});
