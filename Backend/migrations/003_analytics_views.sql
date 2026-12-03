CREATE OR REPLACE VIEW analytics_inventory_v AS
SELECT
  p.business_id,
  p.id AS product_id,
  p.sku,
  p.name AS product_name,
  p.category_id,
  c.name AS category_name,
  p.supplier_id,
  s.name AS supplier_name,
  p.purchase_price,
  p.selling_price,
  p.stock_quantity,
  p.reorder_level,
  p.unit_of_measure,
  CASE
    WHEN p.stock_quantity = 0 THEN 'OUT_OF_STOCK'
    WHEN p.stock_quantity <= p.reorder_level THEN 'LOW_STOCK'
    ELSE 'NORMAL'
  END AS stock_status,
  p.stock_quantity * p.purchase_price AS purchase_cost_value,
  p.stock_quantity * p.selling_price AS potential_selling_value,
  p.updated_at
FROM products p
JOIN categories c
  ON c.business_id = p.business_id
 AND c.id = p.category_id
LEFT JOIN suppliers s
  ON s.business_id = p.business_id
 AND s.id = p.supplier_id;

CREATE OR REPLACE VIEW analytics_sales_v AS
SELECT
  business_id,
  id AS sale_id,
  sale_reference,
  sale_date,
  total_amount,
  status,
  created_at
FROM sales
WHERE status = 'completed';

CREATE OR REPLACE VIEW analytics_sale_items_v AS
SELECT
  si.business_id,
  si.sale_id,
  s.sale_date,
  si.id AS sale_item_id,
  si.product_id,
  p.sku,
  p.name AS product_name,
  p.category_id,
  c.name AS category_name,
  p.supplier_id,
  si.quantity,
  si.unit_selling_price,
  si.line_total
FROM sale_items si
JOIN sales s
  ON s.business_id = si.business_id
 AND s.id = si.sale_id
 AND s.status = 'completed'
JOIN products p
  ON p.business_id = si.business_id
 AND p.id = si.product_id
JOIN categories c
  ON c.business_id = p.business_id
 AND c.id = p.category_id;

CREATE OR REPLACE VIEW analytics_stock_movements_v AS
SELECT
  sm.business_id,
  sm.id AS movement_id,
  sm.product_id,
  p.sku,
  p.name AS product_name,
  p.category_id,
  c.name AS category_name,
  p.supplier_id,
  sm.movement_type,
  sm.quantity,
  sm.movement_date,
  sm.reason,
  sm.reference
FROM stock_movements sm
JOIN products p
  ON p.business_id = sm.business_id
 AND p.id = sm.product_id
JOIN categories c
  ON c.business_id = p.business_id
 AND c.id = p.category_id;
