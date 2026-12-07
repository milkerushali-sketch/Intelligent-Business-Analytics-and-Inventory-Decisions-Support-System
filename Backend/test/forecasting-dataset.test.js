import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareDataset } from '../forecasting/prepare_dataset.js';

const SNAPSHOT_DATE = '2026-02-01';

function demandRow(overrides = {}) {
  return {
    business_id: '10',
    product_id: '1',
    product_name: 'Tea',
    category_id: '2',
    category_name: 'Drinks',
    purchase_price: '2.00',
    selling_price: '3.50',
    current_stock_quantity: '4.000',
    reorder_level: '1.000',
    transaction_date_utc: '2026-01-01',
    daily_quantity_sold: '1.000',
    daily_completed_sales_revenue: '3.50',
    completed_sales_count: '1',
    sale_item_count: '1',
    ...overrides,
  };
}

function prepare(productDemandRows, stockMovementRows = []) {
  return prepareDataset({
    productDemandRows,
    stockMovementRows,
    snapshotDate: SNAPSHOT_DATE,
  });
}

test('keeps absent sale dates unknown and does not synthesize zero demand', () => {
  const dataset = prepare([
    demandRow({ transaction_date_utc: '2026-01-01', daily_quantity_sold: '2.000' }),
    demandRow({ transaction_date_utc: '2026-01-03', daily_quantity_sold: '4.000' }),
  ]);
  const laterDay = dataset.demandRows.find(
    (row) => row.transaction_date_utc === '2026-01-03',
  );

  assert.equal(dataset.demandRows.length, 2);
  assert.equal(laterDay.lag_1_day_quantity, '');
  assert.equal(laterDay.rolling_mean_previous_7_calendar_days, '');
  assert.equal(dataset.quality.coverage.unobserved_calendar_days_within_product_history, 1);
  assert.equal(dataset.quality.coverage.unobserved_days_materialized_as_zero, 0);
});

test('aggregates already-computed product-day demand and removes exact duplicate rows', () => {
  const row = demandRow({
    daily_quantity_sold: '3.125',
    sale_item_count: '2',
    completed_sales_count: '1',
  });
  const dataset = prepare([row, { ...row }]);

  assert.equal(dataset.demandRows.length, 1);
  assert.equal(dataset.demandRows[0].daily_quantity_sold, '3.125');
  assert.equal(dataset.demandRows[0].sale_item_count, 2);
  assert.equal(dataset.quality.quality_issues.duplicate_daily_product_dates_removed, 1);
});

test('rejects conflicting duplicate product-day rows instead of double counting', () => {
  const dataset = prepare([
    demandRow({ daily_quantity_sold: '1.000' }),
    demandRow({ daily_quantity_sold: '9.000' }),
  ]);

  assert.equal(dataset.demandRows.length, 0);
  assert.equal(dataset.quality.quality_issues.conflicting_daily_product_dates_rejected, 1);
});

test('builds strictly historical features from prior observed calendar dates', () => {
  const rows = Array.from({ length: 10 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10);
    return demandRow({
      transaction_date_utc: date,
      daily_quantity_sold: `${index + 1}.000`,
    });
  });
  const dataset = prepare(rows);
  const targetDay = dataset.demandRows.find(
    (row) => row.transaction_date_utc === '2026-01-08',
  );

  assert.equal(targetDay.daily_quantity_sold, '8.000');
  assert.equal(targetDay.lag_1_day_quantity, '7.000');
  assert.equal(targetDay.lag_7_day_quantity, '1.000');
  assert.equal(targetDay.rolling_mean_previous_7_calendar_days, '4.000000');
  assert.equal(targetDay.features_complete, true);
});

test('aggregates observed weeks and computes lags only from prior calendar weeks', () => {
  const rows = Array.from({ length: 8 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 5 + index * 7)).toISOString().slice(0, 10);
    return demandRow({
      transaction_date_utc: date,
      daily_quantity_sold: `${index + 1}.000`,
    });
  });
  const dataset = prepare(rows);
  const targetWeek = dataset.weeklyRows.find(
    (row) => row.week_start_utc === '2026-02-02',
  );

  assert.equal(targetWeek.weekly_quantity_sold, '5.000');
  assert.equal(targetWeek.lag_1_week_quantity, '4.000');
  assert.equal(targetWeek.lag_4_week_quantity, '1.000');
  assert.equal(targetWeek.rolling_mean_previous_4_calendar_weeks, '2.500000');
  assert.equal(targetWeek.features_complete, true);
});

test('keeps businesses separate when product identifiers overlap', () => {
  const dataset = prepare([
    demandRow({ business_id: '10', product_id: '1', transaction_date_utc: '2026-01-05', daily_quantity_sold: '2.000' }),
    demandRow({ business_id: '10', product_id: '1', transaction_date_utc: '2026-01-06', daily_quantity_sold: '3.000' }),
    demandRow({ business_id: '10', product_id: '1', transaction_date_utc: '2026-01-12', daily_quantity_sold: '4.000' }),
    demandRow({ business_id: '20', product_id: '1', transaction_date_utc: '2026-01-05', daily_quantity_sold: '20.000' }),
    demandRow({ business_id: '20', product_id: '1', transaction_date_utc: '2026-01-06', daily_quantity_sold: '30.000' }),
    demandRow({ business_id: '20', product_id: '1', transaction_date_utc: '2026-01-12', daily_quantity_sold: '40.000' }),
  ]);

  assert.equal(dataset.demandRows.length, 6);
  assert.equal(dataset.demandRows[1].business_id, '10');
  assert.equal(dataset.demandRows[1].lag_1_day_quantity, '2.000');
  assert.equal(dataset.demandRows[4].business_id, '20');
  assert.equal(dataset.demandRows[4].lag_1_day_quantity, '20.000');
  assert.equal(dataset.weeklyRows[1].business_id, '10');
  assert.equal(dataset.weeklyRows[1].lag_1_week_quantity, '5.000');
  assert.equal(dataset.weeklyRows[3].business_id, '20');
  assert.equal(dataset.weeklyRows[3].lag_1_week_quantity, '50.000');
});

test('counts and rejects invalid dates and non-positive demand', () => {
  const dataset = prepare([
    demandRow({ transaction_date_utc: '2026-02-30' }),
    demandRow({ product_id: '2', transaction_date_utc: '2026-01-02', daily_quantity_sold: '-1.000' }),
  ]);

  assert.equal(dataset.demandRows.length, 0);
  assert.equal(dataset.quality.quality_issues.invalid_demand_dates, 1);
  assert.equal(dataset.quality.quality_issues.invalid_demand_quantities, 1);
});

test('records missing demand counts as a data-quality issue', () => {
  const dataset = prepare([
    demandRow({ completed_sales_count: null }),
  ]);

  assert.equal(dataset.demandRows.length, 0);
  assert.equal(dataset.quality.quality_issues.invalid_demand_counts, 1);
});

test('retains products without sales in the inventory snapshot but not demand rows', () => {
  const dataset = prepare([
    demandRow({
      transaction_date_utc: null,
      daily_quantity_sold: null,
      daily_completed_sales_revenue: null,
      completed_sales_count: null,
      sale_item_count: null,
    }),
  ]);

  assert.equal(dataset.inventoryRows.length, 1);
  assert.equal(dataset.inventoryRows[0].current_stock_quantity, '4.000');
  assert.equal(dataset.inventoryRows[0].current_purchase_price, '2.00');
  assert.equal(dataset.demandRows.length, 0);
  assert.equal(dataset.quality.prepared.products_without_completed_sales, 1);
});

test('keeps stock movements separate and validates movement quantities', () => {
  const validMovement = {
    business_id: '10',
    product_id: '1',
    movement_id: '5',
    movement_timestamp_utc: '2026-01-01T10:00:00.000000Z',
    movement_type: 'IN',
    quantity: '2.500',
  };
  const dataset = prepare(
    [demandRow()],
    [validMovement, { ...validMovement }, { ...validMovement, movement_id: '6', quantity: '0.000' }],
  );

  assert.equal(dataset.movementRows.length, 1);
  assert.equal(dataset.movementRows[0].quantity, '2.500');
  assert.equal(dataset.quality.quality_issues.duplicate_movement_ids_removed, 1);
  assert.equal(dataset.quality.quality_issues.invalid_movement_rows, 1);
});
