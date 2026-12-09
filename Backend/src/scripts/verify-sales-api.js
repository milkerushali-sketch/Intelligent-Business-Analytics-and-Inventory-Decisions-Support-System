import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, closeDatabasePool } from '../config/database.js';
import { env } from '../config/env.js';
import app from '../app.js';

async function verifySalesApi() {
  if (!pool) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const client = await pool.connect();
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const originalWebhookUrl = env.inventoryAlertWebhookUrl;
  const originalWebhookToken = env.inventoryAlertWebhookToken;
  const fixtureSuffix = randomUUID();
  const firstBusinessName = `sales-api-verification-${fixtureSuffix}`;
  const secondBusinessName = `sales-api-other-business-${fixtureSuffix}`;
  let server;
  let transactionStarted = false;
  let poolPatched = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    async function createBusiness(name) {
      const businessResult = await client.query(
        'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
        [name],
      );
      const businessId = businessResult.rows[0].id;
      const categoryResult = await client.query(
        'INSERT INTO categories (business_id, name) VALUES ($1, $2) RETURNING id',
        [businessId, `category-${name}`],
      );
      return { businessId, categoryId: categoryResult.rows[0].id };
    }

    const firstBusiness = await createBusiness(firstBusinessName);
    const secondBusiness = await createBusiness(secondBusinessName);
    const userEmail = `sales-api-${fixtureSuffix}@example.test`;
    const userResult = await client.query(
      `INSERT INTO app_users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id`,
      [userEmail, await bcrypt.hash('SalesApiTestPassword-123', 12)],
    );
    await client.query(
      `INSERT INTO business_memberships (user_id, business_id, role)
       VALUES ($1, $2, 'owner')`,
      [userResult.rows[0].id, firstBusiness.businessId],
    );

    async function createProduct({
      businessId,
      categoryId,
      name,
      sellingPrice,
      stock,
    }) {
      const productResult = await client.query(
        `INSERT INTO products
           (business_id, category_id, sku, name, purchase_price, selling_price)
         VALUES ($1, $2, $3, $4, 1, $5)
         RETURNING id`,
        [
          businessId,
          categoryId,
          `sku-${randomUUID()}`,
          name,
          sellingPrice,
        ],
      );
      const productId = productResult.rows[0].id;
      if (stock !== '0') {
        await client.query(
          `INSERT INTO stock_movements
             (business_id, product_id, movement_type, quantity, reason, reference)
           VALUES ($1, $2, 'IN', $3, 'Sales API test fixture', $4)`,
          [businessId, productId, stock, `fixture-${randomUUID()}`],
        );
      }
      return productId;
    }

    const firstProductId = await createProduct({
      businessId: firstBusiness.businessId,
      categoryId: firstBusiness.categoryId,
      name: 'Temporary sale product A',
      sellingPrice: '2.50',
      stock: '10',
    });
    const secondProductId = await createProduct({
      businessId: firstBusiness.businessId,
      categoryId: firstBusiness.categoryId,
      name: 'Temporary sale product B',
      sellingPrice: '4.00',
      stock: '5',
    });
    const foreignProductId = await createProduct({
      businessId: secondBusiness.businessId,
      categoryId: secondBusiness.categoryId,
      name: 'Temporary foreign product',
      sellingPrice: '1.00',
      stock: '1',
    });
    const overflowProductId = await createProduct({
      businessId: firstBusiness.businessId,
      categoryId: firstBusiness.categoryId,
      name: 'Temporary overflow product',
      sellingPrice: '999999999999.99',
      stock: '99999999999.999',
    });

    env.inventoryAlertWebhookUrl = '';
    env.inventoryAlertWebhookToken = '';

    // Keep API transaction boundaries as savepoints inside this rollback-only test transaction.
    const apiClient = {
      async query(query, values) {
        if (typeof query === 'string') {
          const command = query.trim().toUpperCase();
          if (command === 'BEGIN' || command.startsWith('BEGIN ISOLATION LEVEL')) {
            return client.query('SAVEPOINT sales_api_request');
          }
          if (command === 'COMMIT') {
            return client.query('RELEASE SAVEPOINT sales_api_request');
          }
          if (command === 'ROLLBACK') {
            await client.query('ROLLBACK TO SAVEPOINT sales_api_request');
            return client.query('RELEASE SAVEPOINT sales_api_request');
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

    const apiBaseUrl = `http://127.0.0.1:${server.address().port}/api`;
    const salesBaseUrl = `${apiBaseUrl}/sales`;
    let cookie = '';
    let csrfToken = '';
    async function request(method, path, body) {
      const headers = {};
      if (body) headers['content-type'] = 'application/json';
      if (cookie) headers.cookie = cookie;
      if (csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        headers['x-csrf-token'] = csrfToken;
      }
      const baseUrl = path.startsWith('/auth/') ? apiBaseUrl : salesBaseUrl;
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
      email: userEmail,
      password: 'SalesApiTestPassword-123',
    });
    assert.equal(login.status, 200);

    const created = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      notes: 'temporary integration fixture',
      items: [
        { product_id: firstProductId, quantity: '2' },
        { product_id: secondProductId, quantity: '1' },
      ],
    });
    assert.equal(created.status, 201);
    const sale = created.body.data;
    assert.equal(Number(sale.total_amount), 9);
    assert.equal(sale.items.length, 2);
    assert.deepEqual(
      sale.items.map((item) => Number(item.unit_selling_price)),
      [2.5, 4],
    );
    assert.deepEqual(
      sale.items.map((item) => Number(item.line_total)),
      [5, 4],
    );

    const detail = await request(
      'GET',
      `/${sale.id}?business_id=${firstBusiness.businessId}`,
    );
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.sale_reference, sale.sale_reference);
    assert.equal(detail.body.data.items.length, 2);
    assert.ok(detail.body.data.items.every((item) => item.product_name.startsWith('Temporary sale product')));

    const stockAfterSale = await client.query(
      `SELECT id, stock_quantity
       FROM products
       WHERE business_id = $1 AND id = ANY($2::bigint[])
       ORDER BY id`,
      [firstBusiness.businessId, [firstProductId, secondProductId]],
    );
    assert.deepEqual(
      stockAfterSale.rows.map((product) => Number(product.stock_quantity)),
      [8, 4],
    );

    const secondSale = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      items: [{ product_id: firstProductId, quantity: '1' }],
    });
    assert.equal(secondSale.status, 201);

    const summary = await request(
      'GET',
      `/summary?business_id=${firstBusiness.businessId}`,
    );
    assert.equal(summary.status, 200);
    assert.equal(summary.body.data.completed_sales, 2);
    assert.equal(Number(summary.body.data.total_revenue), 11.5);

    const pageOne = await request(
      'GET',
      `/?business_id=${firstBusiness.businessId}&page=1&limit=1`,
    );
    const pageTwo = await request(
      'GET',
      `/?business_id=${firstBusiness.businessId}&page=2&limit=1`,
    );
    assert.equal(pageOne.status, 200);
    assert.equal(pageTwo.status, 200);
    assert.equal(pageOne.body.pagination.total, 2);
    assert.equal(pageOne.body.data.length, 1);
    assert.equal(pageTwo.body.data.length, 1);
    assert.notEqual(pageOne.body.data[0].id, pageTwo.body.data[0].id);

    const saleDate = sale.sale_date.slice(0, 10);
    const dateFiltered = await request(
      'GET',
      `/?business_id=${firstBusiness.businessId}&start_date=${saleDate}&end_date=${saleDate}`,
    );
    assert.equal(dateFiltered.status, 200);
    assert.ok(dateFiltered.body.data.some((item) => item.id === sale.id));
    const emptyDateRange = await request(
      'GET',
      `/?business_id=${firstBusiness.businessId}&start_date=2000-01-01&end_date=2000-01-02`,
    );
    assert.equal(emptyDateRange.status, 200);
    assert.equal(emptyDateRange.body.pagination.total, 0);

    const otherBusinessSales = await request(
      'GET',
      `/?business_id=${secondBusiness.businessId}`,
    );
    assert.equal(otherBusinessSales.status, 403);

    const salesBeforeFailures = await client.query(
      'SELECT COUNT(*) AS total FROM sales WHERE business_id = $1',
      [firstBusiness.businessId],
    );
    const movementsBeforeFailures = await client.query(
      'SELECT COUNT(*) AS total FROM stock_movements WHERE business_id = $1',
      [firstBusiness.businessId],
    );

    const insufficientStock = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      items: [{ product_id: secondProductId, quantity: '5' }],
    });
    assert.equal(insufficientStock.status, 409);

    const invalidProduct = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      items: [{ product_id: foreignProductId, quantity: '1' }],
    });
    assert.equal(invalidProduct.status, 404);

    const invalidQuantity = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      items: [{ product_id: firstProductId, quantity: '0' }],
    });
    assert.equal(invalidQuantity.status, 400);

    const untrustedPrice = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      items: [{
        product_id: firstProductId,
        quantity: '1',
        unit_selling_price: '0.01',
      }],
    });
    assert.equal(untrustedPrice.status, 400);

    const overflowSale = await request('POST', '/', {
      business_id: firstBusiness.businessId,
      items: [{ product_id: overflowProductId, quantity: '99999999999.999' }],
    });
    assert.equal(overflowSale.status, 400);

    const salesAfterFailures = await client.query(
      'SELECT COUNT(*) AS total FROM sales WHERE business_id = $1',
      [firstBusiness.businessId],
    );
    const movementsAfterFailures = await client.query(
      'SELECT COUNT(*) AS total FROM stock_movements WHERE business_id = $1',
      [firstBusiness.businessId],
    );
    assert.equal(
      salesAfterFailures.rows[0].total,
      salesBeforeFailures.rows[0].total,
    );
    assert.equal(
      movementsAfterFailures.rows[0].total,
      movementsBeforeFailures.rows[0].total,
    );

    const fixtureStock = await client.query(
      `SELECT stock_quantity
       FROM products
       WHERE business_id = $1 AND id = $2`,
      [firstBusiness.businessId, overflowProductId],
    );
    assert.equal(fixtureStock.rows[0].stock_quantity, '99999999999.999');

    await client.query('ROLLBACK');
    transactionStarted = false;
    const fixtureCheck = await client.query(
      'SELECT 1 FROM businesses WHERE id = $1',
      [firstBusiness.businessId],
    );
    assert.equal(fixtureCheck.rowCount, 0);

    console.log(
      'Sales API verification passed: create/multiple items, detail, pagination/date/business filters, stock updates, validation, insufficient stock, and database rollback.',
    );
    console.log('All temporary business, product, sale, item, and movement records were rolled back.');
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
    env.inventoryAlertWebhookUrl = originalWebhookUrl;
    env.inventoryAlertWebhookToken = originalWebhookToken;

    try {
      if (transactionStarted) {
        await client.query('ROLLBACK');
      }
    } finally {
      client.release();
      await closeDatabasePool();
    }
  }
}

verifySalesApi().catch((error) => {
  console.error(
    'Sales API verification failed:',
    error.code === 'ERR_ASSERTION' ? error.stack : error.code ?? error.name,
  );
  process.exitCode = 1;
});
