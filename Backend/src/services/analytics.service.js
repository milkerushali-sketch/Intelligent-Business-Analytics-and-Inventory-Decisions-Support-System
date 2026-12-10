import { pool } from '../config/database.js';

function dateConditions(alias, businessId, filters) {
  const conditions = [`${alias}.business_id = $1`];
  const values = [businessId];
  if (filters.startDate) {
    values.push(filters.startDate);
    conditions.push(`${alias}.sale_date >= $${values.length}::date`);
  }
  if (filters.endDate) {
    values.push(filters.endDate);
    conditions.push(
      `${alias}.sale_date < $${values.length}::date + INTERVAL '1 day'`,
    );
  }
  return {
    clause: conditions.join('\n       AND '),
    values,
  };
}

function movementDateConditions(businessId, filters) {
  const conditions = ['sm.business_id = $1'];
  const values = [businessId];
  if (filters.startDate) {
    values.push(filters.startDate);
    conditions.push(`sm.movement_date >= $${values.length}::date`);
  }
  if (filters.endDate) {
    values.push(filters.endDate);
    conditions.push(
      `sm.movement_date < $${values.length}::date + INTERVAL '1 day'`,
    );
  }
  return {
    clause: conditions.join('\n       AND '),
    values,
  };
}

function toPagination(pagination, total) {
  return {
    page: pagination.page,
    limit: pagination.limit,
    total,
    totalPages: Math.ceil(total / pagination.limit),
  };
}

function getPreviousPeriod(filters) {
  if (!filters.startDate || !filters.endDate) return null;

  const start = new Date(`${filters.startDate}T00:00:00.000Z`);
  const end = new Date(`${filters.endDate}T00:00:00.000Z`);
  const dayMilliseconds = 24 * 60 * 60 * 1000;
  const dayCount = Math.floor((end.getTime() - start.getTime()) / dayMilliseconds) + 1;
  const previousEnd = new Date(start.getTime() - dayMilliseconds);
  const previousStart = new Date(previousEnd.getTime() - (dayCount - 1) * dayMilliseconds);
  if (previousStart.getUTCFullYear() < 1) return null;

  return {
    startDate: previousStart.toISOString().slice(0, 10),
    endDate: previousEnd.toISOString().slice(0, 10),
  };
}

export async function getAnalyticsOverview(businessId, filters, queryable = pool) {
  const condition = dateConditions('s', businessId, filters);
  const previousPeriod = getPreviousPeriod(filters);
  const previousPeriodQuery = previousPeriod
    ? `SELECT
         COUNT(*) FILTER (WHERE status = 'completed') AS completed_sales,
         COALESCE(
           SUM(total_amount) FILTER (WHERE status = 'completed'),
           0
         ) AS completed_sales_revenue
       FROM sales s
       WHERE s.business_id = $1
         AND s.sale_date >= $2::date - ($3::date - $2::date + 1)
         AND s.sale_date < $2::date`
    : `SELECT
         NULL::bigint AS completed_sales,
         NULL::numeric AS completed_sales_revenue`;
  const result = await queryable.query(
    `WITH inventory AS (
       SELECT
         COUNT(*) AS total_products,
         COALESCE(SUM(stock_quantity), 0) AS total_stock_units,
         COUNT(*) FILTER (
           WHERE stock_quantity > 0 AND stock_quantity <= reorder_level
         ) AS low_stock_products,
         COUNT(*) FILTER (WHERE stock_quantity = 0) AS out_of_stock_products,
         COUNT(*) FILTER (WHERE stock_quantity <= reorder_level)
           AS products_requiring_replenishment,
         COALESCE(SUM(stock_quantity * purchase_price), 0)
           AS purchase_cost_value,
         COALESCE(SUM(stock_quantity * selling_price), 0)
           AS potential_selling_value
       FROM products
       WHERE business_id = $1
     ),
     period_sales AS (
       SELECT
         COUNT(*) AS sales_records,
         COUNT(*) FILTER (WHERE status = 'completed') AS completed_sales,
         COALESCE(
           SUM(total_amount) FILTER (WHERE status = 'completed'),
           0
         ) AS completed_sales_revenue,
         ROUND(AVG(total_amount) FILTER (WHERE status = 'completed'), 2)
           AS average_transaction_value
       FROM sales s
       WHERE ${condition.clause}
     ),
     previous_period_sales AS (${previousPeriodQuery})
     SELECT
       b.currency_code,
       inventory.*,
       period_sales.*,
       previous_period_sales.completed_sales AS previous_completed_sales,
       previous_period_sales.completed_sales_revenue AS previous_completed_sales_revenue,
       CASE
         WHEN previous_period_sales.completed_sales > 0
           AND previous_period_sales.completed_sales_revenue > 0
         THEN ROUND(
           (
             (period_sales.completed_sales_revenue
               - previous_period_sales.completed_sales_revenue)
             / previous_period_sales.completed_sales_revenue
           ) * 100,
           2
         )
         ELSE NULL
       END AS revenue_growth_percent
     FROM businesses b
     CROSS JOIN inventory
     CROSS JOIN period_sales
     CROSS JOIN previous_period_sales
     WHERE b.id = $1`,
    condition.values,
  );

  if (result.rowCount === 0) return null;
  const row = result.rows[0];
  return {
    currency_code: row.currency_code.trim(),
    total_products: Number(row.total_products),
    total_stock_units: row.total_stock_units,
    low_stock_products: Number(row.low_stock_products),
    out_of_stock_products: Number(row.out_of_stock_products),
    products_requiring_replenishment: Number(row.products_requiring_replenishment),
    inventory_purchase_cost_value: row.purchase_cost_value,
    inventory_potential_selling_value: row.potential_selling_value,
    sales_records: Number(row.sales_records),
    completed_sales: Number(row.completed_sales),
    completed_sales_revenue: row.completed_sales_revenue,
    average_transaction_value: row.average_transaction_value,
    previous_period: previousPeriod
      ? {
          start_date: previousPeriod.startDate,
          end_date: previousPeriod.endDate,
          completed_sales: Number(row.previous_completed_sales),
          revenue: row.previous_completed_sales_revenue,
        }
      : null,
    revenue_growth_percent: row.revenue_growth_percent,
    period: {
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
    },
  };
}

export async function getSalesTrends(businessId, filters, queryable = pool) {
  const condition = dateConditions('s', businessId, filters);
  const granularityPosition = condition.values.length + 1;
  const result = await queryable.query(
    `SELECT
       (DATE_TRUNC($${granularityPosition}::text, s.sale_date)::date)::text AS period_start,
       COUNT(*) AS completed_sales,
       SUM(s.total_amount) AS revenue,
       ROUND(AVG(s.total_amount), 2) AS average_transaction_value
     FROM sales s
     WHERE ${condition.clause}
       AND s.status = 'completed'
     GROUP BY DATE_TRUNC($${granularityPosition}::text, s.sale_date)
     ORDER BY period_start`,
    [...condition.values, filters.granularity],
  );
  return {
    granularity: filters.granularity,
    period: {
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
    },
    data: result.rows.map((row) => ({
      period_start: row.period_start,
      completed_sales: Number(row.completed_sales),
      revenue: row.revenue,
      average_transaction_value: row.average_transaction_value,
    })),
  };
}

export async function getTopProducts(
  businessId,
  filters,
  pagination,
  queryable = pool,
) {
  const condition = dateConditions('s', businessId, filters);
  const sortByPosition = condition.values.length + 1;
  const limitPosition = sortByPosition + 1;
  const offsetPosition = sortByPosition + 2;
  const [products, count] = await Promise.all([
    queryable.query(
      `WITH product_sales AS (
         SELECT
           si.business_id,
           si.product_id,
           SUM(si.quantity) AS quantity_sold,
           SUM(si.line_total) AS sales_revenue
         FROM sale_items si
         JOIN sales s
           ON s.business_id = si.business_id
          AND s.id = si.sale_id
         WHERE s.status = 'completed'
           AND ${condition.clause}
         GROUP BY si.business_id, si.product_id
       )
       SELECT
         p.id AS product_id,
         p.name AS product_name,
         p.sku,
         c.name AS category_name,
         COALESCE(ps.quantity_sold, 0) AS quantity_sold,
         COALESCE(ps.sales_revenue, 0) AS sales_revenue,
         CASE
           WHEN SUM(COALESCE(ps.sales_revenue, 0)) OVER () > 0
           THEN ROUND(
             COALESCE(ps.sales_revenue, 0) * 100
               / SUM(COALESCE(ps.sales_revenue, 0)) OVER (),
             2
           )
           ELSE NULL
         END AS revenue_contribution_percent
       FROM products p
       JOIN categories c
         ON c.business_id = p.business_id
        AND c.id = p.category_id
       LEFT JOIN product_sales ps
         ON ps.business_id = p.business_id
        AND ps.product_id = p.id
       WHERE p.business_id = $1
       ORDER BY
         CASE WHEN $${sortByPosition} = 'quantity' THEN COALESCE(ps.quantity_sold, 0) END DESC NULLS LAST,
         CASE WHEN $${sortByPosition} = 'fast_moving' THEN COALESCE(ps.quantity_sold, 0) END DESC NULLS LAST,
         CASE WHEN $${sortByPosition} = 'slow_moving' THEN COALESCE(ps.quantity_sold, 0) END ASC NULLS LAST,
         CASE WHEN $${sortByPosition} = 'revenue' THEN COALESCE(ps.sales_revenue, 0) END DESC NULLS LAST,
         CASE WHEN $${sortByPosition} != 'slow_moving' THEN COALESCE(ps.sales_revenue, 0) END DESC,
         CASE WHEN $${sortByPosition} != 'slow_moving' THEN COALESCE(ps.quantity_sold, 0) END DESC,
         p.id ASC
       LIMIT $${limitPosition} OFFSET $${offsetPosition}`,
      [
        ...condition.values,
        filters.sortBy,
        pagination.limit,
        (pagination.page - 1) * pagination.limit,
      ],
    ),
    queryable.query(
      'SELECT COUNT(*) AS total FROM products WHERE business_id = $1',
      [businessId],
    ),
  ]);
  const total = Number(count.rows[0].total);
  return {
    data: products.rows,
    pagination: toPagination(pagination, total),
    sort_by: filters.sortBy,
    ranking_basis: ['fast_moving', 'slow_moving'].includes(filters.sortBy)
      ? 'completed_sale_units'
      : undefined,
    period: {
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
    },
  };
}

export async function getCategoryPerformance(
  businessId,
  filters,
  pagination,
  queryable = pool,
) {
  const condition = dateConditions('asi', businessId, filters);
  const limitPosition = condition.values.length + 1;
  const offsetPosition = condition.values.length + 2;
  const [categories, count] = await Promise.all([
    queryable.query(
      `WITH category_performance AS (
         SELECT
           asi.category_id,
           asi.category_name,
           SUM(asi.quantity) AS quantity_sold,
           SUM(asi.line_total) AS sales_revenue
         FROM analytics_sale_items_v asi
         WHERE ${condition.clause}
         GROUP BY asi.category_id, asi.category_name
       )
       SELECT
         category_id,
         category_name,
         quantity_sold,
         sales_revenue,
         ROUND(
           sales_revenue * 100 / NULLIF(SUM(sales_revenue) OVER (), 0),
           2
         ) AS revenue_contribution_percent
       FROM category_performance
       ORDER BY sales_revenue DESC, quantity_sold DESC, category_id
       LIMIT $${limitPosition} OFFSET $${offsetPosition}`,
      [
        ...condition.values,
        pagination.limit,
        (pagination.page - 1) * pagination.limit,
      ],
    ),
    queryable.query(
      `SELECT COUNT(DISTINCT asi.category_id) AS total
       FROM analytics_sale_items_v asi
       WHERE ${condition.clause}`,
      condition.values,
    ),
  ]);
  return {
    data: categories.rows,
    pagination: toPagination(pagination, Number(count.rows[0].total)),
    period: {
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
    },
  };
}

export async function getInventoryAnalytics(
  businessId,
  filters,
  pagination,
  queryable = pool,
) {
  const offset = (pagination.page - 1) * pagination.limit;
  const [summary, products, count] = await Promise.all([
    queryable.query(
      `SELECT
         b.currency_code,
         COUNT(p.id) AS total_products,
         COALESCE(SUM(p.stock_quantity), 0) AS total_stock_units,
         COUNT(*) FILTER (
           WHERE p.stock_quantity > 0 AND p.stock_quantity <= p.reorder_level
         ) AS low_stock_products,
         COUNT(p.id) FILTER (WHERE p.stock_quantity = 0) AS out_of_stock_products,
         COUNT(p.id) FILTER (WHERE p.stock_quantity <= p.reorder_level)
           AS products_requiring_replenishment,
         COALESCE(SUM(p.stock_quantity * p.purchase_price), 0)
           AS purchase_cost_value,
         COALESCE(SUM(p.stock_quantity * p.selling_price), 0)
           AS potential_selling_value,
         MAX(p.updated_at) AS last_updated_at
       FROM businesses b
       LEFT JOIN products p ON p.business_id = b.id
       WHERE b.id = $1
       GROUP BY b.id`,
      [businessId],
    ),
    queryable.query(
      `SELECT
         p.id AS product_id,
         p.name AS product_name,
         p.sku,
         c.name AS category_name,
         s.name AS supplier_name,
         p.stock_quantity,
         p.reorder_level,
         p.purchase_price,
         p.selling_price,
         p.stock_quantity * p.purchase_price AS purchase_cost_value,
         p.stock_quantity * p.selling_price AS potential_selling_value,
         CASE
           WHEN p.stock_quantity = 0 THEN 'OUT_OF_STOCK'
           WHEN p.stock_quantity <= p.reorder_level THEN 'LOW_STOCK'
           ELSE 'NORMAL'
         END AS status
       FROM products p
       JOIN categories c
         ON c.business_id = p.business_id
        AND c.id = p.category_id
       LEFT JOIN suppliers s
         ON s.business_id = p.business_id
        AND s.id = p.supplier_id
       WHERE p.business_id = $1
         AND (
           $2 = 'ALL'
           OR ($2 = 'NORMAL' AND p.stock_quantity > p.reorder_level)
           OR ($2 = 'LOW_STOCK' AND p.stock_quantity > 0 AND p.stock_quantity <= p.reorder_level)
           OR ($2 = 'OUT_OF_STOCK' AND p.stock_quantity = 0)
         )
       ORDER BY
         CASE
           WHEN p.stock_quantity = 0 THEN 0
           WHEN p.stock_quantity <= p.reorder_level THEN 1
           ELSE 2
         END,
         p.stock_quantity / NULLIF(p.reorder_level, 0) ASC NULLS LAST,
         p.updated_at DESC,
         p.id
       LIMIT $3 OFFSET $4`,
      [businessId, filters.status, pagination.limit, offset],
    ),
    queryable.query(
      `SELECT COUNT(*) AS total
       FROM products p
       WHERE p.business_id = $1
         AND (
           $2 = 'ALL'
           OR ($2 = 'NORMAL' AND p.stock_quantity > p.reorder_level)
           OR ($2 = 'LOW_STOCK' AND p.stock_quantity > 0 AND p.stock_quantity <= p.reorder_level)
           OR ($2 = 'OUT_OF_STOCK' AND p.stock_quantity = 0)
         )`,
      [businessId, filters.status],
    ),
  ]);
  if (summary.rowCount === 0) return null;
  const row = summary.rows[0];
  return {
    summary: {
      currency_code: row.currency_code.trim(),
      total_products: Number(row.total_products),
      total_stock_units: row.total_stock_units,
      low_stock_products: Number(row.low_stock_products),
      out_of_stock_products: Number(row.out_of_stock_products),
      products_requiring_replenishment: Number(row.products_requiring_replenishment),
      inventory_purchase_cost_value: row.purchase_cost_value,
      inventory_potential_selling_value: row.potential_selling_value,
      last_updated_at: row.last_updated_at,
    },
    data: products.rows,
    pagination: toPagination(pagination, Number(count.rows[0].total)),
  };
}

export async function getStockMovementAnalytics(
  businessId,
  filters,
  pagination,
  queryable = pool,
) {
  const condition = movementDateConditions(businessId, filters);
  const productOffset = (pagination.page - 1) * pagination.limit;
  const granularityPosition = condition.values.length + 1;
  const productLimitPosition = condition.values.length + 1;
  const productOffsetPosition = condition.values.length + 2;
  const [summary, trends, products, count] = await Promise.all([
    queryable.query(
      `SELECT
         COUNT(*) AS movement_count,
         COUNT(*) FILTER (WHERE sm.movement_type = 'IN') AS stock_in_movements,
         COUNT(*) FILTER (WHERE sm.movement_type = 'OUT') AS stock_out_movements,
         COUNT(DISTINCT sm.product_id) AS products_moved,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'IN'), 0)
           AS stock_received_units,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'OUT'), 0)
           AS stock_issued_units,
         MAX(sm.movement_date) AS last_movement_at
       FROM stock_movements sm
       WHERE ${condition.clause}`,
      condition.values,
    ),
    queryable.query(
      `SELECT
       (DATE_TRUNC($${granularityPosition}::text, sm.movement_date)::date)::text AS period_start,
         COUNT(*) FILTER (WHERE sm.movement_type = 'IN') AS stock_in_movements,
         COUNT(*) FILTER (WHERE sm.movement_type = 'OUT') AS stock_out_movements,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'IN'), 0)
           AS stock_received_units,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'OUT'), 0)
           AS stock_issued_units
       FROM stock_movements sm
       WHERE ${condition.clause}
       GROUP BY DATE_TRUNC($${granularityPosition}::text, sm.movement_date)
       ORDER BY period_start`,
      [...condition.values, filters.granularity],
    ),
    queryable.query(
      `SELECT
         p.id AS product_id,
         p.name AS product_name,
         p.sku,
         COUNT(*) AS movement_count,
         COUNT(*) FILTER (WHERE sm.movement_type = 'IN') AS replenishment_count,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'IN'), 0)
           AS stock_received_units,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'OUT'), 0)
           AS stock_issued_units,
         MAX(sm.movement_date) AS last_movement_at
       FROM stock_movements sm
       JOIN products p
         ON p.business_id = sm.business_id
        AND p.id = sm.product_id
       WHERE ${condition.clause}
       GROUP BY p.id, p.name, p.sku
       ORDER BY
         COUNT(*) FILTER (WHERE sm.movement_type = 'IN') DESC,
         COALESCE(SUM(sm.quantity) FILTER (WHERE sm.movement_type = 'IN'), 0) DESC,
         p.id
       LIMIT $${productLimitPosition} OFFSET $${productOffsetPosition}`,
      [...condition.values, pagination.limit, productOffset],
    ),
    queryable.query(
      `SELECT COUNT(*) AS total
       FROM (
         SELECT sm.product_id
         FROM stock_movements sm
         WHERE ${condition.clause}
         GROUP BY sm.product_id
       ) AS product_movements`,
      condition.values,
    ),
  ]);

  const summaryRow = summary.rows[0];
  return {
    summary: {
      movement_count: Number(summaryRow.movement_count),
      stock_in_movements: Number(summaryRow.stock_in_movements),
      stock_out_movements: Number(summaryRow.stock_out_movements),
      products_moved: Number(summaryRow.products_moved),
      stock_received_units: summaryRow.stock_received_units,
      stock_issued_units: summaryRow.stock_issued_units,
      last_movement_at: summaryRow.last_movement_at,
    },
    granularity: filters.granularity,
    trends: trends.rows.map((row) => ({
      period_start: row.period_start,
      stock_in_movements: Number(row.stock_in_movements),
      stock_out_movements: Number(row.stock_out_movements),
      stock_received_units: row.stock_received_units,
      stock_issued_units: row.stock_issued_units,
    })),
    products: products.rows,
    pagination: toPagination(pagination, Number(count.rows[0].total)),
    period: {
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
    },
  };
}
