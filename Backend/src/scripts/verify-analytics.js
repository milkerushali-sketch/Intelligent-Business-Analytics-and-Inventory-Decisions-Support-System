import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { closeDatabasePool, pool } from '../config/database.js';
import app from '../app.js';
import {
  getCategoryPerformance,
  getAnalyticsOverview,
  getInventoryAnalytics,
  getSalesTrends,
  getStockMovementAnalytics,
  getTopProducts,
} from '../services/analytics.service.js';

async function verifyAnalytics() {
  if (!pool) throw new Error('DATABASE_URL is not configured.');

  const client = await pool.connect();
  const originalPoolQuery = pool.query;
  let server;
  let poolQueryPatched = false;
  try {
    await client.query('BEGIN');
    const suffix = randomUUID();
    const businessResult = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`analytics-verification-${suffix}`],
    );
    const businessId = businessResult.rows[0].id;
    let queryQueue = Promise.resolve();
    const transactionQueryable = {
      query(...args) {
        const result = queryQueue.then(() => client.query(...args));
        queryQueue = result.catch(() => undefined);
        return result;
      },
    };
    const isolatedBusinessResult = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`analytics-isolation-${suffix}`],
    );
    const isolatedBusinessId = isolatedBusinessResult.rows[0].id;
    const isolatedCategoryResult = await client.query(
      'INSERT INTO categories (business_id, name) VALUES ($1, $2) RETURNING id',
      [isolatedBusinessId, `analytics-isolated-category-${suffix}`],
    );
    const isolatedProductResult = await client.query(
      `INSERT INTO products
         (business_id, category_id, sku, name, purchase_price, selling_price)
       VALUES ($1, $2, $3, 'Analytics isolated product', 2, 3)
       RETURNING id`,
      [
        isolatedBusinessId,
        isolatedCategoryResult.rows[0].id,
        `isolated-${suffix}`,
      ],
    );
    const isolatedProductId = isolatedProductResult.rows[0].id;
    await client.query(
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, reason, reference)
       VALUES ($1, $2, 'IN', 2, 'Analytics verification fixture', $3)`,
      [isolatedBusinessId, isolatedProductId, `isolated-in:${suffix}`],
    );
    const isolatedSaleResult = await client.query(
      `INSERT INTO sales (business_id, sale_reference, status)
       VALUES ($1, $2, 'completed')
       RETURNING id`,
      [isolatedBusinessId, `isolated-sale:${suffix}`],
    );
    await client.query(
      `INSERT INTO sale_items
         (business_id, sale_id, product_id, quantity, unit_selling_price)
       VALUES ($1, $2, $3, 1, 3)`,
      [isolatedBusinessId, isolatedSaleResult.rows[0].id, isolatedProductId],
    );
    const emptyBusinessResult = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`analytics-empty-${suffix}`],
    );
    const emptyBusinessId = emptyBusinessResult.rows[0].id;
    const unauthorizedBusinessResult = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`analytics-unauthorized-${suffix}`],
    );
    const unauthorizedBusinessId = unauthorizedBusinessResult.rows[0].id;
    const userEmail = `analytics-api-${suffix}@example.test`;
    const userResult = await client.query(
      `INSERT INTO app_users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id`,
      [userEmail, await bcrypt.hash('AnalyticsApiTestPassword-123', 12)],
    );
    for (const authorizedBusinessId of [
      businessId,
      isolatedBusinessId,
      emptyBusinessId,
    ]) {
      await client.query(
        `INSERT INTO business_memberships (user_id, business_id, role)
         VALUES ($1, $2, 'owner')`,
        [userResult.rows[0].id, authorizedBusinessId],
      );
    }
    const categoryResult = await client.query(
      'INSERT INTO categories (business_id, name) VALUES ($1, $2) RETURNING id',
      [businessId, `analytics-category-${suffix}`],
    );
    const categoryId = categoryResult.rows[0].id;

    async function addProduct(name, purchasePrice, sellingPrice, reorderLevel) {
      const result = await client.query(
        `INSERT INTO products
           (business_id, category_id, sku, name, purchase_price, selling_price, reorder_level)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          businessId,
          categoryId,
          `${name}-${suffix}`,
          name,
          purchasePrice,
          sellingPrice,
          reorderLevel,
        ],
      );
      return result.rows[0].id;
    }

    const alphaId = await addProduct('Analytics Alpha', 10, 20, 2);
    const betaId = await addProduct('Analytics Beta', 5, 20, 2);
    const gammaId = await addProduct('Analytics Gamma', 4, 9, 5);

    async function addMovement(
      productId,
      movementType,
      quantity,
      reference,
      movementDateExpression = 'CURRENT_TIMESTAMP',
    ) {
      await client.query(
        `INSERT INTO stock_movements
           (business_id, product_id, movement_type, quantity, movement_date, reason, reference)
         VALUES ($1, $2, $3, $4, ${movementDateExpression}, 'Analytics verification fixture', $5)`,
        [businessId, productId, movementType, quantity, reference],
      );
    }

    await addMovement(
      alphaId,
      'IN',
      10,
      `analytics-in:${suffix}`,
      `CURRENT_DATE - INTERVAL '1 day' + TIME '12:00'`,
    );
    await addMovement(betaId, 'IN', 4, `analytics-in:${suffix}`);

    async function addSale(status, saleDateExpression, reference) {
      const result = await client.query(
        `INSERT INTO sales (business_id, sale_reference, sale_date, status)
         VALUES ($1, $2, ${saleDateExpression}, $3)
         RETURNING id`,
        [businessId, reference, status],
      );
      return result.rows[0].id;
    }

    const currentSale = await addSale(
      'completed',
      'CURRENT_TIMESTAMP',
      `analytics-current:${suffix}`,
    );
    const priorSale = await addSale(
      'completed',
      `CURRENT_DATE - INTERVAL '1 day' + TIME '12:00'`,
      `analytics-prior:${suffix}`,
    );
    const cancelledSale = await addSale(
      'cancelled',
      'CURRENT_TIMESTAMP',
      `analytics-cancelled:${suffix}`,
    );

    async function addSaleItem(saleId, productId, quantity, price) {
      await client.query(
        `INSERT INTO sale_items
           (business_id, sale_id, product_id, quantity, unit_selling_price)
         VALUES ($1, $2, $3, $4, $5)`,
        [businessId, saleId, productId, quantity, price],
      );
    }

    await addSaleItem(currentSale, betaId, 2, 20);
    await addSaleItem(currentSale, alphaId, 1, 10);
    await addSaleItem(priorSale, alphaId, 1, 20);
    await addSaleItem(cancelledSale, alphaId, 1, 999);
    await addMovement(betaId, 'OUT', 2, `SALE-analytics-current:${suffix}`);
    await addMovement(alphaId, 'OUT', 1, `SALE-analytics-current:${suffix}`);
    await addMovement(
      alphaId,
      'OUT',
      1,
      `SALE-analytics-prior:${suffix}`,
      `CURRENT_DATE - INTERVAL '1 day' + TIME '12:00'`,
    );

    const dateResult = await client.query('SELECT CURRENT_DATE::text AS today');
    const today = dateResult.rows[0].today;
    const todayOverview = await getAnalyticsOverview(
      businessId,
      { startDate: today, endDate: today },
      transactionQueryable,
    );
    assert.equal(todayOverview.completed_sales, 1);
    assert.equal(Number(todayOverview.completed_sales_revenue), 50);
    assert.equal(Number(todayOverview.average_transaction_value), 50);
    assert.equal(todayOverview.previous_period.completed_sales, 1);
    assert.equal(Number(todayOverview.previous_period.revenue), 20);
    assert.equal(Number(todayOverview.revenue_growth_percent), 150);
    const yesterday = new Date(`${today}T00:00:00.000Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    assert.equal(
      todayOverview.previous_period.end_date,
      yesterday.toISOString().slice(0, 10),
    );

    const overview = await getAnalyticsOverview(
      businessId,
      { startDate: null, endDate: null },
      transactionQueryable,
    );
    assert.equal(overview.total_products, 3);
    assert.equal(Number(overview.total_stock_units), 10);
    assert.equal(overview.low_stock_products, 1);
    assert.equal(overview.out_of_stock_products, 1);
    assert.equal(overview.products_requiring_replenishment, 2);
    assert.equal(Number(overview.inventory_purchase_cost_value), 90);
    assert.equal(Number(overview.inventory_potential_selling_value), 200);
    assert.equal(overview.sales_records, 3);
    assert.equal(overview.completed_sales, 2);
    assert.equal(Number(overview.completed_sales_revenue), 70);
    assert.equal(Number(overview.average_transaction_value), 35);
    assert.equal(overview.previous_period, null);
    assert.equal(overview.revenue_growth_percent, null);

    const todayTrends = await getSalesTrends(
      businessId,
      { startDate: today, endDate: today, granularity: 'day' },
      transactionQueryable,
    );
    assert.equal(todayTrends.data.length, 1);
    assert.equal(todayTrends.data[0].period_start, today);
    assert.equal(todayTrends.data[0].completed_sales, 1);
    assert.equal(Number(todayTrends.data[0].revenue), 50);

    const topProducts = await getTopProducts(
      businessId,
      { startDate: null, endDate: null, sortBy: 'revenue' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.equal(topProducts.data[0].product_id, betaId);
    assert.equal(Number(topProducts.data[0].sales_revenue), 40);
    assert.equal(Number(topProducts.data[0].revenue_contribution_percent), 57.14);
    assert.equal(Number(topProducts.data[1].sales_revenue), 30);
    assert.equal(Number(topProducts.data[1].revenue_contribution_percent), 42.86);
    assert.equal(Number(topProducts.data[2].sales_revenue), 0);

    const categoryPerformance = await getCategoryPerformance(
      businessId,
      { startDate: null, endDate: null },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.equal(categoryPerformance.pagination.total, 1);
    assert.equal(categoryPerformance.data[0].category_name, `analytics-category-${suffix}`);
    assert.equal(Number(categoryPerformance.data[0].quantity_sold), 4);
    assert.equal(Number(categoryPerformance.data[0].sales_revenue), 70);
    assert.equal(Number(categoryPerformance.data[0].revenue_contribution_percent), 100);

    const fastMovingProducts = await getTopProducts(
      businessId,
      { startDate: null, endDate: null, sortBy: 'fast_moving' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.deepEqual(
      fastMovingProducts.data.map((product) => product.product_id),
      [betaId, alphaId, gammaId],
    );
    assert.equal(fastMovingProducts.ranking_basis, 'completed_sale_units');

    const slowMovingProducts = await getTopProducts(
      businessId,
      { startDate: null, endDate: null, sortBy: 'slow_moving' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.deepEqual(
      slowMovingProducts.data.map((product) => product.product_id),
      [gammaId, alphaId, betaId],
    );
    assert.equal(slowMovingProducts.data[0].quantity_sold, '0');

    const topProductsPageTwo = await getTopProducts(
      businessId,
      { startDate: null, endDate: null, sortBy: 'revenue' },
      { page: 2, limit: 2 },
      transactionQueryable,
    );
    assert.equal(topProductsPageTwo.data.length, 1);
    assert.equal(topProductsPageTwo.pagination.total, 3);

    const inventory = await getInventoryAnalytics(
      businessId,
      { status: 'ALL' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.equal(inventory.summary.total_products, 3);
    assert.equal(inventory.pagination.total, 3);
    assert.equal(
      inventory.data.filter((product) => product.status === 'LOW_STOCK').length,
      1,
    );
    assert.equal(
      inventory.data.filter((product) => product.status === 'OUT_OF_STOCK').length,
      1,
    );

    const inventoryPageTwo = await getInventoryAnalytics(
      businessId,
      { status: 'ALL' },
      { page: 2, limit: 2 },
      transactionQueryable,
    );
    assert.equal(inventoryPageTwo.data.length, 1);
    assert.equal(inventoryPageTwo.pagination.total, 3);

    const outOfStockInventory = await getInventoryAnalytics(
      businessId,
      { status: 'OUT_OF_STOCK' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.equal(outOfStockInventory.pagination.total, 1);
    assert.equal(outOfStockInventory.data[0].product_id, gammaId);

    const movements = await getStockMovementAnalytics(
      businessId,
      { startDate: null, endDate: null, granularity: 'day' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.equal(movements.summary.movement_count, 5);
    assert.equal(Number(movements.summary.stock_received_units), 14);
    assert.equal(Number(movements.summary.stock_issued_units), 4);
    assert.equal(movements.pagination.total, 2);
    assert.equal(movements.trends.length, 2);

    const movementsPageTwo = await getStockMovementAnalytics(
      businessId,
      { startDate: null, endDate: null, granularity: 'day' },
      { page: 2, limit: 1 },
      transactionQueryable,
    );
    assert.equal(movementsPageTwo.products.length, 1);
    assert.equal(movementsPageTwo.pagination.total, 2);

    const directMetrics = await client.query(
      `SELECT
         (SELECT COUNT(*) FROM products WHERE business_id = $1) AS total_products,
         (SELECT COALESCE(SUM(stock_quantity), 0)
          FROM products WHERE business_id = $1) AS total_stock_units,
         (SELECT COUNT(*) FROM products
          WHERE business_id = $1 AND stock_quantity > 0
            AND stock_quantity <= reorder_level) AS low_stock_products,
         (SELECT COUNT(*) FROM products
          WHERE business_id = $1 AND stock_quantity = 0) AS out_of_stock_products,
         (SELECT COALESCE(SUM(stock_quantity * purchase_price), 0)
          FROM products WHERE business_id = $1) AS inventory_purchase_cost_value,
         (SELECT COALESCE(SUM(stock_quantity * selling_price), 0)
          FROM products WHERE business_id = $1) AS inventory_potential_selling_value,
         (SELECT COUNT(*) FROM sales
          WHERE business_id = $1 AND sale_date >= $2::date
            AND sale_date < $2::date + INTERVAL '1 day') AS sales_records,
         (SELECT COUNT(*) FROM sales
          WHERE business_id = $1 AND status = 'completed'
            AND sale_date >= $2::date
            AND sale_date < $2::date + INTERVAL '1 day') AS completed_sales,
         (SELECT COALESCE(SUM(total_amount), 0) FROM sales
          WHERE business_id = $1 AND status = 'completed'
            AND sale_date >= $2::date
            AND sale_date < $2::date + INTERVAL '1 day') AS completed_sales_revenue,
         (SELECT COALESCE(ROUND(AVG(total_amount), 2), 0) FROM sales
          WHERE business_id = $1 AND status = 'completed'
            AND sale_date >= $2::date
            AND sale_date < $2::date + INTERVAL '1 day') AS average_transaction_value`,
      [businessId, today],
    );
    const directMetric = directMetrics.rows[0];

    pool.query = (...args) => transactionQueryable.query(...args);
    poolQueryPatched = true;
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
      password: 'AnalyticsApiTestPassword-123',
    });
    assert.equal(login.status, 200);

    async function getApi(path) {
      return request('GET', `/analytics${path}`);
    }

    const scope = new URLSearchParams({
      business_id: String(businessId),
      start_date: today,
      end_date: today,
    });
    const overviewResponse = await getApi(`/overview?${scope}`);
    assert.equal(overviewResponse.status, 200);
    const overviewApi = overviewResponse.body.data;
    for (const field of [
      'total_products',
      'total_stock_units',
      'low_stock_products',
      'out_of_stock_products',
      'sales_records',
      'completed_sales',
      'completed_sales_revenue',
      'average_transaction_value',
    ]) {
      assert.equal(Number(overviewApi[field]), Number(directMetric[field]), field);
    }
    assert.equal(
      Number(overviewApi.inventory_purchase_cost_value),
      Number(directMetric.inventory_purchase_cost_value),
    );
    assert.equal(
      Number(overviewApi.inventory_potential_selling_value),
      Number(directMetric.inventory_potential_selling_value),
    );
    assert.equal(overviewApi.sales_records, 2);
    assert.equal(overviewApi.completed_sales, 1);
    assert.equal(Number(overviewApi.revenue_growth_percent), 150);
    assert.equal(overviewApi.previous_period.completed_sales, 1);

    const overallOverview = await getApi(`/overview?business_id=${businessId}`);
    assert.equal(overallOverview.status, 200);
    assert.equal(overallOverview.body.data.sales_records, 3);
    assert.equal(overallOverview.body.data.completed_sales, 2);
    assert.equal(Number(overallOverview.body.data.completed_sales_revenue), 70);
    assert.equal(Number(overallOverview.body.data.average_transaction_value), 35);

    const monthlyTrends = await getApi(`/sales-trends?${new URLSearchParams({
      business_id: String(businessId),
      start_date: today,
      end_date: today,
      granularity: 'month',
    })}`);
    assert.equal(monthlyTrends.status, 200);
    assert.equal(monthlyTrends.body.data.granularity, 'month');
    assert.equal(monthlyTrends.body.data.data.length, 1);
    assert.equal(monthlyTrends.body.data.data[0].period_start, `${today.slice(0, 7)}-01`);
    assert.equal(monthlyTrends.body.data.data[0].completed_sales, 1);
    assert.equal(Number(monthlyTrends.body.data.data[0].revenue), 50);
    assert.equal(Number(monthlyTrends.body.data.data[0].average_transaction_value), 50);
    const directTrend = await client.query(
      `SELECT
         COUNT(*) AS completed_sales,
         COALESCE(SUM(total_amount), 0) AS revenue,
         COALESCE(ROUND(AVG(total_amount), 2), 0) AS average_transaction_value
       FROM sales
       WHERE business_id = $1 AND status = 'completed'
         AND sale_date >= $2::date
         AND sale_date < $2::date + INTERVAL '1 day'`,
      [businessId, today],
    );
    for (const field of ['completed_sales', 'revenue', 'average_transaction_value']) {
      assert.equal(
        Number(monthlyTrends.body.data.data[0][field]),
        Number(directTrend.rows[0][field]),
        field,
      );
    }

    const topProductsApi = await getApi(`/top-products?${new URLSearchParams({
      business_id: String(businessId),
      start_date: today,
      end_date: today,
      sort_by: 'revenue',
      page: '1',
      limit: '10',
    })}`);
    assert.equal(topProductsApi.status, 200);
    assert.equal(topProductsApi.body.pagination.total, 3);
    assert.equal(topProductsApi.body.data[0].product_id, betaId);
    assert.equal(Number(topProductsApi.body.data[0].sales_revenue), 40);
    assert.equal(Number(topProductsApi.body.data[0].revenue_contribution_percent), 80);
    assert.equal(Number(topProductsApi.body.data[1].sales_revenue), 10);
    assert.equal(Number(topProductsApi.body.data[1].revenue_contribution_percent), 20);
    assert.equal(Number(topProductsApi.body.data[2].sales_revenue), 0);
    const categoryPerformanceApi = await getApi(`/category-performance?${new URLSearchParams({
      business_id: String(businessId),
      start_date: today,
      end_date: today,
      page: '1',
      limit: '10',
    })}`);
    assert.equal(categoryPerformanceApi.status, 200);
    assert.equal(categoryPerformanceApi.body.pagination.total, 1);
    assert.equal(Number(categoryPerformanceApi.body.data[0].quantity_sold), 3);
    assert.equal(Number(categoryPerformanceApi.body.data[0].sales_revenue), 50);
    assert.equal(Number(categoryPerformanceApi.body.data[0].revenue_contribution_percent), 100);
    const directProductRevenue = await client.query(
      `SELECT si.product_id, SUM(si.line_total) AS sales_revenue
       FROM sale_items si
       JOIN sales s
         ON s.business_id = si.business_id
        AND s.id = si.sale_id
       WHERE si.business_id = $1 AND s.status = 'completed'
         AND s.sale_date >= $2::date
         AND s.sale_date < $2::date + INTERVAL '1 day'
       GROUP BY si.product_id`,
      [businessId, today],
    );
    const directProductUnits = await client.query(
      `SELECT si.product_id, SUM(si.quantity) AS quantity_sold
       FROM sale_items si
       JOIN sales s
         ON s.business_id = si.business_id
        AND s.id = si.sale_id
       WHERE si.business_id = $1 AND s.status = 'completed'
         AND s.sale_date >= $2::date
         AND s.sale_date < $2::date + INTERVAL '1 day'
       GROUP BY si.product_id`,
      [businessId, today],
    );
    for (const product of topProductsApi.body.data) {
      const directProduct = directProductRevenue.rows.find(
        (row) => row.product_id === product.product_id,
      );
      assert.equal(
        Number(product.sales_revenue),
        Number(directProduct?.sales_revenue ?? 0),
        `product ${product.product_id} revenue`,
      );
    }

    for (const [sortBy, expectedIds] of [
      ['fast_moving', [betaId, alphaId, gammaId]],
      ['slow_moving', [gammaId, alphaId, betaId]],
    ]) {
      const movementRanking = await getApi(`/top-products?${new URLSearchParams({
        business_id: String(businessId),
        start_date: today,
        end_date: today,
        sort_by: sortBy,
        page: '1',
        limit: '10',
      })}`);
      assert.equal(movementRanking.status, 200);
      assert.equal(movementRanking.body.sort_by, sortBy);
      assert.equal(movementRanking.body.ranking_basis, 'completed_sale_units');
      assert.deepEqual(
        movementRanking.body.data.map((product) => product.product_id),
        expectedIds,
      );
      for (const product of movementRanking.body.data) {
        const directProduct = directProductUnits.rows.find(
          (row) => row.product_id === product.product_id,
        );
        assert.equal(
          Number(product.quantity_sold),
          Number(directProduct?.quantity_sold ?? 0),
          `${sortBy} product ${product.product_id} units`,
        );
      }
    }

    const inventoryApi = await getApi(`/inventory?${new URLSearchParams({
      business_id: String(businessId),
      status: 'ALL',
      page: '1',
      limit: '10',
    })}`);
    assert.equal(inventoryApi.status, 200);
    assert.equal(inventoryApi.body.summary.total_products, 3);
    assert.equal(inventoryApi.body.summary.low_stock_products, 1);
    assert.equal(inventoryApi.body.summary.out_of_stock_products, 1);
    const alphaInventory = inventoryApi.body.data.find(
      (product) => product.product_id === alphaId,
    );
    assert.equal(Number(alphaInventory.purchase_price), 10);
    assert.equal(Number(alphaInventory.selling_price), 20);
    assert.equal(Number(alphaInventory.purchase_cost_value), 80);
    assert.equal(Number(alphaInventory.potential_selling_value), 160);
    const directPriceComparison = await client.query(
      `SELECT
         purchase_price,
         selling_price,
         stock_quantity * purchase_price AS purchase_cost_value,
         stock_quantity * selling_price AS potential_selling_value
       FROM products
       WHERE business_id = $1 AND id = $2`,
      [businessId, alphaId],
    );
    for (const field of [
      'purchase_price',
      'selling_price',
      'purchase_cost_value',
      'potential_selling_value',
    ]) {
      assert.equal(
        Number(alphaInventory[field]),
        Number(directPriceComparison.rows[0][field]),
        field,
      );
    }

    const movementsApi = await getApi(`/stock-movements?${new URLSearchParams({
      business_id: String(businessId),
      start_date: today,
      end_date: today,
      granularity: 'day',
      page: '1',
      limit: '10',
    })}`);
    assert.equal(movementsApi.status, 200);
    assert.equal(movementsApi.body.data.summary.movement_count, 3);
    assert.equal(Number(movementsApi.body.data.summary.stock_received_units), 4);
    assert.equal(Number(movementsApi.body.data.summary.stock_issued_units), 3);
    const directMovementSummary = await client.query(
      `SELECT
         COUNT(*) AS movement_count,
         COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'IN'), 0)
           AS stock_received_units,
         COALESCE(SUM(quantity) FILTER (WHERE movement_type = 'OUT'), 0)
           AS stock_issued_units
       FROM stock_movements
       WHERE business_id = $1
         AND movement_date >= $2::date
         AND movement_date < $2::date + INTERVAL '1 day'`,
      [businessId, today],
    );
    for (const field of [
      'movement_count',
      'stock_received_units',
      'stock_issued_units',
    ]) {
      assert.equal(
        Number(movementsApi.body.data.summary[field]),
        Number(directMovementSummary.rows[0][field]),
        field,
      );
    }

    const isolatedOverview = await getApi(
      `/overview?business_id=${isolatedBusinessId}`,
    );
    assert.equal(isolatedOverview.status, 200);
    assert.equal(isolatedOverview.body.data.total_products, 1);
    assert.equal(isolatedOverview.body.data.completed_sales, 1);
    assert.equal(Number(isolatedOverview.body.data.completed_sales_revenue), 3);
    const isolatedProductRanking = await getApi(
      `/top-products?business_id=${isolatedBusinessId}&sort_by=fast_moving`,
    );
    assert.equal(isolatedProductRanking.status, 200);
    assert.deepEqual(
      isolatedProductRanking.body.data.map((product) => product.product_id),
      [isolatedProductId],
    );
    const unauthorizedOverview = await getApi(
      `/overview?business_id=${unauthorizedBusinessId}`,
    );
    assert.equal(unauthorizedOverview.status, 403);
    const unauthorizedCategories = await getApi(
      `/category-performance?business_id=${unauthorizedBusinessId}`,
    );
    assert.equal(unauthorizedCategories.status, 403);

    const emptyScope = `business_id=${emptyBusinessId}`;
    const emptyOverview = await getApi(`/overview?${emptyScope}`);
    assert.equal(emptyOverview.status, 200);
    assert.equal(emptyOverview.body.data.total_products, 0);
    assert.equal(emptyOverview.body.data.completed_sales, 0);
    assert.equal(Number(emptyOverview.body.data.completed_sales_revenue), 0);
    assert.equal(emptyOverview.body.data.average_transaction_value, null);
    assert.equal(emptyOverview.body.data.revenue_growth_percent, null);
    assert.equal(emptyOverview.body.data.previous_period, null);

    const emptyPeriodOverview = await getApi(
      `/overview?${emptyScope}&start_date=${today}&end_date=${today}`,
    );
    assert.equal(emptyPeriodOverview.status, 200);
    assert.equal(emptyPeriodOverview.body.data.completed_sales, 0);
    assert.equal(emptyPeriodOverview.body.data.average_transaction_value, null);
    assert.equal(emptyPeriodOverview.body.data.revenue_growth_percent, null);
    assert.equal(emptyPeriodOverview.body.data.previous_period.completed_sales, 0);

    const emptyTrends = await getApi(
      `/sales-trends?${emptyScope}&granularity=month`,
    );
    assert.equal(emptyTrends.status, 200);
    assert.deepEqual(emptyTrends.body.data.data, []);

    const emptyCategoryPerformance = await getApi(
      `/category-performance?${emptyScope}`,
    );
    assert.equal(emptyCategoryPerformance.status, 200);
    assert.deepEqual(emptyCategoryPerformance.body.data, []);
    assert.equal(emptyCategoryPerformance.body.pagination.total, 0);

    const emptyTopProducts = await getApi(`/top-products?${emptyScope}`);
    assert.equal(emptyTopProducts.status, 200);
    assert.deepEqual(emptyTopProducts.body.data, []);
    assert.equal(emptyTopProducts.body.pagination.total, 0);
    const emptySlowProducts = await getApi(
      `/top-products?${emptyScope}&sort_by=slow_moving`,
    );
    assert.equal(emptySlowProducts.status, 200);
    assert.deepEqual(emptySlowProducts.body.data, []);
    assert.equal(emptySlowProducts.body.pagination.total, 0);

    const emptyInventory = await getApi(`/inventory?${emptyScope}`);
    assert.equal(emptyInventory.status, 200);
    assert.equal(emptyInventory.body.summary.total_products, 0);
    assert.deepEqual(emptyInventory.body.data, []);

    const emptyMovements = await getApi(
      `/stock-movements?${emptyScope}&granularity=day`,
    );
    assert.equal(emptyMovements.status, 200);
    assert.equal(emptyMovements.body.data.summary.movement_count, 0);
    assert.deepEqual(emptyMovements.body.data.trends, []);
    assert.deepEqual(emptyMovements.body.data.products, []);

    const invalidRequests = [
      { path: '/overview?business_id=not-an-id', expectedStatus: 403 },
      { path: `/overview?business_id=${businessId}&start_date=2026-02-30`, expectedStatus: 400 },
      { path: `/overview?business_id=${businessId}&start_date=2026-03-02&end_date=2026-03-01`, expectedStatus: 400 },
      { path: `/sales-trends?business_id=${businessId}&granularity=year`, expectedStatus: 400 },
      { path: `/top-products?business_id=${businessId}&sort_by=profit`, expectedStatus: 400 },
      { path: `/category-performance?business_id=${businessId}&limit=101`, expectedStatus: 400 },
      {
        path: `/top-products?business_id=${businessId}&sort_by=${encodeURIComponent("slow_moving' OR '1'='1")}`,
        expectedStatus: 400,
      },
      {
        path: `/top-products?business_id=${encodeURIComponent(`${businessId} OR 1=1`)}`,
        expectedStatus: 403,
      },
      { path: `/inventory?business_id=${businessId}&status=INVALID`, expectedStatus: 400 },
      { path: `/stock-movements?business_id=${businessId}&limit=101`, expectedStatus: 400 },
    ];
    for (const { path, expectedStatus } of invalidRequests) {
      const invalidResponse = await getApi(path);
      assert.equal(invalidResponse.status, expectedStatus, path);
    }

    const views = await client.query(
      `SELECT
         (SELECT COUNT(*) FROM analytics_businesses_v WHERE business_id = $1) AS business_dimensions,
         (SELECT COUNT(*) FROM analytics_categories_v WHERE business_id = $1) AS category_dimensions,
         (SELECT COUNT(*) FROM analytics_suppliers_v WHERE business_id = $1) AS supplier_dimensions,
         (SELECT COUNT(*) FROM analytics_products_v WHERE business_id = $1) AS product_dimensions,
         (SELECT COUNT(*) FROM analytics_inventory_v WHERE business_id = $1) AS inventory_rows,
         (SELECT COUNT(*) FROM analytics_sales_v WHERE business_id = $1) AS completed_sales_rows,
         (SELECT COUNT(*) FROM analytics_sale_items_v WHERE business_id = $1) AS completed_sale_items,
         (SELECT COUNT(*) FROM analytics_stock_movements_v WHERE business_id = $1) AS movement_rows`,
      [businessId],
    );
    assert.deepEqual(
      Object.values(views.rows[0]).map(Number),
      [1, 1, 0, 3, 3, 2, 3, 5],
    );

    console.log(
      'Analytics API verification passed: HTTP endpoints, direct SQL comparisons, fast/slow rankings, business isolation, empty datasets, date filters, and injection rejection.',
    );
    console.log('Temporary PostgreSQL fixtures were rolled back.');
  } finally {
    try {
      if (server?.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      }
    } finally {
      if (poolQueryPatched) pool.query = originalPoolQuery;
      try {
        await client.query('ROLLBACK');
      } finally {
        client.release();
        await closeDatabasePool();
      }
    }
  }
}

verifyAnalytics().catch((error) => {
  const detail = error.code === 'ERR_ASSERTION'
    ? error.stack
    : error.code ?? error.message;
  console.error('Analytics verification failed:', detail);
  process.exitCode = 1;
});
