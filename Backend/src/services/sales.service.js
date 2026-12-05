import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';
import {
  buildInventoryAlert,
  dispatchInventoryAlert,
} from './inventory-alert.service.js';

function toMilliUnits(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

function fromMilliUnits(value) {
  return `${value / 1000n}.${String(value % 1000n).padStart(3, '0')}`;
}

function compareIds(left, right) {
  const leftId = BigInt(left);
  const rightId = BigInt(right);
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

async function withTransaction(operation) {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error(
          'Sale transaction rollback failed:',
          rollbackError.code ?? 'unavailable',
        );
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function findSale(queryable, businessId, saleId) {
  const saleResult = await queryable.query(
    `SELECT
       id,
       business_id,
       sale_reference,
       sale_date,
       notes,
       total_amount,
       status,
       created_at,
       updated_at
     FROM sales
     WHERE business_id = $1 AND id = $2`,
    [businessId, saleId],
  );
  const sale = saleResult.rows[0];
  if (!sale) return null;

  const itemsResult = await queryable.query(
    `SELECT
       si.id,
       si.product_id,
       p.name AS product_name,
       p.sku AS product_sku,
       p.unit_of_measure,
       si.quantity,
       si.unit_selling_price,
       si.line_total
     FROM sale_items si
     JOIN products p
       ON p.business_id = si.business_id
      AND p.id = si.product_id
     WHERE si.business_id = $1 AND si.sale_id = $2
     ORDER BY si.id`,
    [businessId, saleId],
  );

  return { ...sale, items: itemsResult.rows };
}

export class SaleProductsNotFoundError extends Error {
  constructor(productIds) {
    super('One or more products were not found in this business.');
    this.name = 'SaleProductsNotFoundError';
    this.productIds = productIds;
  }
}

export class InsufficientSaleStockError extends Error {
  constructor(productId, available, requested) {
    super('Insufficient stock for one or more sale items.');
    this.name = 'InsufficientSaleStockError';
    this.productId = productId;
    this.available = available;
    this.requested = requested;
  }
}

export async function createSale(input) {
  const result = await withTransaction(async (client) => {
    const quantitiesByProduct = new Map();
    for (const item of input.items) {
      const current = quantitiesByProduct.get(item.product_id) ?? 0n;
      quantitiesByProduct.set(
        item.product_id,
        current + toMilliUnits(item.quantity),
      );
    }
    const items = [...quantitiesByProduct.entries()]
      .map(([product_id, quantity]) => ({
        product_id,
        quantity: fromMilliUnits(quantity),
      }));
    const productIds = items
      .map((item) => item.product_id)
      .sort(compareIds);
    const productsResult = await client.query(
      `SELECT id, name, stock_quantity, reorder_level, selling_price
       FROM products
       WHERE business_id = $1 AND id = ANY($2::bigint[])
       ORDER BY id
       FOR UPDATE`,
      [input.businessId, productIds],
    );
    const productsById = new Map(
      productsResult.rows.map((product) => [String(product.id), product]),
    );
    const missingProductIds = productIds.filter((id) => !productsById.has(id));
    if (missingProductIds.length > 0) {
      throw new SaleProductsNotFoundError(missingProductIds);
    }

    for (const item of items) {
      const product = productsById.get(item.product_id);
      const available = toMilliUnits(product.stock_quantity);
      const requested = toMilliUnits(item.quantity);
      if (requested > available) {
        throw new InsufficientSaleStockError(
          item.product_id,
          product.stock_quantity,
          item.quantity,
        );
      }
    }

    const saleReference = `SALE-${randomUUID()}`;
    const saleResult = await client.query(
      `INSERT INTO sales (business_id, sale_reference, notes, status)
       VALUES ($1, $2, $3, 'completed')
       RETURNING id`,
      [input.businessId, saleReference, input.notes],
    );
    const saleId = saleResult.rows[0].id;

    await client.query(
      `INSERT INTO sale_items
         (business_id, sale_id, product_id, quantity, unit_selling_price)
       SELECT $1, $2, item.product_id, item.quantity, p.selling_price
       FROM unnest($3::bigint[], $4::numeric[])
         AS item(product_id, quantity)
       JOIN products p
         ON p.business_id = $1
        AND p.id = item.product_id`,
      [
        input.businessId,
        saleId,
        items.map((item) => item.product_id),
        items.map((item) => item.quantity),
      ],
    );

    const insertedMovements = await client.query(
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, reason, reference)
       SELECT $1, item.product_id, 'OUT', item.quantity, 'Sale transaction', $2
       FROM unnest($3::bigint[], $4::numeric[])
         AS item(product_id, quantity)
       RETURNING id, product_id`,
      [
        input.businessId,
        saleReference,
        items.map((item) => item.product_id),
        items.map((item) => item.quantity),
      ],
    );

    const itemsByProduct = new Map(
      items.map((item) => [item.product_id, item]),
    );
    const alerts = insertedMovements.rows.flatMap((movement) => {
      const product = productsById.get(String(movement.product_id));
      const item = itemsByProduct.get(String(movement.product_id));
      const currentStock = fromMilliUnits(
        toMilliUnits(product.stock_quantity) - toMilliUnits(item.quantity),
      );
      const alert = buildInventoryAlert({
        businessId: input.businessId,
        productId: product.id,
        productName: product.name,
        previousStock: product.stock_quantity,
        currentStock,
        threshold: product.reorder_level,
        eventId: `stock-movement-${movement.id}`,
      });
      return alert ? [alert] : [];
    });

    return {
      sale: await findSale(client, input.businessId, saleId),
      alerts,
    };
  });

  await Promise.all(result.alerts.map((alert) => dispatchInventoryAlert(alert)));
  return result.sale;
}

export async function listSales(businessId, pagination, filters) {
  const conditions = ['s.business_id = $1'];
  const values = [businessId];

  for (const [column, value, operator] of [
    ['s.id', filters.saleId, '='],
    ['s.sale_date', filters.startDate, '>='],
    ['s.sale_date', filters.endDate, '<='],
  ]) {
    if (value !== undefined) {
      values.push(value);
      conditions.push(`${column} ${operator} $${values.length}`);
    }
  }

  const whereClause = conditions.join(' AND ');
  const offset = (pagination.page - 1) * pagination.limit;
  const [sales, count] = await Promise.all([
    pool.query(
      `SELECT
         s.id,
         s.sale_reference,
         s.sale_date,
         s.notes,
         s.total_amount,
         s.status,
         (SELECT COUNT(*)
          FROM sale_items si
          WHERE si.business_id = s.business_id AND si.sale_id = s.id) AS item_count
       FROM sales s
       WHERE ${whereClause}
       ORDER BY s.sale_date DESC, s.id DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pagination.limit, offset],
    ),
    pool.query(
      `SELECT COUNT(*) AS total
       FROM sales s
       WHERE ${whereClause}`,
      values,
    ),
  ]);
  const total = Number(count.rows[0].total);

  return {
    data: sales.rows,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    },
  };
}

export async function getSale(businessId, saleId) {
  return findSale(pool, businessId, saleId);
}

export async function getSalesSummary(businessId) {
  const result = await pool.query(
    `SELECT
       COUNT(*) AS total_sales,
       COUNT(*) FILTER (WHERE status = 'completed') AS completed_sales,
       COALESCE(
         SUM(total_amount) FILTER (WHERE status = 'completed'),
         0
       ) AS total_revenue,
       COALESCE(
         ROUND(AVG(total_amount) FILTER (WHERE status = 'completed'), 2),
         0
       ) AS average_sale_value,
       COUNT(*) FILTER (
         WHERE status = 'completed'
           AND sale_date >= CURRENT_DATE
           AND sale_date < CURRENT_DATE + INTERVAL '1 day'
       ) AS completed_sales_today,
       COUNT(*) FILTER (
         WHERE status = 'completed'
           AND sale_date >= DATE_TRUNC('month', CURRENT_DATE)
           AND sale_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month'
       ) AS completed_sales_this_month
     FROM sales
     WHERE business_id = $1`,
    [businessId],
  );
  const summary = result.rows[0];

  return {
    total_sales: Number(summary.total_sales),
    completed_sales: Number(summary.completed_sales),
    total_revenue: summary.total_revenue,
    average_sale_value: summary.average_sale_value,
    completed_sales_today: Number(summary.completed_sales_today),
    completed_sales_this_month: Number(summary.completed_sales_this_month),
  };
}
