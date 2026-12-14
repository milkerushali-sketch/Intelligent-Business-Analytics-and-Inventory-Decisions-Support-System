import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { closeDatabasePool, pool } from '../config/database.js';
import { env } from '../config/env.js';
import { getGeminiStatus } from '../services/ai-provider.service.js';
import app from '../app.js';

const TEST_PASSWORD = 'AssistantE2ETestPassword-123';
const TEST_AUTOMATION_TOKEN = 'local-e2e-automation-token-with-over-32-bytes';
const fixtureId = randomUUID();
let capturedResponses = [];
const questions = [
  {
    question: 'Which products have low stock?',
    checks: [
      ['low-stock product', /low.stock tea/i],
      ['actual on-hand quantity', /\b2(?:\.0{1,3})?\b/],
    ],
  },
  {
    question: 'What are my best-selling products?',
    checks: [
      ['top-selling product', /fast seller/i],
      ['actual recent units sold', /\b9(?:\.0{1,3})?\b/],
    ],
  },
  {
    question: 'Summarize my recent sales performance.',
    checks: [
      ['actual recent sales revenue', /\b100(?:\.00)?\b/],
    ],
  },
  {
    question: 'Which products have declining sales?',
    checks: [
      ['declining product', /declining product/i],
      ['actual prior and recent quantities or percent change', /\b8\b[\s\S]{0,80}\b2\b|\b2\b[\s\S]{0,80}\b8\b|\b75(?:\.0)?%/i],
    ],
  },
  {
    question: 'What inventory issues require attention?',
    checks: [
      ['low-stock item', /low.stock tea/i],
      ['out-of-stock item', /out.of.stock coffee/i],
    ],
  },
  {
    question: 'Explain my business performance.',
    checks: [
      ['actual lifetime revenue', /\b170(?:\.00)?\b/],
      ['actual top-selling product', /fast seller/i],
    ],
  },
];

function daysAgo(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

async function insertSale(client, businessId, saleDate, reference, items) {
  const sale = await client.query(
    `INSERT INTO sales (business_id, sale_reference, sale_date, status, notes)
     VALUES ($1, $2, $3, 'completed', 'Temporary assistant E2E fixture')
     RETURNING id`,
    [businessId, reference, saleDate],
  );
  const saleId = sale.rows[0].id;
  for (const item of items) {
    await client.query(
      `INSERT INTO sale_items
         (business_id, sale_id, product_id, quantity, unit_selling_price)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        businessId,
        saleId,
        item.productId,
        item.quantity,
        item.unitPrice,
      ],
    );
  }
}

function checkResponse(question, answer) {
  for (const [description, pattern] of question.checks) {
    if (!pattern.test(answer)) {
      throw new Error(`${question.question}: response omitted ${description}.`);
    }
  }
}

function assertApiStatus(result, expectedStatus, description) {
  if (result.status === expectedStatus) return;
  const error = new Error(
    `${description}: HTTP ${result.status} (${result.body?.code ?? 'no_code'}).`,
  );
  error.httpStatus = result.status;
  error.providerCode = result.body?.code ?? null;
  error.diagnostic = error.message;
  throw error;
}

async function verifyAssistantEndToEnd() {
  if (env.nodeEnv === 'production') {
    throw new Error('This rollback-only verification must not run in production.');
  }
  if (!pool) throw new Error('DATABASE_URL is not configured.');
  if (getGeminiStatus() !== 'available') {
    throw new Error('GEMINI_API_KEY and GEMINI_MODEL must be configured.');
  }

  const client = await pool.connect();
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const originalAutomationToken = env.n8nAutomationToken;
  const originalAutomationBusinessId = env.n8nAutomationBusinessId;
  let server;
  let transactionStarted = false;
  let poolPatched = false;
  let automationEnvChanged = false;
  const responses = capturedResponses;
  let report;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const business = await client.query(
      `INSERT INTO businesses (name)
       VALUES ($1)
       RETURNING id`,
      [`assistant-e2e-${fixtureId}`],
    );
    const businessId = business.rows[0].id;
    const category = await client.query(
      `INSERT INTO categories (business_id, name)
       VALUES ($1, $2)
       RETURNING id`,
      [businessId, `assistant-e2e-category-${fixtureId}`],
    );
    const user = await client.query(
      `INSERT INTO app_users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id`,
      [
        `assistant-e2e-${fixtureId}@example.test`,
        await bcrypt.hash(TEST_PASSWORD, 12),
      ],
    );
    await client.query(
      `INSERT INTO business_memberships (user_id, business_id, role)
       VALUES ($1, $2, 'owner')`,
      [user.rows[0].id, businessId],
    );

    async function insertProduct({ name, stock, reorderLevel, price }) {
      const result = await client.query(
        `INSERT INTO products
           (business_id, category_id, sku, name, purchase_price,
            selling_price, stock_quantity, reorder_level)
         VALUES ($1, $2, $3, $4, 1, $5, $6, $7)
         RETURNING id`,
        [
          businessId,
          category.rows[0].id,
          `assistant-e2e-${fixtureId}-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
          name,
          price,
          stock,
          reorderLevel,
        ],
      );
      return result.rows[0].id;
    }

    const lowStockProductId = await insertProduct({
      name: 'Low-Stock Tea',
      stock: '2',
      reorderLevel: '5',
      price: '5.00',
    });
    const bestSellerProductId = await insertProduct({
      name: 'Fast Seller',
      stock: '25',
      reorderLevel: '5',
      price: '10.00',
    });
    const decliningProductId = await insertProduct({
      name: 'Declining Product',
      stock: '30',
      reorderLevel: '4',
      price: '5.00',
    });
    await insertProduct({
      name: 'Out-of-Stock Coffee',
      stock: '0',
      reorderLevel: '2',
      price: '7.00',
    });

    await insertSale(
      client,
      businessId,
      daysAgo(10),
      `assistant-e2e-recent-a-${fixtureId}`,
      [
        { productId: bestSellerProductId, quantity: '9', unitPrice: '10.00' },
        { productId: decliningProductId, quantity: '2', unitPrice: '5.00' },
      ],
    );
    await insertSale(
      client,
      businessId,
      daysAgo(40),
      `assistant-e2e-previous-a-${fixtureId}`,
      [
        { productId: bestSellerProductId, quantity: '3', unitPrice: '10.00' },
        { productId: decliningProductId, quantity: '8', unitPrice: '5.00' },
      ],
    );

    const actualRecords = await client.query(
      `SELECT
         (
           SELECT SUM(total_amount)
           FROM sales
           WHERE business_id = $1
             AND status = 'completed'
             AND sale_date >= CURRENT_DATE - INTERVAL '29 days'
             AND sale_date < CURRENT_DATE + INTERVAL '1 day'
         ) AS recent_revenue,
         (
           SELECT SUM(total_amount)
           FROM sales
           WHERE business_id = $1 AND status = 'completed'
         ) AS lifetime_revenue,
         (
           SELECT SUM(si.quantity)
           FROM sale_items si
           JOIN sales s
             ON s.business_id = si.business_id AND s.id = si.sale_id
           WHERE s.business_id = $1
             AND s.status = 'completed'
             AND si.product_id = $2
             AND s.sale_date >= CURRENT_DATE - INTERVAL '29 days'
         ) AS best_seller_recent_units,
         (
           SELECT SUM(si.quantity)
           FROM sale_items si
           JOIN sales s
             ON s.business_id = si.business_id AND s.id = si.sale_id
           WHERE s.business_id = $1
             AND s.status = 'completed'
             AND si.product_id = $3
             AND s.sale_date >= CURRENT_DATE - INTERVAL '29 days'
         ) AS declining_recent_units,
         (
           SELECT SUM(si.quantity)
           FROM sale_items si
           JOIN sales s
             ON s.business_id = si.business_id AND s.id = si.sale_id
           WHERE s.business_id = $1
             AND s.status = 'completed'
             AND si.product_id = $3
             AND s.sale_date < CURRENT_DATE - INTERVAL '29 days'
         ) AS declining_previous_units`,
      [businessId, bestSellerProductId, decliningProductId],
    );
    assert.equal(Number(actualRecords.rows[0].recent_revenue), 100);
    assert.equal(Number(actualRecords.rows[0].lifetime_revenue), 170);
    assert.equal(Number(actualRecords.rows[0].best_seller_recent_units), 9);
    assert.equal(Number(actualRecords.rows[0].declining_recent_units), 2);
    assert.equal(Number(actualRecords.rows[0].declining_previous_units), 8);

    let queryQueue = Promise.resolve();
    const apiClient = {
      query(query, values) {
        const result = queryQueue.then(async () => {
          if (typeof query === 'string') {
            const command = query.trim().toUpperCase();
            if (command === 'BEGIN' || command.startsWith('BEGIN ISOLATION LEVEL')) {
              return client.query('SAVEPOINT assistant_e2e_request');
            }
            if (command === 'COMMIT') {
              return client.query('RELEASE SAVEPOINT assistant_e2e_request');
            }
            if (command === 'ROLLBACK') {
              await client.query('ROLLBACK TO SAVEPOINT assistant_e2e_request');
              return client.query('RELEASE SAVEPOINT assistant_e2e_request');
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

    env.n8nAutomationToken = TEST_AUTOMATION_TOKEN;
    env.n8nAutomationBusinessId = String(businessId);
    automationEnvChanged = true;
    const { default: app } = await import('../app.js');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    let cookie = '';
    let csrfToken = '';
    async function request(method, path, body, extraHeaders = {}) {
      const headers = {};
      if (body) headers['content-type'] = 'application/json';
      if (cookie) headers.cookie = cookie;
      if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        headers['x-csrf-token'] = csrfToken;
      }
      Object.assign(headers, extraHeaders);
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

    const automationHeaders = {
      authorization: `Bearer ${TEST_AUTOMATION_TOKEN}`,
    };
    const automationContextResponse = await fetch(
      `${baseUrl}/automation/context`,
      { headers: automationHeaders },
    );
    const automationContext = await automationContextResponse.json();
    assertApiStatus({
      status: automationContextResponse.status,
      body: automationContext,
    }, 200, 'Scoped automation context');
    assert.equal(
      String(automationContext.data.business_id),
      String(businessId),
    );
    assert.equal(
      automationContext.data.inventory_alerts.low_stock.products
        .some((product) => product.name === 'Low-Stock Tea'),
      true,
    );
    const missingAutomationCredential = await fetch(
      `${baseUrl}/automation/context`,
    );
    assert.equal(missingAutomationCredential.status, 401);
    const crossBusinessScope = await fetch(
      `${baseUrl}/automation/context?business_id=${Number(businessId) + 1}`,
      { headers: automationHeaders },
    );
    assert.equal(crossBusinessScope.status, 403);

    const csrf = await request('GET', '/auth/csrf');
    assertApiStatus(csrf, 200, 'CSRF initialization');
    const login = await request('POST', '/auth/login', {
      email: `assistant-e2e-${fixtureId}@example.test`,
      password: TEST_PASSWORD,
    });
    assertApiStatus(login, 200, 'Test account login');

    const scope = `business_id=${businessId}`;
    const assistantStatus = await request('GET', `/assistant/status?${scope}`);
    assertApiStatus(assistantStatus, 200, 'Assistant status');
    assert.equal(assistantStatus.body.data.primaryAvailable, true);

    for (const testCase of questions) {
      const usesAutomationRoute = testCase === questions[0];
      const result = await request(
        'POST',
        usesAutomationRoute ? '/automation/assistant' : '/assistant/chat',
        {
          ...(!usesAutomationRoute
            ? { business_id: String(businessId) }
            : {}),
          question: testCase.question,
          history: [],
        },
        usesAutomationRoute ? automationHeaders : {},
      );
      assertApiStatus(result, 200, testCase.question);
      assert.equal(result.body.data.provider, 'gemini');
      assert.equal(result.body.data.fallbackUsed, false);
      assert.equal(typeof result.body.data.answer, 'string');
      assert.ok(result.body.data.answer.trim().length > 0);
      checkResponse(testCase, result.body.data.answer);
      responses.push({
        question: testCase.question,
        provider: result.body.data.provider,
        answer: result.body.data.answer,
      });
      console.log(JSON.stringify({
        type: 'assistant_response',
        ...responses.at(-1),
      }));
    }

    const priorAnswer = responses[4].answer;
    const followUpQuestion = {
      question: 'Which of the products you just identified has the most urgent issue, and why?',
      checks: [['previous inventory context', /low.stock tea|out.of.stock coffee/i]],
    };
    const followUp = await request('POST', '/assistant/chat', {
      business_id: String(businessId),
      question: followUpQuestion.question,
      history: [
        { role: 'user', content: questions[4].question },
        { role: 'assistant', content: priorAnswer.slice(-300) },
      ],
    });
    assertApiStatus(followUp, 200, followUpQuestion.question);
    assert.equal(followUp.body.data.provider, 'gemini');
    checkResponse(followUpQuestion, followUp.body.data.answer);
    responses.push({
      question: followUpQuestion.question,
      provider: followUp.body.data.provider,
      answer: followUp.body.data.answer,
    });
    console.log(JSON.stringify({
      type: 'assistant_response',
      ...responses.at(-1),
    }));

    report = {
      outcome: 'success',
      actualPostgresFacts: {
        lowStockProduct: 'Low-Stock Tea',
        lowStockQuantity: 2,
        outOfStockProduct: 'Out-of-Stock Coffee',
        recentRevenue: Number(actualRecords.rows[0].recent_revenue),
        lifetimeRevenue: Number(actualRecords.rows[0].lifetime_revenue),
        bestSellerRecentUnits: Number(actualRecords.rows[0].best_seller_recent_units),
        decliningRecentUnits: Number(actualRecords.rows[0].declining_recent_units),
        decliningPreviousUnits: Number(actualRecords.rows[0].declining_previous_units),
      },
      responsesVerified: responses.length,
      businessAuthorization: 'session + CSRF + membership enforced',
      automationAuthorization: 'service token scoped to one business; missing and cross-business requests rejected',
    };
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
    if (automationEnvChanged) {
      env.n8nAutomationToken = originalAutomationToken;
      env.n8nAutomationBusinessId = originalAutomationBusinessId;
    }
    try {
      if (transactionStarted) await client.query('ROLLBACK');
    } finally {
      client.release();
      await closeDatabasePool();
    }
  }
  console.log(JSON.stringify({
    ...report,
    fixtureCleanup: 'transaction rolled back',
  }));
}

verifyAssistantEndToEnd().catch((error) => {
  console.error(JSON.stringify({
    outcome: 'failure',
    status: error.status ?? null,
    failureType: error.failureType ?? null,
    httpStatus: error.httpStatus ?? error.cause?.status ?? null,
    providerCode: error.providerCode ?? null,
    errorName: error.name ?? 'Error',
    diagnostic: error.diagnostic ?? error.message ?? error.code
      ?? 'Assistant E2E verification failed.',
    responsesVerified: capturedResponses.length,
    verifiedQuestions: capturedResponses.map(({ question }) => question),
  }));
  process.exitCode = 1;
});
