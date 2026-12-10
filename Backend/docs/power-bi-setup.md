# Power BI Desktop and PostgreSQL

## Connection

Use the PostgreSQL database already configured for the backend. Read the host,
port, database name, and SSL requirements from the deployment's
`DATABASE_URL`; do not copy the URL or its credentials into this repository.
In Power BI Desktop, select **Get data > PostgreSQL database**, enter the
server (`host:port`) and database name, then authenticate with a dedicated
read-only PostgreSQL account. Prefer **Import** mode for the operational
dataset unless the deployment has a specific DirectQuery requirement.

For a local development database that needs example records, run
`npm run db:migrate` and then `npm run db:seed:demo` from the `Backend`
directory. This creates a separate **Power BI Sample Business** with synthetic
INR sales, inventory, product, supplier, and stock-movement records spanning
the past year, plus a local demo login:

- Email: `demo@inventory.local`
- Password: `DemoInventory2026!`

The login is granted owner access to only the sample business. Rerunning the
seed skips already-loaded data and does not reset an existing demo password or
modify existing businesses. This demo password is public and must never be
used outside a local development database. The seed refuses to run unless
`NODE_ENV=development` and `DATABASE_URL` targets a localhost PostgreSQL host.

The backend migrations add read-only reporting views in the current database
schema. Migration `003_analytics_views.sql` adds the fact/snapshot views and
`004_analytics_dimensions.sql` adds reporting dimensions:

- `analytics_businesses_v`: business name and currency.
- `analytics_categories_v`: category name and business ID.
- `analytics_suppliers_v`: supplier name and business ID; contact details are
  deliberately omitted.
- `analytics_products_v`: product attributes and business/category/supplier
  keys.
- `analytics_inventory_v`: current product stock and status, purchase-cost
  value, and potential selling-price value.
- `analytics_sales_v`: one row per completed sale; cancelled, pending, and
  refunded sales are excluded.
- `analytics_sale_items_v`: one row per item on a completed sale, retaining
  the recorded sale-time unit price and line total.
- `analytics_stock_movements_v`: one row per stock movement, including
  movement type and product/category dimensions.

Select these views through the PostgreSQL connector. Views include
`business_id`; apply a report-level business filter and grant access only to
the business data the Power BI account is authorized to see. The current
backend has no row-level security policy, so a PostgreSQL role with access to
these shared views can see all businesses represented by the database.
Grant `SELECT` on the views only to the intended read-only role; do not grant
write privileges or use an application owner credential for report refresh.

## Recommended model

Use single-direction, one-to-many relationships:

- `analytics_businesses_v[business_id]` to
  `analytics_products_v[business_id]` and `analytics_sales_v[business_id]`.
- `analytics_categories_v[category_id]` to
  `analytics_products_v[category_id]`.
- `analytics_suppliers_v[supplier_id]` to
  `analytics_products_v[supplier_id]`.
- `analytics_products_v[product_id]` to
  `analytics_inventory_v[product_id]`,
  `analytics_sale_items_v[product_id]`, and
  `analytics_stock_movements_v[product_id]`.
- A marked Date table to `analytics_sales_v[sale_date]`,
  `analytics_sale_items_v[sale_date]`, and
  `analytics_stock_movements_v[movement_date]`.

Use `analytics_sales_v` for sale-level revenue and transaction counts. Use
`analytics_sale_items_v` for product quantity and product revenue. Do not sum
sale-level `total_amount` after joining it to sale-item rows: that repeats a
sale total for every item. Do not create a relationship from the sale header
fact to the sale-item fact; both can use the shared Date table, while
sale-item/product measures filter through the Product dimension. `supplier_id`
is optional, so keep supplier relationships one-to-many and allow blank
supplier values. The dimensions are sourced from existing tables; do not
fabricate suppliers or products.

Create a Date table in Power BI covering the relevant date range, mark it as a
date table, and relate it to each fact's date column. Keep the date filters
single-direction to avoid ambiguous filter paths.

## KPI definitions

- **Revenue**: sum of `analytics_sales_v[total_amount]` (completed sales only).
- **Completed transactions**: row count of `analytics_sales_v`.
- **Average transaction value**: completed revenue divided by completed
  transaction count.
- **Quantity sold**: sum of `analytics_sale_items_v[quantity]`.
- **Product revenue**: sum of `analytics_sale_items_v[line_total]`.
- **Available inventory**: sum of `analytics_inventory_v[stock_quantity]`.
- **Low stock / out of stock**: counts of `stock_status` equal to
  `LOW_STOCK` / `OUT_OF_STOCK`.
- **Purchase-cost inventory value**: sum of `purchase_cost_value`, computed
  from current stock multiplied by current purchase price. This is a current
  replacement-cost approximation, not FIFO/weighted-average accounting cost.
- **Potential selling value**: sum of `potential_selling_value`, computed from
  current stock multiplied by current selling price. It is not revenue.
- **Stock received / issued**: sum of movement `quantity` for `IN` / `OUT`.
  Sales create `OUT` movements, so issued units include sold units.

The schema has no product-active flag, so product counts include every product
record. “Low sales activity” has no configured threshold or period in the
business rules; compare product quantities/revenue over a selected date range
instead of labeling products with an invented threshold.

## Suggested report pages

1. **Business overview**: KPI cards for revenue, completed sales, average
   transaction, total products, low stock, and out of stock.
2. **Sales analytics**: daily/monthly completed revenue and transaction
   trends, date slicer, product revenue and quantity.
3. **Inventory analytics**: available units, stock status, purchase-cost value,
   potential selling value, and movement trends.
4. **Product performance**: quantity sold and item revenue by product,
   category, and date.

Use `business_id` and the Date table as slicers. Keep sale-level and
sale-item-level measures on their corresponding fact tables to prevent
double-counting.

Power BI Desktop connection, credentials, refresh, and report visuals must be
configured and verified in the target Power BI environment; this repository
does not contain a PBIX file or database credentials.

## Power BI Embedded status

The application does not currently embed Power BI reports. The native React
analytics dashboard uses the authenticated backend APIs and works without a
Power BI workspace.

Before adding an embedded report, configure and verify all of the following:

- Choose **embed for your customers** for an application-managed experience,
  or **embed for your organization** if every viewer signs in with a Power BI
  identity. The authentication and token flows differ.
- For an application-managed experience, register a Microsoft Entra
  application/service principal, enable service-principal access in the Power
  BI tenant settings, and grant that principal access to the target workspace.
- Publish the report and semantic model to a workspace assigned to capacity
  that supports embedding, and confirm the applicable Power BI licensing.
- Record the tenant, application, workspace, report, semantic-model, and embed
  URL identifiers. Keep any client secret or certificate private in the
  backend deployment's secret store; never put it in Vite environment
  variables or browser code.
- Implement a backend embed-configuration endpoint that requires the existing
  authenticated session and active business membership, then issues a
  short-lived embed token limited to the intended report and semantic model.
- Define and verify business-level row-level security in the semantic model,
  and pass a server-derived effective identity/business scope when generating
  the token. The shared SQL reporting views do not enforce row-level security
  by themselves.
- Add the frontend embed client only after the backend token flow and
  cross-business isolation have been tested. Do not treat a frontend-supplied
  business ID as authorization.
