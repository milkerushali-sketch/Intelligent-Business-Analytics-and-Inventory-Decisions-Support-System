import { pool } from '../config/database.js';

const ALERT_PRODUCT_COLUMNS = `
  p.id,
  p.name,
  p.sku,
  p.stock_quantity,
  p.reorder_level,
  c.name AS category_name,
  s.name AS supplier_name,
  p.updated_at
`;

const ALERT_STATUS = `CASE
  WHEN p.stock_quantity = 0 THEN 'OUT_OF_STOCK'
  WHEN p.stock_quantity <= p.reorder_level THEN 'LOW_STOCK'
  ELSE 'NORMAL'
END`;

async function listAlertProducts(businessId, pagination, condition, orderBy) {
  const offset = (pagination.page - 1) * pagination.limit;
  const [products, count] = await Promise.all([
    pool.query(
      `SELECT ${ALERT_PRODUCT_COLUMNS}, ${ALERT_STATUS} AS status
       FROM products p
       JOIN categories c
         ON c.business_id = p.business_id
        AND c.id = p.category_id
       LEFT JOIN suppliers s
         ON s.business_id = p.business_id
        AND s.id = p.supplier_id
       WHERE p.business_id = $1 AND ${condition}
       ORDER BY ${orderBy}
       LIMIT $2 OFFSET $3`,
      [businessId, pagination.limit, offset],
    ),
    pool.query(
      `SELECT COUNT(*) AS total
       FROM products p
       WHERE p.business_id = $1 AND ${condition}`,
      [businessId],
    ),
  ]);
  const total = Number(count.rows[0].total);

  return {
    data: products.rows,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    },
  };
}

export async function listLowStockProducts(businessId, pagination) {
  return listAlertProducts(
    businessId,
    pagination,
    'p.stock_quantity > 0 AND p.stock_quantity <= p.reorder_level',
    `p.stock_quantity / NULLIF(p.reorder_level, 0) ASC,
     p.stock_quantity ASC,
     p.updated_at ASC,
     p.id ASC`,
  );
}

export async function listOutOfStockProducts(businessId, pagination) {
  return listAlertProducts(
    businessId,
    pagination,
    'p.stock_quantity = 0',
    'p.updated_at ASC, p.id ASC',
  );
}

export async function getAlertSummary(businessId) {
  const result = await pool.query(
    `SELECT
       COUNT(*) AS total_active_products,
       COUNT(*) FILTER (
         WHERE stock_quantity > 0 AND stock_quantity <= reorder_level
       ) AS total_low_stock_products,
       COUNT(*) FILTER (WHERE stock_quantity = 0)
         AS total_out_of_stock_products,
       COUNT(*) FILTER (WHERE stock_quantity <= reorder_level)
         AS total_requiring_replenishment,
       MAX(updated_at) AS last_updated_at
     FROM products
     WHERE business_id = $1`,
    [businessId],
  );
  const summary = result.rows[0];

  return {
    total_active_products: Number(summary.total_active_products),
    total_low_stock_products: Number(summary.total_low_stock_products),
    total_out_of_stock_products: Number(summary.total_out_of_stock_products),
    total_requiring_replenishment: Number(summary.total_requiring_replenishment),
    last_updated_at: summary.last_updated_at,
  };
}

export async function getProductAlert(businessId, productId) {
  const result = await pool.query(
    `SELECT
       ${ALERT_PRODUCT_COLUMNS},
       ${ALERT_STATUS} AS status
     FROM products p
     JOIN categories c
       ON c.business_id = p.business_id
      AND c.id = p.category_id
     LEFT JOIN suppliers s
       ON s.business_id = p.business_id
      AND s.id = p.supplier_id
     WHERE p.business_id = $1 AND p.id = $2`,
    [businessId, productId],
  );

  return result.rows[0] ?? null;
}
