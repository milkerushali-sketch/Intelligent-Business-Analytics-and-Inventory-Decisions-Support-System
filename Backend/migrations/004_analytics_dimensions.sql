CREATE OR REPLACE VIEW analytics_businesses_v AS
SELECT
  id AS business_id,
  name AS business_name,
  currency_code
FROM businesses;

CREATE OR REPLACE VIEW analytics_categories_v AS
SELECT
  id AS category_id,
  business_id,
  name AS category_name
FROM categories;

CREATE OR REPLACE VIEW analytics_suppliers_v AS
SELECT
  id AS supplier_id,
  business_id,
  name AS supplier_name
FROM suppliers;

CREATE OR REPLACE VIEW analytics_products_v AS
SELECT
  id AS product_id,
  business_id,
  category_id,
  supplier_id,
  sku,
  name AS product_name,
  purchase_price,
  selling_price,
  unit_of_measure,
  created_at,
  updated_at
FROM products;
