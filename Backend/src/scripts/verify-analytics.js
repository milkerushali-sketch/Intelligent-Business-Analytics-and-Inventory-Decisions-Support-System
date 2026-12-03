import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { closeDatabasePool, pool } from '../config/database.js';
import {
  getAnalyticsOverview,
  getInventoryAnalytics,
  getSalesTrends,
  getStockMovementAnalytics,
  getTopProducts,
} from '../services/analytics.service.js';

async function verifyAnalytics() {
  if (!pool) throw new Error('DATABASE_URL is not configured.');

  const client = await pool.connect();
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
    await addSaleItem(priorSale, alphaId, 1, 20);
    await addSaleItem(cancelledSale, alphaId, 1, 999);
    await addMovement(betaId, 'OUT', 2, `SALE-analytics-current:${suffix}`);
    await addMovement(alphaId, 'OUT', 1, `SALE-analytics-prior:${suffix}`);

    const dateResult = await client.query('SELECT CURRENT_DATE::text AS today');
    const today = dateResult.rows[0].today;
    const overview = await getAnalyticsOverview(
      businessId,
      { startDate: null, endDate: null },
      transactionQueryable,
    );
    assert.equal(overview.total_products, 3);
    assert.equal(Number(overview.total_stock_units), 11);
    assert.equal(overview.low_stock_products, 1);
    assert.equal(overview.out_of_stock_products, 1);
    assert.equal(overview.products_requiring_replenishment, 2);
    assert.equal(Number(overview.inventory_purchase_cost_value), 100);
    assert.equal(Number(overview.inventory_potential_selling_value), 220);
    assert.equal(overview.sales_records, 3);
    assert.equal(overview.completed_sales, 2);
    assert.equal(Number(overview.completed_sales_revenue), 60);
    assert.equal(Number(overview.average_transaction_value), 30);

    const todayTrends = await getSalesTrends(
      businessId,
      { startDate: today, endDate: today, granularity: 'day' },
      transactionQueryable,
    );
    assert.equal(todayTrends.data.length, 1);
    assert.equal(todayTrends.data[0].completed_sales, 1);
    assert.equal(Number(todayTrends.data[0].revenue), 40);

    const topProducts = await getTopProducts(
      businessId,
      { startDate: null, endDate: null, sortBy: 'revenue' },
      { page: 1, limit: 10 },
      transactionQueryable,
    );
    assert.equal(topProducts.data[0].product_id, betaId);
    assert.equal(Number(topProducts.data[0].sales_revenue), 40);
    assert.equal(Number(topProducts.data[2].sales_revenue), 0);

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
    assert.equal(movements.summary.movement_count, 4);
    assert.equal(Number(movements.summary.stock_received_units), 14);
    assert.equal(Number(movements.summary.stock_issued_units), 3);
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
      [1, 1, 0, 3, 3, 2, 2, 4],
    );

    console.log('Analytics verification passed; temporary PostgreSQL fixtures were rolled back.');
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      client.release();
      await closeDatabasePool();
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
