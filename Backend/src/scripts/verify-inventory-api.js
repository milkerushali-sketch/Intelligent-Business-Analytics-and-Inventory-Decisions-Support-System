import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, closeDatabasePool } from '../config/database.js';
import { env } from '../config/env.js';
import app from '../app.js';

async function verifyInventoryApi() {
  if (!pool) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const client = await pool.connect();
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const originalWebhookUrl = env.inventoryAlertWebhookUrl;
  const originalWebhookToken = env.inventoryAlertWebhookToken;
  const fixtureName = `inventory-api-verification-${randomUUID()}`;
  let server;
  let transactionStarted = false;
  let poolPatched = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const businessResult = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [fixtureName],
    );
    const businessId = businessResult.rows[0].id;
    const categoryResult = await client.query(
      'INSERT INTO categories (business_id, name) VALUES ($1, $2) RETURNING id, name',
      [businessId, `category-${fixtureName}`],
    );
    const category = categoryResult.rows[0];
    const supplierResult = await client.query(
      'INSERT INTO suppliers (business_id, name) VALUES ($1, $2) RETURNING id, name',
      [businessId, `supplier-${fixtureName}`],
    );
    const supplier = supplierResult.rows[0];
    const userEmail = `inventory-api-${randomUUID()}@example.test`;
    const userResult = await client.query(
      `INSERT INTO app_users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id`,
      [
        userEmail,
        await bcrypt.hash('InventoryApiTestPassword-123', 12),
      ],
    );
    await client.query(
      `INSERT INTO business_memberships (user_id, business_id, role)
       VALUES ($1, $2, 'owner')`,
      [userResult.rows[0].id, businessId],
    );

    env.inventoryAlertWebhookUrl = '';
    env.inventoryAlertWebhookToken = '';

    // Keep API transaction boundaries as savepoints inside this rollback-only test transaction.
    const apiClient = {
      async query(query, values) {
        if (typeof query === 'string') {
          const command = query.trim().toUpperCase();
          if (command === 'BEGIN' || command.startsWith('BEGIN ISOLATION LEVEL')) {
            return client.query('SAVEPOINT inventory_api_request');
          }
          if (command === 'COMMIT') {
            return client.query('RELEASE SAVEPOINT inventory_api_request');
          }
          if (command === 'ROLLBACK') {
            await client.query('ROLLBACK TO SAVEPOINT inventory_api_request');
            return client.query('RELEASE SAVEPOINT inventory_api_request');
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
      email: userEmail,
      password: 'InventoryApiTestPassword-123',
    });
    assert.equal(login.status, 200);

    const categories = await request(
      'GET',
      `/categories?business_id=${businessId}`,
    );
    assert.equal(categories.status, 200);
    assert.deepEqual(categories.body.data, [category]);

    const suppliers = await request(
      'GET',
      `/suppliers?business_id=${businessId}`,
    );
    assert.equal(suppliers.status, 200);
    assert.deepEqual(suppliers.body.data, [supplier]);

    const foreignScope = await request('GET', '/categories?business_id=32');
    assert.equal(foreignScope.status, 403);

    function productInput(sku, name) {
      return {
        business_id: businessId,
        category_id: category.id,
        supplier_id: supplier.id,
        sku,
        name,
        purchase_price: '2.50',
        selling_price: '5.00',
        stock_quantity: '0',
        reorder_level: '0',
        unit_of_measure: 'each',
      };
    }

    const productCreated = await request(
      'POST',
      '/products',
      productInput(`api-${randomUUID()}`, 'API CRUD verification'),
    );
    assert.equal(productCreated.status, 201);
    const crudProductId = productCreated.body.data.id;
    assert.equal(productCreated.body.data.name, 'API CRUD verification');
    const productList = await request(
      'GET',
      `/products?business_id=${businessId}`,
    );
    assert.equal(productList.status, 200);
    assert.ok(productList.body.data.some((product) => product.id === crudProductId));
    const productDetail = await request(
      'GET',
      `/products/${crudProductId}?business_id=${businessId}`,
    );
    assert.equal(productDetail.status, 200);
    assert.equal(productDetail.body.data.id, crudProductId);

    const productUpdated = await request(
      'PUT',
      `/products/${crudProductId}?business_id=${businessId}`,
      { name: 'API CRUD verification updated' },
    );
    assert.equal(productUpdated.status, 200);
    assert.equal(productUpdated.body.data.name, 'API CRUD verification updated');

    const productDeleted = await request(
      'DELETE',
      `/products/${crudProductId}?business_id=${businessId}`,
    );
    assert.equal(productDeleted.status, 200);
    const deletedProduct = await request(
      'GET',
      `/products/${crudProductId}?business_id=${businessId}`,
    );
    assert.equal(deletedProduct.status, 404);

    const movementProduct = await request(
      'POST',
      '/products',
      {
        ...productInput(`api-${randomUUID()}`, 'API movement verification'),
        reorder_level: '5',
      },
    );
    assert.equal(movementProduct.status, 201);
    const movementProductId = movementProduct.body.data.id;

    const stockIn = await request('POST', '/stock-movements', {
      business_id: businessId,
      product_id: movementProductId,
      movement_type: 'IN',
      quantity: '4.000',
      reason: 'API verification stock-in',
    });
    assert.equal(stockIn.status, 201);
    assert.equal(Number(stockIn.body.stock.updated_quantity), 4);
    const movementId = stockIn.body.data.id;
    const movementList = await request(
      'GET',
      `/stock-movements?business_id=${businessId}`,
    );
    assert.equal(movementList.status, 200);
    assert.ok(movementList.body.data.some((movement) => movement.id === movementId));
    const movementDetail = await request(
      'GET',
      `/stock-movements/${movementId}?business_id=${businessId}`,
    );
    assert.equal(movementDetail.status, 200);
    assert.equal(movementDetail.body.data.id, movementId);
    const productMovements = await request(
      'GET',
      `/products/${movementProductId}/stock-movements?business_id=${businessId}`,
    );
    assert.equal(productMovements.status, 200);
    assert.ok(productMovements.body.data.some((movement) => movement.id === movementId));

    const lowStockAlerts = await request(
      'GET',
      `/alerts/low-stock?business_id=${businessId}`,
    );
    assert.equal(lowStockAlerts.status, 200);
    assert.ok(lowStockAlerts.body.data.some((product) => product.id === movementProductId));
    const productAlert = await request(
      'GET',
      `/alerts/${movementProductId}?business_id=${businessId}`,
    );
    assert.equal(productAlert.status, 200);
    assert.equal(productAlert.body.data.status, 'LOW_STOCK');
    const alertSummary = await request(
      'GET',
      `/alerts/summary?business_id=${businessId}`,
    );
    assert.equal(alertSummary.status, 200);
    assert.equal(alertSummary.body.data.total_low_stock_products, 1);

    const stockOut = await request('POST', '/stock-movements', {
      business_id: businessId,
      product_id: movementProductId,
      movement_type: 'OUT',
      quantity: '4.000',
      reason: 'API verification stock-out',
    });
    assert.equal(stockOut.status, 201);
    assert.equal(Number(stockOut.body.stock.updated_quantity), 0);
    const outOfStockAlerts = await request(
      'GET',
      `/alerts/out-of-stock?business_id=${businessId}`,
    );
    assert.equal(outOfStockAlerts.status, 200);
    assert.ok(outOfStockAlerts.body.data.some((product) => product.id === movementProductId));

    const insufficientStock = await request('POST', '/stock-movements', {
      business_id: businessId,
      product_id: movementProductId,
      movement_type: 'OUT',
      quantity: '1',
      reason: 'API verification insufficient-stock rejection',
    });
    assert.equal(insufficientStock.status, 409);

    await client.query('ROLLBACK');
    transactionStarted = false;
    const fixtureCheck = await client.query(
      'SELECT 1 FROM businesses WHERE name = $1',
      [fixtureName],
    );
    assert.equal(fixtureCheck.rowCount, 0);

    console.log(
      'Inventory API verification passed: catalog, product CRUD/read, stock-movement reads/writes, alert endpoints, and insufficient-stock rejection.',
    );
    console.log('All fixture records were rolled back.');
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

verifyInventoryApi().catch((error) => {
  console.error(
    'Inventory API verification failed:',
    error.code === 'ERR_ASSERTION' ? error.stack : error.code ?? error.name,
  );
  process.exitCode = 1;
});
