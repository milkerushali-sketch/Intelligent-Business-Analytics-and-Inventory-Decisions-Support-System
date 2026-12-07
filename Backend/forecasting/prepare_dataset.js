import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FORECASTING_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIRECTORY = join(FORECASTING_DIRECTORY, 'generated-data');
const COMPLETED_STATUS = 'completed';
const DAILY_COLUMNS = [
  'business_id',
  'product_id',
  'product_name',
  'category_id',
  'category_name',
  'transaction_date_utc',
  'daily_quantity_sold',
  'daily_completed_sales_revenue',
  'completed_sales_count',
  'sale_item_count',
  'lag_1_day_quantity',
  'lag_7_day_quantity',
  'rolling_mean_previous_7_calendar_days',
  'day_of_week_monday_zero',
  'month',
  'day_of_week_sin',
  'day_of_week_cos',
  'month_sin',
  'month_cos',
  'features_complete',
];
const WEEKLY_COLUMNS = [
  'business_id',
  'product_id',
  'product_name',
  'category_id',
  'category_name',
  'week_start_utc',
  'weekly_quantity_sold',
  'weekly_completed_sales_revenue',
  'completed_sales_count',
  'sale_item_count',
  'lag_1_week_quantity',
  'lag_4_week_quantity',
  'rolling_mean_previous_4_calendar_weeks',
  'month',
  'month_sin',
  'month_cos',
  'features_complete',
];
const INVENTORY_COLUMNS = [
  'snapshot_date_utc',
  'business_id',
  'product_id',
  'product_name',
  'category_id',
  'category_name',
  'current_stock_quantity',
  'reorder_level',
  'current_purchase_price',
  'current_selling_price',
];
const MOVEMENT_COLUMNS = [
  'business_id',
  'product_id',
  'movement_id',
  'movement_timestamp_utc',
  'movement_type',
  'quantity',
];

function increment(target, key, amount = 1) {
  target[key] += amount;
}

function validId(value) {
  return /^[1-9]\d*$/.test(String(value ?? ''));
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf())
    && parsed.toISOString().slice(0, 10) === value;
}

function validTimestamp(value) {
  if (
    typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)
    || !validDate(value.slice(0, 10))
  ) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function parseScaledDecimal(value, scale, allowZero) {
  if (value === null || value === undefined) return null;
  const decimal = String(value).trim();
  const pattern = new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${scale}}))?$`);
  const match = decimal.match(pattern);
  if (!match) return null;

  const factor = 10n ** BigInt(scale);
  const fraction = (match[2] ?? '').padEnd(scale, '0');
  const scaled = BigInt(match[1]) * factor + BigInt(fraction || '0');
  if (!allowZero && scaled === 0n) return null;
  return scaled;
}

function formatScaledDecimal(value, scale) {
  const factor = 10n ** BigInt(scale);
  const whole = value / factor;
  const fraction = String(value % factor).padStart(scale, '0');
  return `${whole}.${fraction}`;
}

function normalizedDecimal(value, scale, allowZero) {
  const parsed = parseScaledDecimal(value, scale, allowZero);
  return parsed === null ? null : formatScaledDecimal(parsed, scale);
}

function safeCount(value) {
  const parsed = parseCount(value);
  if (parsed === null) {
    throw new Error('The database returned an invalid row count.');
  }
  return parsed;
}

function parseCount(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function dateOffset(date, offset) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function calendarDayNumber(date) {
  return Date.parse(`${date}T00:00:00.000Z`) / 86400000;
}

function roundFeature(value) {
  if (Math.abs(value) < 1e-12) return '0.00000000';
  return value.toFixed(8);
}

function roundedMean(values) {
  const total = values.reduce((sum, value) => sum + value, 0n);
  const numerator = total * 1000n;
  const denominator = BigInt(values.length);
  const microUnits = (numerator * 2n + denominator) / (denominator * 2n);
  return formatScaledDecimal(microUnits, 6);
}

function identityKey(businessId, productId) {
  return `${businessId}:${productId}`;
}

function compareIds(left, right) {
  const leftId = BigInt(left);
  const rightId = BigInt(right);
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(columns, rows) {
  return [
    columns.join(','),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')),
  ].join('\n') + '\n';
}

function sameValues(left, right, fields) {
  return fields.every((field) => left[field] === right[field]);
}

function createInventoryRow(row, snapshotDate, issues) {
  const fields = {
    product_name: row.product_name,
    category_id: row.category_id,
    category_name: row.category_name,
    current_stock_quantity: row.current_stock_quantity,
    reorder_level: row.reorder_level,
    current_purchase_price: row.purchase_price,
    current_selling_price: row.selling_price,
  };
  const result = {
    snapshot_date_utc: snapshotDate,
    business_id: String(row.business_id),
    product_id: String(row.product_id),
  };

  if (fields.product_name === null || String(fields.product_name).trim() === '') {
    increment(issues, 'missing_product_names');
    result.product_name = '';
  } else {
    result.product_name = String(fields.product_name);
  }
  if (!validId(fields.category_id)) {
    increment(issues, 'missing_or_invalid_category_ids');
    result.category_id = '';
  } else {
    result.category_id = String(fields.category_id);
  }
  if (fields.category_name === null || String(fields.category_name).trim() === '') {
    increment(issues, 'missing_category_names');
    result.category_name = '';
  } else {
    result.category_name = String(fields.category_name);
  }

  for (const [field, scale] of [
    ['current_stock_quantity', 3],
    ['reorder_level', 3],
    ['current_purchase_price', 2],
    ['current_selling_price', 2],
  ]) {
    const value = normalizedDecimal(fields[field], scale, true);
    if (value === null) {
      increment(issues, `missing_or_invalid_${field}`);
      result[field] = '';
    } else {
      result[field] = value;
    }
  }

  return result;
}

function buildFeatureRows(demandRows) {
  const seriesByProduct = new Map();
  const observationByDate = new Map();
  for (const row of demandRows) {
    const productKey = identityKey(row.business_id, row.product_id);
    const series = seriesByProduct.get(productKey) ?? [];
    series.push(row);
    seriesByProduct.set(productKey, series);
    observationByDate.set(
      `${productKey}:${row.transaction_date_utc}`,
      row,
    );
  }

  const featureRows = [];
  for (const rows of seriesByProduct.values()) {
    rows.sort((left, right) => left.transaction_date_utc.localeCompare(right.transaction_date_utc));
    for (const row of rows) {
      const priorSevenDates = Array.from(
        { length: 7 },
        (_, index) => dateOffset(row.transaction_date_utc, -(index + 1)),
      );
      const lagOne = observationByDate.get(
        `${identityKey(row.business_id, row.product_id)}:${priorSevenDates[0]}`,
      );
      const lagSeven = observationByDate.get(
        `${identityKey(row.business_id, row.product_id)}:${priorSevenDates[6]}`,
      );
      const priorSevenRows = priorSevenDates.map((date) => observationByDate.get(
        `${identityKey(row.business_id, row.product_id)}:${date}`,
      ));
      const completeRollingWindow = priorSevenRows.every(Boolean);
      const date = new Date(`${row.transaction_date_utc}T00:00:00.000Z`);
      const weekday = (date.getUTCDay() + 6) % 7;
      const month = date.getUTCMonth() + 1;
      const weekdayAngle = 2 * Math.PI * weekday / 7;
      const monthAngle = 2 * Math.PI * (month - 1) / 12;

      featureRows.push({
        ...row,
        lag_1_day_quantity: lagOne?.daily_quantity_sold ?? '',
        lag_7_day_quantity: lagSeven?.daily_quantity_sold ?? '',
        rolling_mean_previous_7_calendar_days: completeRollingWindow
          ? roundedMean(priorSevenRows.map((previous) => previous.quantity_scaled))
          : '',
        day_of_week_monday_zero: weekday,
        month,
        day_of_week_sin: roundFeature(Math.sin(weekdayAngle)),
        day_of_week_cos: roundFeature(Math.cos(weekdayAngle)),
        month_sin: roundFeature(Math.sin(monthAngle)),
        month_cos: roundFeature(Math.cos(monthAngle)),
        features_complete: Boolean(lagOne && lagSeven && completeRollingWindow),
      });
    }
  }

  return featureRows.sort((left, right) => (
    compareIds(left.business_id, right.business_id)
    || compareIds(left.product_id, right.product_id)
    || left.transaction_date_utc.localeCompare(right.transaction_date_utc)
  ));
}

function buildWeeklyRows(demandRows) {
  const grouped = new Map();
  for (const row of demandRows) {
    const weekday = (new Date(`${row.transaction_date_utc}T00:00:00.000Z`).getUTCDay() + 6) % 7;
    const weekStart = dateOffset(row.transaction_date_utc, -weekday);
    const key = `${identityKey(row.business_id, row.product_id)}:${weekStart}`;
    let week = grouped.get(key);
    if (!week) {
      week = {
        business_id: row.business_id,
        product_id: row.product_id,
        product_name: row.product_name,
        category_id: row.category_id,
        category_name: row.category_name,
        week_start_utc: weekStart,
        quantity_scaled: 0n,
        revenue_scaled: 0n,
        revenue_complete: true,
        completed_sales_count: 0,
        sale_item_count: 0,
      };
      grouped.set(key, week);
    }
    week.quantity_scaled += row.quantity_scaled;
    const revenue = parseScaledDecimal(
      row.daily_completed_sales_revenue,
      2,
      true,
    );
    if (revenue === null) {
      week.revenue_complete = false;
    } else {
      week.revenue_scaled += revenue;
    }
    week.completed_sales_count += row.completed_sales_count;
    week.sale_item_count += row.sale_item_count;
  }

  return [...grouped.values()]
    .map((row) => ({
      ...row,
      weekly_quantity_sold: formatScaledDecimal(row.quantity_scaled, 3),
      weekly_completed_sales_revenue: row.revenue_complete
        ? formatScaledDecimal(row.revenue_scaled, 2)
        : '',
    }))
    .sort((left, right) => (
      compareIds(left.business_id, right.business_id)
      || compareIds(left.product_id, right.product_id)
      || left.week_start_utc.localeCompare(right.week_start_utc)
    ));
}

function buildWeeklyFeatureRows(weeklyRows) {
  const byProduct = new Map();
  const byWeek = new Map();
  for (const row of weeklyRows) {
    const productKey = identityKey(row.business_id, row.product_id);
    const rows = byProduct.get(productKey) ?? [];
    rows.push(row);
    byProduct.set(productKey, rows);
    byWeek.set(`${productKey}:${row.week_start_utc}`, row);
  }

  const features = [];
  for (const rows of byProduct.values()) {
    rows.sort((left, right) => left.week_start_utc.localeCompare(right.week_start_utc));
    for (const row of rows) {
      const productKey = identityKey(row.business_id, row.product_id);
      const priorWeeks = Array.from(
        { length: 4 },
        (_, index) => byWeek.get(
          `${productKey}:${dateOffset(row.week_start_utc, -7 * (index + 1))}`,
        ),
      );
      const priorWeek = priorWeeks[0];
      const priorFourWeeksComplete = priorWeeks.every(Boolean);
      const month = Number(row.week_start_utc.slice(5, 7));
      const monthAngle = 2 * Math.PI * (month - 1) / 12;

      features.push({
        ...row,
        lag_1_week_quantity: priorWeek?.weekly_quantity_sold ?? '',
        lag_4_week_quantity: priorWeeks[3]?.weekly_quantity_sold ?? '',
        rolling_mean_previous_4_calendar_weeks: priorFourWeeksComplete
          ? roundedMean(priorWeeks.map((previous) => previous.quantity_scaled))
          : '',
        month,
        month_sin: roundFeature(Math.sin(monthAngle)),
        month_cos: roundFeature(Math.cos(monthAngle)),
        features_complete: Boolean(
          priorWeek && priorWeeks[3] && priorFourWeeksComplete,
        ),
      });
    }
  }

  return features.sort((left, right) => (
    compareIds(left.business_id, right.business_id)
    || compareIds(left.product_id, right.product_id)
    || left.week_start_utc.localeCompare(right.week_start_utc)
  ));
}

export function prepareDataset({
  productDemandRows,
  stockMovementRows,
  snapshotDate,
  extractionStats = {},
}) {
  if (!Array.isArray(productDemandRows) || !Array.isArray(stockMovementRows)) {
    throw new TypeError('Extracted product and movement rows must be arrays.');
  }
  if (!validDate(snapshotDate)) {
    throw new TypeError('A valid UTC snapshot date is required.');
  }

  const issues = {
    invalid_product_identities: 0,
    conflicting_product_snapshots: 0,
    missing_product_names: 0,
    missing_or_invalid_category_ids: 0,
    missing_category_names: 0,
    missing_or_invalid_current_stock_quantity: 0,
    missing_or_invalid_reorder_level: 0,
    missing_or_invalid_current_purchase_price: 0,
    missing_or_invalid_current_selling_price: 0,
    invalid_demand_dates: 0,
    invalid_demand_quantities: 0,
    invalid_demand_counts: 0,
    invalid_daily_revenue_values: 0,
    duplicate_daily_product_dates_removed: 0,
    conflicting_daily_product_dates_rejected: 0,
    invalid_movement_rows: 0,
    duplicate_movement_ids_removed: 0,
    conflicting_movement_ids_rejected: 0,
    movements_without_current_product: 0,
  };
  const inventoryByProduct = new Map();
  const conflictingProductKeys = new Set();
  const dailyByKey = new Map();
  const rejectedDailyKeys = new Set();
  const rejectedMovementIds = new Set();

  for (const row of productDemandRows) {
    if (!validId(row.business_id) || !validId(row.product_id)) {
      increment(issues, 'invalid_product_identities');
      continue;
    }
    const productKey = identityKey(row.business_id, row.product_id);
    const existingInventory = inventoryByProduct.get(productKey);
    const inventoryRow = createInventoryRow(
      row,
      snapshotDate,
      existingInventory ? {} : issues,
    );
    if (!existingInventory) {
      inventoryByProduct.set(productKey, inventoryRow);
    } else if (!sameValues(existingInventory, inventoryRow, INVENTORY_COLUMNS)) {
      if (!conflictingProductKeys.has(productKey)) {
        increment(issues, 'conflicting_product_snapshots');
        conflictingProductKeys.add(productKey);
      }
    }

    if (row.transaction_date_utc === null || row.transaction_date_utc === undefined) {
      continue;
    }
    if (!validDate(row.transaction_date_utc)) {
      increment(issues, 'invalid_demand_dates');
      continue;
    }
    const quantityScaled = parseScaledDecimal(row.daily_quantity_sold, 3, false);
    if (quantityScaled === null) {
      increment(issues, 'invalid_demand_quantities');
      continue;
    }
    const completedSalesCount = parseCount(row.completed_sales_count);
    const saleItemCount = parseCount(row.sale_item_count);
    if (
      completedSalesCount === null
      || saleItemCount === null
      || completedSalesCount === 0
      || saleItemCount === 0
    ) {
      increment(issues, 'invalid_demand_counts');
      continue;
    }

    const dailyRevenue = normalizedDecimal(
      row.daily_completed_sales_revenue,
      2,
      true,
    );
    if (dailyRevenue === null) {
      increment(issues, 'invalid_daily_revenue_values');
    }
    const normalized = {
      business_id: String(row.business_id),
      product_id: String(row.product_id),
      product_name: inventoryRow.product_name,
      category_id: inventoryRow.category_id,
      category_name: inventoryRow.category_name,
      transaction_date_utc: row.transaction_date_utc,
      daily_quantity_sold: formatScaledDecimal(quantityScaled, 3),
      daily_completed_sales_revenue: dailyRevenue ?? '',
      completed_sales_count: completedSalesCount,
      sale_item_count: saleItemCount,
      quantity_scaled: quantityScaled,
    };
    const key = `${productKey}:${row.transaction_date_utc}`;
    if (rejectedDailyKeys.has(key)) continue;
    const existing = dailyByKey.get(key);
    if (!existing) {
      dailyByKey.set(key, normalized);
    } else if (
      existing.daily_quantity_sold === normalized.daily_quantity_sold
      && existing.daily_completed_sales_revenue === normalized.daily_completed_sales_revenue
      && existing.completed_sales_count === normalized.completed_sales_count
      && existing.sale_item_count === normalized.sale_item_count
    ) {
      increment(issues, 'duplicate_daily_product_dates_removed');
    } else {
      dailyByKey.delete(key);
      rejectedDailyKeys.add(key);
      increment(issues, 'conflicting_daily_product_dates_rejected');
    }
  }

  for (const productKey of conflictingProductKeys) {
    inventoryByProduct.delete(productKey);
    for (const key of dailyByKey.keys()) {
      if (key.startsWith(`${productKey}:`)) dailyByKey.delete(key);
    }
  }

  const demandRows = [...dailyByKey.values()]
    .map(({ quantity_scaled, ...row }) => ({
      ...row,
      quantity_scaled,
    }))
    .sort((left, right) => (
      compareIds(left.business_id, right.business_id)
      || compareIds(left.product_id, right.product_id)
      || left.transaction_date_utc.localeCompare(right.transaction_date_utc)
    ));

  const movementsById = new Map();
  for (const row of stockMovementRows) {
    if (
      !validId(row.business_id)
      || !validId(row.product_id)
      || !validId(row.movement_id)
      || !validTimestamp(row.movement_timestamp_utc)
      || !['IN', 'OUT'].includes(row.movement_type)
      || parseScaledDecimal(row.quantity, 3, false) === null
    ) {
      increment(issues, 'invalid_movement_rows');
      continue;
    }
    const productKey = identityKey(row.business_id, row.product_id);
    if (!inventoryByProduct.has(productKey)) {
      increment(issues, 'movements_without_current_product');
      continue;
    }
    const normalized = {
      business_id: String(row.business_id),
      product_id: String(row.product_id),
      movement_id: String(row.movement_id),
      movement_timestamp_utc: row.movement_timestamp_utc,
      movement_type: row.movement_type,
      quantity: formatScaledDecimal(
        parseScaledDecimal(row.quantity, 3, false),
        3,
      ),
    };
    const existing = movementsById.get(normalized.movement_id);
    if (!existing) {
      movementsById.set(normalized.movement_id, normalized);
    } else if (
      sameValues(existing, normalized, MOVEMENT_COLUMNS)
    ) {
      increment(issues, 'duplicate_movement_ids_removed');
    } else {
      movementsById.delete(normalized.movement_id);
      rejectedMovementIds.add(normalized.movement_id);
      increment(issues, 'conflicting_movement_ids_rejected');
    }
  }
  for (const movementId of rejectedMovementIds) {
    movementsById.delete(movementId);
  }

  const inventoryRows = [...inventoryByProduct.values()].sort((left, right) => (
    compareIds(left.business_id, right.business_id)
    || compareIds(left.product_id, right.product_id)
  ));
  const movementRows = [...movementsById.values()].sort((left, right) => (
    compareIds(left.business_id, right.business_id)
    || compareIds(left.product_id, right.product_id)
    || left.movement_timestamp_utc.localeCompare(right.movement_timestamp_utc)
    || compareIds(left.movement_id, right.movement_id)
  ));
  const featureRows = buildFeatureRows(demandRows);
  const weeklyRows = buildWeeklyRows(demandRows);
  const weeklyFeatureRows = buildWeeklyFeatureRows(weeklyRows);
  const demandKeys = new Set(
    demandRows.map((row) => identityKey(row.business_id, row.product_id)),
  );
  const series = new Map();
  for (const row of demandRows) {
    const key = identityKey(row.business_id, row.product_id);
    const dates = series.get(key) ?? [];
    dates.push(row.transaction_date_utc);
    series.set(key, dates);
  }

  let unobservedCalendarDays = 0;
  let seriesWithUnobservedDays = 0;
  for (const dates of series.values()) {
    const span = calendarDayNumber(dates[dates.length - 1])
      - calendarDayNumber(dates[0]) + 1;
    const gaps = span - dates.length;
    unobservedCalendarDays += gaps;
    if (gaps > 0) seriesWithUnobservedDays += 1;
  }

  const itemRows = demandRows.reduce((total, row) => total + row.sale_item_count, 0);
  const preparedQuantity = demandRows.reduce(
    (total, row) => total + row.quantity_scaled,
    0n,
  );
  const sourceQuantity = parseScaledDecimal(
    extractionStats.completed_sale_quantity ?? '0',
    3,
    true,
  );
  if (sourceQuantity === null) {
    throw new Error('The database returned an invalid completed-sale quantity.');
  }
  const completeDailyFeatureRows = featureRows.filter((row) => row.features_complete).length;
  const completeWeeklyFeatureRows = weeklyFeatureRows.filter((row) => row.features_complete).length;
  const quality = {
    generated_at_utc: new Date().toISOString(),
    snapshot_date_utc: snapshotDate,
    source: {
      tables: ['businesses', 'products', 'categories', 'sales', 'sale_items', 'stock_movements'],
      demand_sale_status: COMPLETED_STATUS,
      daily_timezone: 'UTC',
      sales_by_status: extractionStats.sales_by_status ?? {},
      businesses: safeCount(extractionStats.businesses ?? 0),
      products: safeCount(extractionStats.products ?? 0),
      all_sales: safeCount(extractionStats.all_sales ?? 0),
      completed_sales: safeCount(extractionStats.completed_sales ?? 0),
      completed_sale_item_rows: safeCount(extractionStats.completed_sale_item_rows ?? 0),
      completed_sale_quantity: formatScaledDecimal(sourceQuantity, 3),
      stock_movement_rows: safeCount(extractionStats.stock_movement_rows ?? 0),
      duplicate_sale_item_ids: safeCount(extractionStats.duplicate_sale_item_ids ?? 0),
      duplicate_stock_movement_ids: safeCount(extractionStats.duplicate_stock_movement_ids ?? 0),
    },
    prepared: {
      inventory_snapshot_rows: inventoryRows.length,
      products_with_completed_sales: demandKeys.size,
      products_without_completed_sales: inventoryRows.length - demandKeys.size,
      observed_product_day_rows: demandRows.length,
      included_sale_item_rows: itemRows,
      observed_daily_quantity: formatScaledDecimal(preparedQuantity, 3),
      observed_product_week_rows: weeklyRows.length,
      stock_movement_rows: movementRows.length,
      complete_daily_feature_rows: completeDailyFeatureRows,
      daily_feature_rows_with_missing_lags: featureRows.length - completeDailyFeatureRows,
      complete_weekly_feature_rows: completeWeeklyFeatureRows,
      weekly_feature_rows_with_missing_lags: weeklyFeatureRows.length - completeWeeklyFeatureRows,
    },
    quality_issues: issues,
    reconciliation: {
      completed_sale_item_rows_match:
        itemRows === safeCount(extractionStats.completed_sale_item_rows ?? 0),
      completed_sale_quantity_matches:
        preparedQuantity === sourceQuantity,
      stock_movement_rows_match:
        movementRows.length === safeCount(extractionStats.stock_movement_rows ?? 0),
    },
    coverage: {
      unobserved_calendar_days_within_product_history: unobservedCalendarDays,
      product_series_with_unobserved_calendar_days: seriesWithUnobservedDays,
      unobserved_days_materialized_as_zero: 0,
      interpretation: 'An absent product-date record is unknown demand, not a zero-demand observation.',
    },
    cleaning: {
      completed_sales_only: true,
      daily_aggregation_key: ['business_id', 'product_id', 'transaction_date_utc'],
      duplicate_daily_product_date_rows_removed:
        issues.duplicate_daily_product_dates_removed,
      conflicting_duplicate_daily_groups_rejected:
        issues.conflicting_daily_product_dates_rejected,
      invalid_demand_rows_rejected:
        issues.invalid_demand_dates
        + issues.invalid_demand_quantities
        + issues.invalid_demand_counts,
      invalid_movement_rows_rejected: issues.invalid_movement_rows,
    },
    feature_columns: [
      'lag_1_day_quantity',
      'lag_7_day_quantity',
      'rolling_mean_previous_7_calendar_days',
      'day_of_week_monday_zero',
      'month',
      'day_of_week_sin',
      'day_of_week_cos',
      'month_sin',
      'month_cos',
    ],
    weekly_feature_columns: [
      'lag_1_week_quantity',
      'lag_4_week_quantity',
      'rolling_mean_previous_4_calendar_weeks',
      'month',
      'month_sin',
      'month_cos',
    ],
    feature_policy: 'Daily and weekly lags use prior UTC calendar periods only; unavailable periods remain blank and are not imputed.',
    snapshot_policy: 'Stock and current prices are stored separately and are not historical training features.',
    movement_policy: 'Stock movements are separate from sales demand; OUT movements may include sales.',
  };

  const csvDemandRows = featureRows.map(({ quantity_scaled, ...row }) => row);
  const csvWeeklyRows = weeklyFeatureRows.map(({
    quantity_scaled,
    revenue_scaled,
    revenue_complete,
    ...row
  }) => row);
  return {
    demandRows: csvDemandRows,
    weeklyRows: csvWeeklyRows,
    inventoryRows,
    movementRows,
    quality,
  };
}

async function writeOutputFiles(dataset) {
  const files = [
    ['demand_daily_features.csv', toCsv(DAILY_COLUMNS, dataset.demandRows)],
    ['demand_weekly_features.csv', toCsv(WEEKLY_COLUMNS, dataset.weeklyRows)],
    ['inventory_snapshot.csv', toCsv(INVENTORY_COLUMNS, dataset.inventoryRows)],
    ['stock_movements.csv', toCsv(MOVEMENT_COLUMNS, dataset.movementRows)],
    ['data_quality.json', `${JSON.stringify(dataset.quality, null, 2)}\n`],
  ];
  await mkdir(OUTPUT_DIRECTORY, { recursive: true });
  const temporaryFiles = [];
  try {
    for (const [name, contents] of files) {
      const destination = join(OUTPUT_DIRECTORY, name);
      const temporary = `${destination}.${process.pid}.tmp`;
      await writeFile(temporary, contents, { encoding: 'utf8' });
      temporaryFiles.push([temporary, destination]);
    }
    for (const [temporary, destination] of temporaryFiles) {
      await rename(temporary, destination);
    }
  } catch (error) {
    await Promise.all(
      temporaryFiles.map(([temporary]) => rm(temporary, { force: true })),
    );
    throw error;
  }
  return files.map(([name]) => join(OUTPUT_DIRECTORY, name));
}

async function extractAndPrepare() {
  const { closeDatabasePool, pool } = await import('../src/config/database.js');
  if (!pool) throw new Error('DATABASE_URL is not configured.');

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    transactionOpen = true;
    const snapshotResult = await client.query(
      `SELECT to_char(
         (transaction_timestamp() AT TIME ZONE 'UTC')::date,
         'YYYY-MM-DD'
       ) AS snapshot_date_utc`,
    );
    const productsAndDemand = await client.query(
        `WITH daily_sales AS (
           SELECT
             s.business_id,
             si.product_id,
             (s.sale_date AT TIME ZONE 'UTC')::date AS transaction_date_utc,
             SUM(si.quantity)::text AS daily_quantity_sold,
             SUM(si.line_total)::text AS daily_completed_sales_revenue,
             COUNT(DISTINCT s.id)::text AS completed_sales_count,
             COUNT(*)::text AS sale_item_count
           FROM sales s
           JOIN sale_items si
             ON si.business_id = s.business_id
            AND si.sale_id = s.id
           WHERE s.status = $1
           GROUP BY
             s.business_id,
             si.product_id,
             (s.sale_date AT TIME ZONE 'UTC')::date
         )
         SELECT
           p.business_id::text AS business_id,
           p.id::text AS product_id,
           p.name AS product_name,
           p.category_id::text AS category_id,
           c.name AS category_name,
           p.purchase_price::text AS purchase_price,
           p.selling_price::text AS selling_price,
           p.stock_quantity::text AS current_stock_quantity,
           p.reorder_level::text AS reorder_level,
           daily_sales.transaction_date_utc::text AS transaction_date_utc,
           daily_sales.daily_quantity_sold,
           daily_sales.daily_completed_sales_revenue,
           daily_sales.completed_sales_count,
           daily_sales.sale_item_count
         FROM products p
         LEFT JOIN categories c
           ON c.business_id = p.business_id
          AND c.id = p.category_id
         LEFT JOIN daily_sales
           ON daily_sales.business_id = p.business_id
          AND daily_sales.product_id = p.id
         ORDER BY
           p.business_id,
           p.id,
           daily_sales.transaction_date_utc`,
        [COMPLETED_STATUS],
    );
    const movements = await client.query(
        `SELECT
           sm.business_id::text AS business_id,
           sm.product_id::text AS product_id,
           sm.id::text AS movement_id,
           to_char(
             sm.movement_date AT TIME ZONE 'UTC',
             'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
           ) AS movement_timestamp_utc,
           sm.movement_type,
           sm.quantity::text AS quantity
         FROM stock_movements sm
         ORDER BY sm.business_id, sm.product_id, sm.movement_date, sm.id`,
    );
    const statusCounts = await client.query(
      'SELECT status, COUNT(*)::text AS total FROM sales GROUP BY status ORDER BY status',
    );
    const stats = await client.query(
        `SELECT
           (SELECT COUNT(*)::text FROM businesses) AS businesses,
           (SELECT COUNT(*)::text FROM products) AS products,
           (SELECT COUNT(*)::text FROM sales) AS all_sales,
           (SELECT COUNT(*)::text FROM sales WHERE status = $1) AS completed_sales,
           (SELECT COUNT(*)::text
            FROM sale_items si
            JOIN sales s
              ON s.business_id = si.business_id
             AND s.id = si.sale_id
            WHERE s.status = $1) AS completed_sale_item_rows,
           (SELECT COALESCE(SUM(si.quantity), 0)::text
            FROM sale_items si
            JOIN sales s
              ON s.business_id = si.business_id
             AND s.id = si.sale_id
            WHERE s.status = $1) AS completed_sale_quantity,
           (SELECT COUNT(*)::text FROM stock_movements) AS stock_movement_rows,
           (SELECT COUNT(*)::text
            FROM (
              SELECT id FROM sale_items GROUP BY id HAVING COUNT(*) > 1
            ) duplicates) AS duplicate_sale_item_ids,
           (SELECT COUNT(*)::text
            FROM (
              SELECT id FROM stock_movements GROUP BY id HAVING COUNT(*) > 1
            ) duplicates) AS duplicate_stock_movement_ids`,
        [COMPLETED_STATUS],
    );
    await client.query('COMMIT');
    transactionOpen = false;

    const salesByStatus = Object.fromEntries(
      statusCounts.rows.map((row) => [row.status, safeCount(row.total)]),
    );
    const dataset = prepareDataset({
      productDemandRows: productsAndDemand.rows,
      stockMovementRows: movements.rows,
      snapshotDate: snapshotResult.rows[0].snapshot_date_utc,
      extractionStats: { ...stats.rows[0], sales_by_status: salesByStatus },
    });
    const outputFiles = await writeOutputFiles(dataset);
    console.log(JSON.stringify({
      outputFiles: outputFiles.map((file) => fileURLRelative(file)),
      source: dataset.quality.source,
      prepared: dataset.quality.prepared,
      coverage: dataset.quality.coverage,
      reconciliation: dataset.quality.reconciliation,
      qualityIssues: dataset.quality.quality_issues,
    }, null, 2));
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await closeDatabasePool();
  }
}

function fileURLRelative(file) {
  return file.slice(FORECASTING_DIRECTORY.length + 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  extractAndPrepare().catch((error) => {
    console.error('ML dataset preparation failed:', error.code ?? error.name);
    process.exitCode = 1;
  });
}
