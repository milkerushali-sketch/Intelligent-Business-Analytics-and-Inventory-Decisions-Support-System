import { pool } from '../config/database.js';
import {
  buildInventoryAlert,
  dispatchInventoryAlert,
} from './inventory-alert.service.js';

const MOVEMENT_COLUMNS = `
  sm.id,
  sm.business_id,
  sm.product_id,
  sm.movement_type,
  sm.quantity,
  sm.movement_date,
  sm.reason,
  sm.reference,
  sm.created_at,
  p.name AS product_name,
  p.sku AS product_sku,
  p.unit_of_measure
`;

export class InsufficientStockError extends Error {
  constructor() {
    super('Insufficient stock for stock-out movement.');
    this.name = 'InsufficientStockError';
  }
}

function toMilliUnits(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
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
          'Stock movement transaction rollback failed:',
          rollbackError.code ?? 'unavailable',
        );
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function findMovement(client, businessId, movementId) {
  const result = await client.query(
    `SELECT ${MOVEMENT_COLUMNS}
     FROM stock_movements sm
     JOIN products p
       ON p.business_id = sm.business_id
      AND p.id = sm.product_id
     WHERE sm.business_id = $1 AND sm.id = $2`,
    [businessId, movementId],
  );
  return result.rows[0] ?? null;
}

async function queryMovements(queryable, businessId, pagination, filters) {
  const conditions = ['sm.business_id = $1'];
  const values = [businessId];

  for (const [field, value, operator] of [
    ['sm.product_id', filters.productId, '='],
    ['sm.movement_type', filters.movementType, '='],
    ['sm.movement_date', filters.startDate, '>='],
    ['sm.movement_date', filters.endDate, '<='],
  ]) {
    if (value !== undefined) {
      values.push(value);
      conditions.push(`${field} ${operator} $${values.length}`);
    }
  }

  const whereClause = conditions.join(' AND ');
  const offset = (pagination.page - 1) * pagination.limit;
  const [movements, count] = await Promise.all([
    queryable.query(
      `SELECT ${MOVEMENT_COLUMNS}
       FROM stock_movements sm
       JOIN products p
         ON p.business_id = sm.business_id
        AND p.id = sm.product_id
       WHERE ${whereClause}
       ORDER BY sm.movement_date DESC, sm.id DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pagination.limit, offset],
    ),
    queryable.query(
      `SELECT COUNT(*) AS total
       FROM stock_movements sm
       WHERE ${whereClause}`,
      values,
    ),
  ]);
  const total = Number(count.rows[0].total);
  return {
    data: movements.rows,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    },
  };
}

export async function createStockMovement(businessId, input) {
  const result = await withTransaction(async (client) => {
    const productResult = await client.query(
      `SELECT id, name, stock_quantity, reorder_level
       FROM products
       WHERE business_id = $1 AND id = $2
       FOR UPDATE`,
      [businessId, input.product_id],
    );
    const product = productResult.rows[0];
    if (!product) {
      return null;
    }

    const previousStock = product.stock_quantity;
    const currentQuantity = toMilliUnits(previousStock);
    const requestedQuantity = toMilliUnits(input.quantity);
    if (input.movement_type === 'OUT' && requestedQuantity > currentQuantity) {
      throw new InsufficientStockError();
    }

    const expectedStock = input.movement_type === 'IN'
      ? currentQuantity + requestedQuantity
      : currentQuantity - requestedQuantity;

    const inserted = await client.query(
      `INSERT INTO stock_movements
         (business_id, product_id, movement_type, quantity, movement_date, reason, reference)
       VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, CURRENT_TIMESTAMP), $6, $7)
       RETURNING id`,
      [
        businessId,
        input.product_id,
        input.movement_type,
        input.quantity,
        input.movement_date ?? null,
        input.reason ?? null,
        input.reference ?? null,
      ],
    );

    const movement = await findMovement(client, businessId, inserted.rows[0].id);
    const updatedProduct = await client.query(
      `SELECT stock_quantity
       FROM products
       WHERE business_id = $1 AND id = $2`,
      [businessId, input.product_id],
    );
    const updatedStock = updatedProduct.rows[0].stock_quantity;
    if (toMilliUnits(updatedStock) !== expectedStock) {
      throw new Error('Stock movement trigger produced an unexpected stock quantity.');
    }

    return {
      response: {
        data: movement,
        stock: {
          previous_quantity: previousStock,
          updated_quantity: updatedStock,
        },
      },
      alert: buildInventoryAlert({
        businessId,
        productId: product.id,
        productName: product.name,
        previousStock,
        currentStock: updatedStock,
        threshold: product.reorder_level,
        eventId: `stock-movement-${movement.id}`,
      }),
    };
  });

  if (!result) return null;
  if (result.alert) await dispatchInventoryAlert(result.alert);
  return result.response;
}

export async function listStockMovements(businessId, pagination, filters) {
  return queryMovements(pool, businessId, pagination, filters);
}

export async function getStockMovement(businessId, movementId) {
  return findMovement(pool, businessId, movementId);
}

export async function listProductStockMovements(
  businessId,
  productId,
  pagination,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const productResult = await client.query(
      `SELECT 1 FROM products WHERE business_id = $1 AND id = $2`,
      [businessId, productId],
    );
    if (productResult.rowCount === 0) {
      await client.query('COMMIT');
      return null;
    }

    const result = await queryMovements(
      client,
      businessId,
      pagination,
      { productId },
    );
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error(
        'Product stock history rollback failed:',
        rollbackError.code ?? 'unavailable',
      );
    }
    throw error;
  } finally {
    client.release();
  }
}
