import { pool } from '../config/database.js';
import {
  buildInventoryAlert,
  dispatchInventoryAlert,
} from './inventory-alert.service.js';

const PRODUCT_COLUMNS = `
  id,
  business_id,
  category_id,
  supplier_id,
  sku,
  name,
  purchase_price,
  selling_price,
  stock_quantity,
  reorder_level,
  unit_of_measure,
  created_at,
  updated_at
`;

const UPDATE_COLUMNS = {
  name: 'name',
  sku: 'sku',
  category_id: 'category_id',
  supplier_id: 'supplier_id',
  purchase_price: 'purchase_price',
  selling_price: 'selling_price',
  reorder_level: 'reorder_level',
  unit_of_measure: 'unit_of_measure',
};

export class ProductReferenceError extends Error {
  constructor(field) {
    super(`Invalid ${field} reference.`);
    this.name = 'ProductReferenceError';
    this.field = field;
  }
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
          'Product transaction rollback failed:',
          rollbackError.code ?? 'unavailable',
        );
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function assertReferences(client, businessId, categoryId, supplierId) {
  const result = await client.query(
    `SELECT
       EXISTS (SELECT 1 FROM businesses WHERE id = $1) AS business_exists,
       EXISTS (
         SELECT 1 FROM categories
         WHERE business_id = $1 AND id = $2
       ) AS category_exists,
       (
         $3::bigint IS NULL
         OR EXISTS (
           SELECT 1 FROM suppliers
           WHERE business_id = $1 AND id = $3
         )
       ) AS supplier_exists`,
    [businessId, categoryId, supplierId],
  );
  const references = result.rows[0];

  if (!references.business_exists) {
    throw new ProductReferenceError('business_id');
  }
  if (!references.category_exists) {
    throw new ProductReferenceError('category_id');
  }
  if (!references.supplier_exists) {
    throw new ProductReferenceError('supplier_id');
  }
}

async function recordStockMovement(
  client,
  businessId,
  productId,
  movementType,
  quantity,
  reason,
) {
  await client.query(
    `INSERT INTO stock_movements
       (business_id, product_id, movement_type, quantity, reason, reference)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      businessId,
      productId,
      movementType,
      quantity,
      reason,
      `product-api:${productId}`,
    ],
  );
}

async function getProduct(client, businessId, productId) {
  const result = await client.query(
    `SELECT ${PRODUCT_COLUMNS}
     FROM products
     WHERE business_id = $1 AND id = $2`,
    [businessId, productId],
  );
  return result.rows[0] ?? null;
}

export async function listProducts(businessId, { page, limit }) {
  const offset = (page - 1) * limit;
  const [products, count] = await Promise.all([
    pool.query(
      `SELECT ${PRODUCT_COLUMNS}
       FROM products
       WHERE business_id = $1
       ORDER BY name, id
       LIMIT $2 OFFSET $3`,
      [businessId, limit, offset],
    ),
    pool.query(
      `SELECT COUNT(*) AS total
       FROM products
       WHERE business_id = $1`,
      [businessId],
    ),
  ]);
  const total = Number(count.rows[0].total);

  return {
    data: products.rows,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function findProduct(businessId, productId) {
  return getProduct(pool, businessId, productId);
}

export async function createProduct(businessId, input) {
  const result = await withTransaction(async (client) => {
    await assertReferences(
      client,
      businessId,
      input.category_id,
      input.supplier_id,
    );

    const result = await client.query(
      `INSERT INTO products
         (business_id, category_id, supplier_id, sku, name,
          purchase_price, selling_price, stock_quantity, reorder_level,
          unit_of_measure)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9)
       RETURNING id`,
      [
        businessId,
        input.category_id,
        input.supplier_id,
        input.sku,
        input.name,
        input.purchase_price,
        input.selling_price,
        input.reorder_level,
        input.unit_of_measure,
      ],
    );
    const productId = result.rows[0].id;

    if (Number(input.stock_quantity) > 0) {
      await recordStockMovement(
        client,
        businessId,
        productId,
        'IN',
        input.stock_quantity,
        'Initial stock recorded during product creation',
      );
    }

    const product = await getProduct(client, businessId, productId);
    return {
      product,
      alert: buildInventoryAlert({
        businessId,
        productId,
        productName: product.name,
        previousStock: null,
        currentStock: product.stock_quantity,
        threshold: product.reorder_level,
        eventId: `product-${productId}-initial`,
      }),
    };
  });

  if (result.alert) await dispatchInventoryAlert(result.alert);
  return result.product;
}

export async function updateProduct(businessId, productId, input) {
  const result = await withTransaction(async (client) => {
    const currentResult = await client.query(
      `SELECT category_id, supplier_id, name, stock_quantity, reorder_level
       FROM products
       WHERE business_id = $1 AND id = $2
       FOR UPDATE`,
      [businessId, productId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      return null;
    }

    const categoryId = Object.hasOwn(input, 'category_id')
      ? input.category_id
      : current.category_id;
    const supplierId = Object.hasOwn(input, 'supplier_id')
      ? input.supplier_id
      : current.supplier_id;
    await assertReferences(client, businessId, categoryId, supplierId);

    const assignments = [];
    const values = [businessId, productId];
    for (const [field, column] of Object.entries(UPDATE_COLUMNS)) {
      if (Object.hasOwn(input, field)) {
        values.push(input[field]);
        assignments.push(`${column} = $${values.length}`);
      }
    }

    if (assignments.length > 0) {
      await client.query(
        `UPDATE products
         SET ${assignments.join(', ')}
         WHERE business_id = $1 AND id = $2`,
        values,
      );
    }

    const product = await getProduct(client, businessId, productId);
    return {
      product,
      alert: buildInventoryAlert({
        businessId,
        productId,
        productName: product.name,
        previousStock: current.stock_quantity,
        previousThreshold: current.reorder_level,
        currentStock: product.stock_quantity,
        threshold: product.reorder_level,
      }),
    };
  });

  if (!result) return null;
  if (result.alert) await dispatchInventoryAlert(result.alert);
  return result.product;
}

export async function deleteProduct(businessId, productId) {
  return withTransaction(async (client) => {
    const currentResult = await client.query(
      `SELECT stock_quantity > 0 AS has_stock
       FROM products
       WHERE business_id = $1 AND id = $2
       FOR UPDATE`,
      [businessId, productId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      return { found: false };
    }
    if (current.has_stock) {
      return { found: true, deleted: false, reason: 'stock_remaining' };
    }

    await client.query(
      'DELETE FROM products WHERE business_id = $1 AND id = $2',
      [businessId, productId],
    );
    return { found: true, deleted: true };
  });
}
