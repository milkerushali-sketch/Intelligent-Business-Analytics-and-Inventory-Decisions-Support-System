# Business analytics API

Every endpoint is scoped to an existing business with the required
`business_id` query parameter. Date filters use calendar dates in
`YYYY-MM-DD`; `end_date` is inclusive. Malformed IDs, dates, ranges, granularity, status
filters, sort fields, and pagination values return HTTP 400 with a field-level
`errors` object. A valid business ID the authenticated user cannot access
returns HTTP 403. List limits are capped at 100.

## Endpoints

### `GET /api/analytics/overview`

Optional: `start_date`, `end_date`.

Returns current inventory measures and sales measures for the requested
period. Revenue and average transaction value include only `completed` sales.
`sales_records` includes every status, so it is distinct from
`completed_sales`. `average_transaction_value` is `null` when the period has
no completed sales. When both date bounds are present, `previous_period`
describes the immediately preceding range of equal length. The
`revenue_growth_percent` is `null` unless that prior range has completed sales
and positive revenue.

### `GET /api/analytics/sales-trends`

Optional: `start_date`, `end_date`, `granularity=day|month` (default `day`).

Returns calendar-date periods (`period_start` is `YYYY-MM-DD`) with completed
sales, revenue, and average transaction value. Periods without sales are
omitted; an empty array means no matching completed sales were recorded.

### `GET /api/analytics/top-products`

Optional: `start_date`, `end_date`,
`sort_by=revenue|quantity|fast_moving|slow_moving` (default `revenue`),
`page` (default `1`), `limit` (default `20`).

Returns the business's products across paginated results, including products
with no completed sales in the selected period. `quantity_sold` and
`sales_revenue` are aggregated from sale items joined to completed sales.
`revenue_contribution_percent` is the product's share of completed
sale-item revenue across all products in that business and selected period; it
is `null` when there is no sale-item revenue. No low-sales threshold is defined
in the schema, so fast/slow results are relative rankings, not threshold-based
activity statuses. `fast_moving` ranks by the most recorded completed-sale
units; `slow_moving` ranks by the fewest. Both use the selected date range,
include products without recorded sales, and return
`ranking_basis: "completed_sale_units"`. Because the schema has no sales
coverage marker, an unrecorded sale cannot be distinguished from zero demand.

### `GET /api/analytics/category-performance`

Optional: `start_date`, `end_date`, `page` (default `1`), `limit` (default
`20`).

Returns paginated category aggregates for categories with completed sale
items in the selected period. Quantity and revenue are aggregated from the
recorded sale-item quantity and `line_total`. Revenue contribution is the
category's share of completed sale-item revenue in the business and period.

### `GET /api/analytics/inventory`

Optional: `status=ALL|NORMAL|LOW_STOCK|OUT_OF_STOCK` (default `ALL`),
`page` (default `1`), `limit` (default `20`).

Returns a current inventory summary and a paginated product list. Stock
valuation fields are `inventory_purchase_cost_value` (current stock multiplied
by current purchase price) and `inventory_potential_selling_value` (current
stock multiplied by current selling price). The latter is not realized sales
revenue. No product active/status column exists, so total product counts cover
all product records.

### `GET /api/analytics/stock-movements`

Optional: `start_date`, `end_date`, `granularity=day|month` (default `day`),
`page` (default `1`), `limit` (default `20`).

Returns received/issued units and movement counts, time buckets, and
product-level movement/replenishment counts. `OUT` movements include sales
because successful sales use the existing stock-out movement workflow.

## Calculation notes

- Product status: stock `0` is `OUT_OF_STOCK`; stock above zero and at or below
  reorder level is `LOW_STOCK`; all greater quantities are `NORMAL`.
- Replenishment count includes zero-stock products once.
- Sale-level revenue uses `sales.total_amount`, grouped/filtered by sale status.
- Product revenue uses the historical `sale_items.line_total` and is limited
  to completed sales.
-   Category performance reuses `analytics_sale_items_v` and groups those same
  completed sale items by the existing product-to-category relationship.
- Sales and movement trends use inclusive calendar-date filters and the
  database timestamp's date boundaries.
- PostgreSQL numeric columns are returned as decimal strings to preserve
  monetary and fractional-quantity precision.
