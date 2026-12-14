import { env } from '../config/env.js';
import { closeDatabasePool, pool } from '../config/database.js';
import { buildDemoForecastDataset } from '../services/demo-forecast-dataset.js';

const DEMO_EMAIL = 'demo@inventory.local';
const DEMO_BUSINESS_NAME = 'Power BI Sample Business';
const DEMO_BUSINESS_MARKER = 'power-bi-sample@sample.invalid';
const DEMO_SOURCE_REFERENCE = 'demo-forecast-demand-v1';
const DEMO_SALE_REFERENCE_PREFIX = 'DEMO-FORECAST-V1-';
const DEMO_PRODUCT_COUNT = 12;
const COVERAGE_DAYS = 120;
const localDatabaseHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function assertLocalDemoEnvironment() {
  if (env.nodeEnv !== 'development') {
    throw new Error('Demo forecasting data can only be seeded in development.');
  }
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL is not configured.');
  }
  let host;
  try {
    host = new URL(env.databaseUrl).hostname.toLowerCase();
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!localDatabaseHosts.has(host)) {
    throw new Error('Refusing to seed a non-local database.');
  }
}

function dateDaysAgoUtc(daysAgo) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function chunkRows(rows, size = 500) {
  const chunks = [];
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }
  return chunks;
}

async function insertRows(client, table, columns, rows) {
  if (rows.length === 0) return [];
  const inserted = [];
  for (const chunk of chunkRows(rows)) {
    const values = [];
    const tuples = chunk.map((row) => {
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
    inserted.push(...result.rows);
  }
  return inserted;
}

async function requireDemoBusiness(client) {
  const account = await client.query(
    `SELECT
       u.id::text AS user_id,
       u.is_active AS user_active,
       bm.is_active AS membership_active,
       bm.role,
       b.id::text AS business_id,
       b.name AS business_name,
       b.contact_email
     FROM app_users u
     JOIN business_memberships bm ON bm.user_id = u.id
     JOIN businesses b ON b.id = bm.business_id
     WHERE LOWER(u.email) = LOWER($1)
     ORDER BY b.id`,
    [DEMO_EMAIL],
  );
  if (
    account.rowCount !== 1
    || !account.rows[0].user_active
    || !account.rows[0].membership_active
    || account.rows[0].role !== 'owner'
    || account.rows[0].business_name !== DEMO_BUSINESS_NAME
    || account.rows[0].contact_email !== DEMO_BUSINESS_MARKER
  ) {
    throw new Error(
      'Expected one active owner membership to the marked Power BI sample business; refusing to create or alter any account.',
    );
  }
  return account.rows[0];
}

async function requireDemoProducts(client, businessId) {
  const result = await client.query(
    `SELECT id::text AS product_id, sku, name, selling_price::text AS selling_price
     FROM products
     WHERE business_id = $1
     ORDER BY sku`,
    [businessId],
  );
  if (
    result.rowCount !== DEMO_PRODUCT_COUNT
    || result.rows.some((product) => !product.sku.startsWith('PBI-'))
  ) {
    throw new Error(
      `Expected exactly ${DEMO_PRODUCT_COUNT} existing PBI sample products; refusing to add or change products.`,
    );
  }
  return result.rows;
}

async function requireOnlyMarkedLegacySales(client, businessId) {
  const result = await client.query(
    `SELECT COUNT(*)::int AS unexpected_sales
     FROM sales
     WHERE business_id = $1
       AND data_source = 'business'
       AND sale_reference !~ '^PBI-[0-9]{8}-[12]$'`,
    [businessId],
  );
  if (result.rows[0].unexpected_sales !== 0) {
    throw new Error(
      'The demo business contains unmarked business sales; refusing to add synthetic data to a potentially mixed dataset.',
    );
  }
}

function expectedSaleItems(dataset, productsById) {
  const items = new Map();
  for (const sale of dataset.sales) {
    items.set(
      sale.saleReference,
      sale.items
        .map((item) => ({
          product_id: item.productId,
          quantity: item.quantity,
          unit_selling_price: Number(productsById.get(item.productId).selling_price),
        }))
        .sort((left, right) => (
          BigInt(left.product_id) < BigInt(right.product_id) ? -1 : 1
        )),
    );
  }
  return items;
}

async function validateExistingSyntheticSales(
  client,
  businessId,
  dataset,
  productsById,
) {
  const existing = await client.query(
    `SELECT
       s.id::text AS sale_id,
       s.sale_reference,
       (s.sale_date AT TIME ZONE 'UTC')::date::text AS sale_date,
       s.status,
       s.data_source,
       s.source_reference,
       si.product_id::text AS product_id,
       si.quantity::numeric::text AS quantity,
       si.unit_selling_price::numeric::text AS unit_selling_price
     FROM sales s
     LEFT JOIN sale_items si
       ON si.business_id = s.business_id
      AND si.sale_id = s.id
     WHERE s.business_id = $1
       AND s.source_reference = $2
       AND (s.sale_date AT TIME ZONE 'UTC')::date BETWEEN $3::date AND $4::date
     ORDER BY s.sale_reference, si.product_id`,
    [businessId, DEMO_SOURCE_REFERENCE, dataset.firstDate, dataset.lastDate],
  );
  const expectedItems = expectedSaleItems(dataset, productsById);
  const actualSales = new Map();
  for (const row of existing.rows) {
    if (
      row.data_source !== 'synthetic_demo'
      || row.status !== 'completed'
      || row.sale_reference !== `${DEMO_SALE_REFERENCE_PREFIX}${row.sale_date.replaceAll('-', '')}`
      || !expectedItems.has(row.sale_reference)
    ) {
      throw new Error('Existing synthetic demo sales conflict with the expected dataset; no rows were changed.');
    }
    if (!actualSales.has(row.sale_reference)) {
      actualSales.set(row.sale_reference, {
        saleId: row.sale_id,
        items: [],
      });
    }
    if (row.product_id !== null) {
      actualSales.get(row.sale_reference).items.push({
        product_id: row.product_id,
        quantity: Number(row.quantity),
        unit_selling_price: Number(row.unit_selling_price),
      });
    }
  }

  for (const [saleReference, sale] of actualSales) {
    const expected = expectedItems.get(saleReference);
    if (JSON.stringify(sale.items) !== JSON.stringify(expected)) {
      throw new Error(`Synthetic demo sale ${saleReference} does not match the generated dataset.`);
    }
  }

  return actualSales;
}

async function seedDemoForecastData() {
  assertLocalDemoEnvironment();
  if (!pool) throw new Error('DATABASE_URL is not configured.');
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query('SELECT pg_advisory_xact_lock($1)', [184627394]);

    const account = await requireDemoBusiness(client);
    const { business_id: businessId, user_id: userId } = account;
    const products = await requireDemoProducts(client, businessId);
    await requireOnlyMarkedLegacySales(client, businessId);

    const endDate = dateDaysAgoUtc(1);
    const dataset = buildDemoForecastDataset(products, endDate, COVERAGE_DAYS);
    const productsById = new Map(
      products.map((product) => [product.product_id, product]),
    );
    const actualSales = await validateExistingSyntheticSales(
      client,
      businessId,
      dataset,
      productsById,
    );

    const coverageResult = await client.query(
      `SELECT coverage_date::text AS coverage_date, coverage_status,
              data_source, source_reference
       FROM business_daily_sales_coverage
       WHERE business_id = $1
         AND coverage_date BETWEEN $2::date AND $3::date
       ORDER BY coverage_date`,
      [businessId, dataset.firstDate, dataset.lastDate],
    );
    const existingCoverage = new Map();
    for (const row of coverageResult.rows) {
      if (
        row.coverage_status !== 'complete'
        || row.data_source !== 'synthetic_demo'
        || row.source_reference !== DEMO_SOURCE_REFERENCE
      ) {
        throw new Error(
          `Coverage for ${row.coverage_date} belongs to another source; refusing to overwrite it.`,
        );
      }
      existingCoverage.set(row.coverage_date, true);
    }

    const missingSales = dataset.sales.filter(
      (sale) => !actualSales.has(sale.saleReference),
    );
    const insertedSales = await insertRows(
      client,
      'sales',
      [
        'business_id',
        'sale_reference',
        'sale_date',
        'status',
        'data_source',
        'source_reference',
      ],
      missingSales.map((sale) => [
        businessId,
        sale.saleReference,
        `${sale.date}T12:00:00.000Z`,
        'completed',
        'synthetic_demo',
        DEMO_SOURCE_REFERENCE,
      ]),
    );
    const saleIds = new Map(Array.from(actualSales.entries(), ([reference, sale]) => [
      reference,
      sale.saleId,
    ]));
    for (const sale of insertedSales) {
      saleIds.set(sale.sale_reference, String(sale.id));
    }

    const missingItems = missingSales.flatMap((sale) => (
      sale.items.map((item) => [
        businessId,
        saleIds.get(sale.saleReference),
        item.productId,
        item.quantity,
        productsById.get(item.productId).selling_price,
      ])
    ));
    await insertRows(
      client,
      'sale_items',
      ['business_id', 'sale_id', 'product_id', 'quantity', 'unit_selling_price'],
      missingItems,
    );

    const missingCoverageDays = dataset.coverageDays.filter(
      (day) => !existingCoverage.has(day),
    );
    await insertRows(
      client,
      'business_daily_sales_coverage',
      [
        'business_id',
        'coverage_date',
        'coverage_status',
        'data_source',
        'source_reference',
        'verified_by',
      ],
      missingCoverageDays.map((day) => [
        businessId,
        day,
        'complete',
        'synthetic_demo',
        DEMO_SOURCE_REFERENCE,
        userId,
      ]),
    );

    const coverageCheck = await client.query(
      `SELECT COUNT(*)::int AS days,
              COUNT(*) FILTER (
                WHERE coverage_status <> 'complete'
                   OR data_source <> 'synthetic_demo'
                   OR source_reference <> $4
              )::int AS invalid_days,
              MIN(coverage_date)::text AS first_date,
              MAX(coverage_date)::text AS last_date
       FROM business_daily_sales_coverage
       WHERE business_id = $1
         AND coverage_date BETWEEN $2::date AND $3::date`,
      [businessId, dataset.firstDate, dataset.lastDate, DEMO_SOURCE_REFERENCE],
    );
    const verifiedCoverage = coverageCheck.rows[0];
    if (
      verifiedCoverage.days !== COVERAGE_DAYS
      || verifiedCoverage.invalid_days !== 0
      || verifiedCoverage.first_date !== dataset.firstDate
      || verifiedCoverage.last_date !== dataset.lastDate
    ) {
      throw new Error('Synthetic coverage verification failed; transaction rolled back.');
    }

    await client.query('COMMIT');
    transactionStarted = false;
    console.log(JSON.stringify({
      status: missingSales.length || missingCoverageDays.length ? 'seeded' : 'already_current',
      business_id: businessId,
      products: products.length,
      coverage_days: COVERAGE_DAYS,
      first_date: dataset.firstDate,
      last_date: dataset.lastDate,
      synthetic_sales_added: insertedSales.length,
      coverage_days_added: missingCoverageDays.length,
      positive_days_by_product: dataset.positiveDaysByProduct,
      source_reference: DEMO_SOURCE_REFERENCE,
    }));
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Demo forecast seed rollback failed:', rollbackError.code ?? rollbackError.name);
      }
    }
    throw error;
  } finally {
    client.release();
    await closeDatabasePool();
  }
}

seedDemoForecastData().catch((error) => {
  console.error('Demo forecast data seed failed:', error.code ?? error.message);
  process.exitCode = 1;
});
