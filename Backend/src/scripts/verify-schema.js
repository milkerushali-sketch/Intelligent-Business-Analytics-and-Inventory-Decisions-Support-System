import { randomUUID } from 'node:crypto';
import { closeDatabasePool, pool } from '../config/database.js';

const requiredTables = [
  'businesses',
  'categories',
  'suppliers',
  'products',
  'stock_movements',
  'sales',
  'sale_items',
  'app_users',
  'business_memberships',
  'user_sessions',
];

async function expectRejected(client, label, query, values) {
  await client.query('SAVEPOINT expected_rejection');
  try {
    await client.query(query, values);
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT expected_rejection');
    await client.query('RELEASE SAVEPOINT expected_rejection');
    console.log(`${label}: rejected (${error.code ?? 'database error'})`);
    return;
  }

  await client.query('ROLLBACK TO SAVEPOINT expected_rejection');
  await client.query('RELEASE SAVEPOINT expected_rejection');
  throw new Error(`${label}: expected the database to reject the operation.`);
}

async function verifySchema() {
  if (!pool) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const client = await pool.connect();
  try {
    const tables = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_type = 'BASE TABLE'
         AND table_name = ANY($1::text[])`,
      [requiredTables],
    );
    const presentTables = new Set(tables.rows.map((row) => row.table_name));
    const missingTables = requiredTables.filter((table) => !presentTables.has(table));
    if (missingTables.length > 0) {
      throw new Error(`Missing tables: ${missingTables.join(', ')}. Run npm run db:migrate first.`);
    }
    console.log(`Required tables present: ${requiredTables.join(', ')}.`);

    const notesColumn = await client.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'sales'
         AND column_name = 'notes'`,
    );
    if (notesColumn.rowCount === 0) {
      throw new Error('Missing sales.notes. Run npm run db:migrate first.');
    }
    console.log('Sales notes column present.');

    await client.query('BEGIN');
    const suffix = randomUUID();
    const business = await client.query(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [`schema-verification-${suffix}`],
    );
    const businessId = business.rows[0].id;
    const category = await client.query(
      'INSERT INTO categories (business_id, name) VALUES ($1, $2) RETURNING id',
      [businessId, `category-${suffix}`],
    );
    const supplier = await client.query(
      'INSERT INTO suppliers (business_id, name) VALUES ($1, $2) RETURNING id',
      [businessId, `supplier-${suffix}`],
    );
    const product = await client.query(
      `INSERT INTO products
         (business_id, category_id, supplier_id, sku, name, purchase_price, selling_price, reorder_level)
       VALUES ($1, $2, $3, $4, $5, 5.00, 10.00, 2)
       RETURNING id`,
      [businessId, category.rows[0].id, supplier.rows[0].id, `sku-${suffix}`, 'Verification product'],
    );
    const productId = product.rows[0].id;

    await expectRejected(
      client,
      'Duplicate business SKU',
      `INSERT INTO products
         (business_id, category_id, sku, name, purchase_price, selling_price)
       VALUES ($1, $2, $3, 'Duplicate product', 1, 1)`,
      [businessId, category.rows[0].id, `sku-${suffix}`],
    );
    await expectRejected(
      client,
      'Negative product price',
      `INSERT INTO products
         (business_id, category_id, sku, name, purchase_price, selling_price)
       VALUES ($1, $2, $3, 'Invalid product', -1, 1)`,
      [businessId, category.rows[0].id, `negative-${suffix}`],
    );

    await client.query(
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, reason)
       VALUES ($1, $2, 'IN', 5, 'Verification stock-in')`,
      [businessId, productId],
    );
    await client.query(
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, reason)
       VALUES ($1, $2, 'OUT', 2, 'Verification stock-out')`,
      [businessId, productId],
    );
    const stock = await client.query(
      'SELECT stock_quantity FROM products WHERE business_id = $1 AND id = $2',
      [businessId, productId],
    );
    if (Number(stock.rows[0].stock_quantity) !== 3) {
      throw new Error('Stock movement trigger did not maintain the current quantity.');
    }
    console.log('Stock-in/out updates current stock correctly.');

    await expectRejected(
      client,
      'Negative movement quantity',
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, reason)
       VALUES ($1, $2, 'IN', -1, 'Invalid movement')`,
      [businessId, productId],
    );
    await expectRejected(
      client,
      'Stock-out greater than available quantity',
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, reason)
       VALUES ($1, $2, 'OUT', 4, 'Invalid stock-out')`,
      [businessId, productId],
    );

    const sale = await client.query(
      `INSERT INTO sales (business_id, sale_reference, status, notes)
       VALUES ($1, $2, 'completed', $3)
       RETURNING id, notes`,
      [businessId, `sale-${suffix}`, 'Sales verification note'],
    );
    if (sale.rows[0].notes !== 'Sales verification note') {
      throw new Error('Sales notes were not persisted.');
    }
    const saleId = sale.rows[0].id;
    const item = await client.query(
      `INSERT INTO sale_items
         (business_id, sale_id, product_id, quantity, unit_selling_price)
       VALUES ($1, $2, $3, 2, 12.50)
       RETURNING line_total`,
      [businessId, saleId, productId],
    );
    const total = await client.query(
      'SELECT total_amount FROM sales WHERE business_id = $1 AND id = $2',
      [businessId, saleId],
    );
    if (
      Number(item.rows[0].line_total) !== 25
      || Number(total.rows[0].total_amount) !== 25
    ) {
      throw new Error('Sale item and sale total calculation failed.');
    }
    await client.query(
      'UPDATE products SET selling_price = 99 WHERE business_id = $1 AND id = $2',
      [businessId, productId],
    );
    const historicalPrice = await client.query(
      `SELECT si.unit_selling_price, s.total_amount
       FROM sale_items si
       JOIN sales s ON s.business_id = si.business_id AND s.id = si.sale_id
       WHERE si.business_id = $1 AND si.sale_id = $2`,
      [businessId, saleId],
    );
    if (
      Number(historicalPrice.rows[0].unit_selling_price) !== 12.5
      || Number(historicalPrice.rows[0].total_amount) !== 25
    ) {
      throw new Error('A product price update changed historical sale pricing.');
    }
    console.log('Sale items retain historical prices and update sale totals.');

    await expectRejected(
      client,
      'Cross-business sale item reference',
      `INSERT INTO sale_items
         (business_id, sale_id, product_id, quantity, unit_selling_price)
       VALUES ($1, $2, $3, 1, 1)`,
      [businessId + 1000000000, saleId, productId],
    );
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      client.release();
      await closeDatabasePool();
    }
  }
}

verifySchema().catch((error) => {
  console.error('Schema verification failed:', error.code ?? error.message);
  process.exitCode = 1;
});
