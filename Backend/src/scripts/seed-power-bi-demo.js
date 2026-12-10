import bcrypt from 'bcryptjs';
import { closeDatabasePool, pool } from '../config/database.js';

const businessName = 'Power BI Sample Business';
const businessMarker = 'power-bi-sample@sample.invalid';
const demoEmail = 'demo@inventory.local';
const demoPassword = 'DemoInventory2026!';
const localDatabaseHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const productDefinitions = [
  { sku: 'PBI-BEV-001', name: 'Spring Water 1L', category: 'Beverages', supplier: 'Northstar Foods', purchase: 12, selling: 20, reorder: 24 },
  { sku: 'PBI-BEV-002', name: 'Orange Juice 1L', category: 'Beverages', supplier: 'Northstar Foods', purchase: 55, selling: 79, reorder: 20 },
  { sku: 'PBI-BEV-003', name: 'Ground Coffee 250g', category: 'Beverages', supplier: 'Harvest Supply', purchase: 110, selling: 159, reorder: 18 },
  { sku: 'PBI-SNK-001', name: 'Salted Chips 150g', category: 'Snacks', supplier: 'Metro Wholesale', purchase: 18, selling: 30, reorder: 25 },
  { sku: 'PBI-SNK-002', name: 'Mixed Nuts 200g', category: 'Snacks', supplier: 'Harvest Supply', purchase: 95, selling: 139, reorder: 16 },
  { sku: 'PBI-SNK-003', name: 'Dark Chocolate 100g', category: 'Snacks', supplier: 'Metro Wholesale', purchase: 42, selling: 65, reorder: 20 },
  { sku: 'PBI-PAN-001', name: 'Basmati Rice 5kg', category: 'Pantry', supplier: 'Harvest Supply', purchase: 280, selling: 369, reorder: 12 },
  { sku: 'PBI-PAN-002', name: 'Olive Oil 500ml', category: 'Pantry', supplier: 'Northstar Foods', purchase: 310, selling: 429, reorder: 10 },
  { sku: 'PBI-PAN-003', name: 'Tomato Pasta Sauce', category: 'Pantry', supplier: 'Metro Wholesale', purchase: 48, selling: 75, reorder: 18 },
  { sku: 'PBI-HOM-001', name: 'Dish Soap 750ml', category: 'Household', supplier: 'Daily Essentials', purchase: 52, selling: 79, reorder: 16 },
  { sku: 'PBI-HOM-002', name: 'Paper Towels 2-Pack', category: 'Household', supplier: 'Daily Essentials', purchase: 65, selling: 99, reorder: 14 },
  { sku: 'PBI-PER-001', name: 'Hand Wash 250ml', category: 'Personal Care', supplier: 'Daily Essentials', purchase: 38, selling: 59, reorder: 18 },
];

const categoryDefinitions = [
  ['Beverages', 'Drinks and hot beverages'],
  ['Snacks', 'Packaged snacks and treats'],
  ['Pantry', 'Cooking and pantry staples'],
  ['Household', 'Household cleaning and paper goods'],
  ['Personal Care', 'Everyday personal care'],
];

const supplierDefinitions = [
  ['Northstar Foods', 'Beverage and pantry distributor'],
  ['Metro Wholesale', 'General grocery wholesaler'],
  ['Harvest Supply', 'Fresh and packaged food supplier'],
  ['Daily Essentials', 'Household and personal care distributor'],
];

async function insertRows(client, table, columns, rows) {
  if (rows.length === 0) return [];

  const values = [];
  const tuples = rows.map((row) => {
    const placeholders = row.map((value) => {
      values.push(value);
      return `$${values.length}`;
    });
    return `(${placeholders.join(', ')})`;
  });

  const result = await client.query(
    `INSERT INTO ${table} (${columns.join(', ')})
     VALUES ${tuples.join(', ')}
     RETURNING *`,
    values,
  );
  return result.rows;
}

async function ensureDemoAccount(client, businessId) {
  const existingUser = await client.query(
    'SELECT id, is_active FROM app_users WHERE email = $1',
    [demoEmail],
  );

  if (existingUser.rowCount > 0) {
    const membership = await client.query(
      `SELECT is_active
       FROM business_memberships
       WHERE user_id = $1 AND business_id = $2`,
      [existingUser.rows[0].id, businessId],
    );
    if (membership.rowCount === 0 || !membership.rows[0].is_active || !existingUser.rows[0].is_active) {
      throw new Error(
        'The demo login already exists without an active membership to the sample business; refusing to change access.',
      );
    }
    return false;
  }

  const passwordHash = await bcrypt.hash(demoPassword, 12);
  const user = await client.query(
    `INSERT INTO app_users (email, password_hash)
     VALUES ($1, $2)
     RETURNING id`,
    [demoEmail, passwordHash],
  );
  await client.query(
    `INSERT INTO business_memberships (user_id, business_id, role)
     VALUES ($1, $2, 'owner')`,
    [user.rows[0].id, businessId],
  );
  return true;
}

function logDemoAccount(created) {
  if (created) {
    console.log(`Created local demo login: ${demoEmail} / ${demoPassword}`);
  } else {
    console.log(`Local demo login already has access: ${demoEmail} (password unchanged).`);
  }
}

function assertLocalDemoEnvironment() {
  if ((process.env.NODE_ENV ?? 'development') !== 'development') {
    throw new Error('The local demo seed is only allowed when NODE_ENV=development.');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }

  let databaseHost;
  try {
    databaseHost = new URL(process.env.DATABASE_URL).hostname.toLowerCase();
  } catch {
    throw new Error('DATABASE_URL must be a valid local PostgreSQL URL.');
  }
  if (!localDatabaseHosts.has(databaseHost)) {
    throw new Error('The local demo seed only supports a localhost PostgreSQL database.');
  }
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomInteger(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function timestampForDay(day, random) {
  const date = new Date(day);
  date.setUTCHours(randomInteger(random, 8, 20), randomInteger(random, 0, 59), 0, 0);
  return date.toISOString();
}

async function seedPowerBiDemo() {
  assertLocalDemoEnvironment();
  if (!pool) throw new Error('DATABASE_URL is not configured.');

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query('SELECT pg_advisory_xact_lock($1)', [184627392]);

    const existingBusiness = await client.query(
      'SELECT id FROM businesses WHERE contact_email = $1',
      [businessMarker],
    );

    let businessId;
    if (existingBusiness.rowCount > 1) {
      throw new Error('More than one Power BI sample business marker exists.');
    } else if (existingBusiness.rowCount === 1) {
      businessId = existingBusiness.rows[0].id;
      const existingData = await client.query(
        `SELECT
           (SELECT COUNT(*) FROM products WHERE business_id = $1) AS products,
           (SELECT COUNT(*) FROM sales WHERE business_id = $1) AS sales`,
        [businessId],
      );
      if (Number(existingData.rows[0].products) > 0 || Number(existingData.rows[0].sales) > 0) {
        const demoAccountCreated = await ensureDemoAccount(client, businessId);
        await client.query('COMMIT');
        transactionStarted = false;
        console.log('Power BI sample data is already present; no changes made.');
        logDemoAccount(demoAccountCreated);
        return;
      }
    } else {
      const conflictingName = await client.query(
        'SELECT 1 FROM businesses WHERE name = $1 LIMIT 1',
        [businessName],
      );
      if (conflictingName.rowCount > 0) {
        throw new Error(
          'A business with the sample name already exists without the seed marker; refusing to modify it.',
        );
      }
      const createdBusiness = await client.query(
        `INSERT INTO businesses (name, legal_name, contact_email, currency_code)
         VALUES ($1, $2, $3, 'INR')
         RETURNING id`,
        [businessName, businessName, businessMarker],
      );
      businessId = createdBusiness.rows[0].id;
    }

    const demoAccountCreated = await ensureDemoAccount(client, businessId);

    const categories = await insertRows(
      client,
      'categories',
      ['business_id', 'name', 'description'],
      categoryDefinitions.map(([name, description]) => [businessId, name, description]),
    );
    const categoryIds = new Map(categories.map((category) => [category.name, category.id]));

    const suppliers = await insertRows(
      client,
      'suppliers',
      ['business_id', 'name', 'address'],
      supplierDefinitions.map(([name, address]) => [businessId, name, address]),
    );
    const supplierIds = new Map(suppliers.map((supplier) => [supplier.name, supplier.id]));

    const products = await insertRows(
      client,
      'products',
      [
        'business_id',
        'category_id',
        'supplier_id',
        'sku',
        'name',
        'purchase_price',
        'selling_price',
        'stock_quantity',
        'reorder_level',
        'unit_of_measure',
      ],
      productDefinitions.map((product) => [
        businessId,
        categoryIds.get(product.category),
        supplierIds.get(product.supplier),
        product.sku,
        product.name,
        product.purchase,
        product.selling,
        0,
        product.reorder,
        'each',
      ]),
    );
    const productIds = new Map(products.map((product) => [product.sku, product.id]));

    const today = new Date();
    const startDay = new Date(Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate() - 364,
    ));
    const random = createRandom(20261204);

    const stockMovements = productDefinitions.map((product) => [
      businessId,
      productIds.get(product.sku),
      'IN',
      500,
      startDay.toISOString(),
      'Opening balance for Power BI sample dataset',
      `PBI-OPENING-${product.sku}`,
    ]);

    for (let month = new Date(startDay); month <= today; month.setUTCMonth(month.getUTCMonth() + 1)) {
      const receiptDate = new Date(Date.UTC(
        month.getUTCFullYear(),
        month.getUTCMonth(),
        10,
        6,
      ));
      if (receiptDate > today || receiptDate < startDay) continue;

      for (const product of productDefinitions) {
        stockMovements.push([
          businessId,
          productIds.get(product.sku),
          'IN',
          randomInteger(random, 12, 35),
          receiptDate.toISOString(),
          'Scheduled sample stock replenishment',
          `PBI-REPLENISH-${product.sku}-${receiptDate.toISOString().slice(0, 7)}`,
        ]);
      }
    }
    await insertRows(
      client,
      'stock_movements',
      ['business_id', 'product_id', 'movement_type', 'quantity', 'movement_date', 'reason', 'reference'],
      stockMovements,
    );

    const salesToInsert = [];
    for (let dayOffset = 0; dayOffset <= 364; dayOffset += 1) {
      const day = new Date(startDay);
      day.setUTCDate(day.getUTCDate() + dayOffset);
      if (day > today) break;

      const count = 1 + (random() < 0.7 ? 1 : 0);
      for (let saleIndex = 0; saleIndex < count; saleIndex += 1) {
        const statusRoll = random();
        const status = statusRoll < 0.02
          ? 'cancelled'
          : statusRoll < 0.04
            ? 'refunded'
            : statusRoll < 0.05
              ? 'pending'
              : 'completed';
        const reference = `PBI-${day.toISOString().slice(0, 10).replaceAll('-', '')}-${saleIndex + 1}`;
        salesToInsert.push([
          businessId,
          reference,
          timestampForDay(day, random),
          status,
        ]);
      }
    }

    const sales = await insertRows(
      client,
      'sales',
      ['business_id', 'sale_reference', 'sale_date', 'status'],
      salesToInsert,
    );
    const salesByReference = new Map(sales.map((sale) => [sale.sale_reference, sale]));
    const itemsToInsert = [];
    const completedItems = [];

    for (const [saleBusinessId, reference, saleDate] of salesToInsert) {
      const sale = salesByReference.get(reference);
      const productCount = randomInteger(random, 1, 4);
      const selectedProducts = new Set();
      while (selectedProducts.size < productCount) {
        selectedProducts.add(randomInteger(random, 0, productDefinitions.length - 1));
      }

      for (const productIndex of selectedProducts) {
        const product = productDefinitions[productIndex];
        const item = [
          saleBusinessId,
          sale.id,
          productIds.get(product.sku),
          randomInteger(random, 1, 5),
          product.selling,
        ];
        itemsToInsert.push(item);
        if (sale.status === 'completed') {
          completedItems.push({
            businessId: saleBusinessId,
            productId: productIds.get(product.sku),
            quantity: item[3],
            saleDate,
            reference: `PBI-SALE-${reference}-${product.sku}`,
          });
        }
      }
    }

    await insertRows(
      client,
      'sale_items',
      ['business_id', 'sale_id', 'product_id', 'quantity', 'unit_selling_price'],
      itemsToInsert,
    );
    await insertRows(
      client,
      'stock_movements',
      ['business_id', 'product_id', 'movement_type', 'quantity', 'movement_date', 'reason', 'reference'],
      completedItems.map((item) => [
        item.businessId,
        item.productId,
        'OUT',
        item.quantity,
        item.saleDate,
        'Completed sample sale',
        item.reference,
      ]),
    );

    const stockSnapshot = await client.query(
      'SELECT id, sku, stock_quantity FROM products WHERE business_id = $1 ORDER BY sku',
      [businessId],
    );
    const closingAdjustments = [];
    for (const [index, product] of productDefinitions.entries()) {
      const current = Number(
        stockSnapshot.rows.find((row) => row.sku === product.sku).stock_quantity,
      );
      const target = index === 0 ? 8 : index === 7 ? 0 : null;
      if (target !== null && current > target) {
        closingAdjustments.push([
          businessId,
          productIds.get(product.sku),
          'OUT',
          current - target,
          today.toISOString(),
          'Sample closing stock-count adjustment',
          `PBI-CLOSING-${product.sku}`,
        ]);
      }
    }
    await insertRows(
      client,
      'stock_movements',
      ['business_id', 'product_id', 'movement_type', 'quantity', 'movement_date', 'reason', 'reference'],
      closingAdjustments,
    );

    await client.query('COMMIT');
    transactionStarted = false;
    console.log(
      `Loaded Power BI sample data: business ${businessId}, ${products.length} products, ${sales.length} sales, ${itemsToInsert.length} sale items, and ${stockMovements.length + completedItems.length + closingAdjustments.length} stock movements.`,
    );
    logDemoAccount(demoAccountCreated);
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Database rollback failed:', rollbackError.code ?? rollbackError.message);
      }
    }
    throw error;
  } finally {
    client.release();
    await closeDatabasePool();
  }
}

seedPowerBiDemo().catch((error) => {
  console.error('Power BI sample data load failed:', error.code ?? error.message);
  process.exitCode = 1;
});
