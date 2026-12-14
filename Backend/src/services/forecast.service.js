import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/database.js';
import { env } from '../config/env.js';
import { explainForecast } from './watsonx.service.js';

const MIN_HISTORY_DAYS = 56;
const MIN_POSITIVE_DEMAND_DAYS = 8;
const COVERAGE_WARNING = 'Daily sales coverage is not currently tracked. A date without a sales record may indicate missing data rather than zero demand. Forecasting requires verified data completeness.';
const INCOMPLETE_COVERAGE_WARNING = 'Daily sales coverage contains an incomplete or unverified period. Missing dates are not treated as zero demand.';
const LEGACY_MODEL_VERSION = 'daily-demand-v2-verified-coverage';
const MODEL_VERSION = 'daily-demand-v3-chronological-evaluation';
const MIN_TRAINING_SAMPLES = 21;
const EVALUATION_METRIC_DESCRIPTIONS = {
  mae: 'Mean absolute error in units sold per day; lower is better.',
  rmse: 'Root mean squared error in units sold per day; lower is better and larger errors are penalized more.',
  mape: 'Mean absolute percentage error over non-zero actual test observations only; unavailable when the holdout has no non-zero actual values.',
  smape: 'Symmetric mean absolute percentage error over all test observations; lower is better and zero/zero pairs contribute zero.',
  r2: 'Coefficient of determination; unavailable when the holdout has fewer than two observations or constant actual demand.',
};
const BACKEND_DIRECTORY = fileURLToPath(new URL('../../', import.meta.url));
const FORECASTING_DIRECTORY = fileURLToPath(
  new URL('../../forecasting/', import.meta.url),
);
const PYTHON_SCRIPT = path.join(FORECASTING_DIRECTORY, 'forecast_model.py');
const WORKER_TIMEOUT_MS = 120000;
const MAX_WORKER_OUTPUT_BYTES = 20 * 1024 * 1024;

export function normalizeSaleDate(value) {
  let dateText;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new TypeError('Completed sales data contains an invalid sale date.');
    }
    dateText = value.toISOString().slice(0, 10);
  } else if (typeof value === 'string') {
    dateText = value.slice(0, 10);
  } else {
    throw new TypeError('Completed sales data contains an invalid sale date.');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    throw new TypeError('Completed sales data contains an invalid sale date.');
  }
  const parsedDate = new Date(`${dateText}T00:00:00.000Z`);
  if (parsedDate.toISOString().slice(0, 10) !== dateText) {
    throw new TypeError('Completed sales data contains an invalid sale date.');
  }
  return dateText;
}

export function summarizeCoverage(rows) {
  const completeRows = rows.filter((row) => row.coverage_status === 'complete');
  const completeDates = completeRows.map((row) => row.coverage_date);
  const sources = new Set(rows.map((row) => row.data_source));
  const syntheticReferences = new Set(
    rows
      .filter((row) => row.data_source === 'synthetic_demo')
      .map((row) => row.source_reference),
  );
  const noGaps = completeDates.every((value, index) => {
    if (!validDate(value)) return false;
    if (index === 0) return true;
    const previous = new Date(`${completeDates[index - 1]}T00:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() + 1);
    return previous.toISOString().slice(0, 10) === value;
  });
  const sourceIsConsistent = sources.size === 1
    && (sources.has('business') || (
      sources.has('synthetic_demo') && syntheticReferences.size === 1
    ));
  const verified = rows.length > 0
    && completeRows.length === rows.length
    && noGaps
    && sourceIsConsistent;
  const status = rows.length === 0
    ? 'untracked'
    : verified
      ? 'verified'
      : 'incomplete';
  return {
    status,
    first_verified_date: verified ? completeDates[0] : null,
    latest_verified_date: verified ? completeDates[completeDates.length - 1] : null,
    verified_calendar_days: completeRows.length,
    data_source: sources.size === 1 ? [...sources][0] : null,
    source_reference: syntheticReferences.size === 1
      ? [...syntheticReferences][0]
      : null,
    verified_coverage_dates: verified ? completeDates : [],
    warning: status === 'verified'
      ? null
      : status === 'incomplete'
        ? INCOMPLETE_COVERAGE_WARNING
        : COVERAGE_WARNING,
  };
}

export class ForecastingUnavailableError extends Error {
  constructor() {
    super('The forecasting service is currently unavailable.');
    this.name = 'ForecastingUnavailableError';
  }
}

export class ForecastTrainingInProgressError extends Error {
  constructor() {
    super('A training run is already in progress for this business.');
    this.name = 'ForecastTrainingInProgressError';
  }
}

const activeTrainingBusinesses = new Set();

function artifactsDirectory() {
  return env.forecastArtifactsDirectory
    ? path.resolve(env.forecastArtifactsDirectory)
    : path.join(FORECASTING_DIRECTORY, 'artifacts');
}

function requireDatabase() {
  if (!pool) {
    const error = new ForecastingUnavailableError();
    error.message = 'The database is not configured for forecasting.';
    throw error;
  }
}

function productArtifactPath(businessId, productId, fileName) {
  return path.join(
    artifactsDirectory(),
    String(businessId),
    String(productId),
    fileName,
  );
}

async function readModelMetadata(businessId, productId) {
  try {
    const contents = await fs.readFile(
      productArtifactPath(businessId, productId, 'metadata.json'),
      'utf8',
    );
    return JSON.parse(contents);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function runPython(payload) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(
        env.forecastPythonExecutable,
        [PYTHON_SCRIPT],
        {
          cwd: BACKEND_DIRECTORY,
          env: {
            ...process.env,
            FORECAST_ARTIFACTS_DIR: artifactsDirectory(),
          },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        },
      );
    } catch (error) {
      console.error('Could not start forecasting worker:', error.code ?? error.name);
      reject(new ForecastingUnavailableError());
      return;
    }

    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let settled = false;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, WORKER_TIMEOUT_MS);
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(new ForecastingUnavailableError());
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > MAX_WORKER_OUTPUT_BYTES) {
        child.kill();
        return;
      }
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 4000) stderr += chunk.slice(0, 4000 - stderr.length);
    });
    child.once('error', (error) => {
      console.error('Forecasting worker could not start:', error.code ?? error.name);
      fail();
    });
    child.once('close', (code) => {
      if (settled) return;
      clearTimeout(timeout);
      if (timedOut || code !== 0 || outputBytes > MAX_WORKER_OUTPUT_BYTES) {
        console.error('Forecasting worker exited unsuccessfully:', {
          code,
          timedOut,
          error: stderr.trim().slice(0, 1000),
        });
        fail();
        return;
      }
      try {
        const result = JSON.parse(stdout);
        settled = true;
        resolve(result);
      } catch {
        console.error('Forecasting worker returned invalid JSON.');
        fail();
      }
    });
    child.stdin.once('error', (error) => {
      if (error.code !== 'EPIPE') {
        console.error('Could not send input to forecasting worker:', error.code);
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

async function loadBusinessData(
  businessId,
  { includeSalesSummary = true } = {},
) {
  requireDatabase();
  const observedHistorySummaryQuery = includeSalesSummary
    ? pool.query(
        `SELECT
           si.product_id,
           MIN((s.sale_date AT TIME ZONE 'UTC')::date)::text AS first_sale_date,
           MAX((s.sale_date AT TIME ZONE 'UTC')::date)::text AS last_sale_date,
           COUNT(DISTINCT (s.sale_date AT TIME ZONE 'UTC')::date)::int AS recorded_sale_days
         FROM sales s
         JOIN sale_items si
           ON si.business_id = s.business_id
          AND si.sale_id = s.id
         WHERE s.business_id = $1
           AND s.status = 'completed'
         GROUP BY si.product_id
         ORDER BY si.product_id`,
        [businessId],
      )
    : Promise.resolve({ rows: [] });
  const verifiedHistorySummaryQuery = includeSalesSummary
    ? pool.query(
        `SELECT
           si.product_id,
           MIN((s.sale_date AT TIME ZONE 'UTC')::date)::text AS first_sale_date,
           MAX((s.sale_date AT TIME ZONE 'UTC')::date)::text AS last_sale_date,
           COUNT(DISTINCT (s.sale_date AT TIME ZONE 'UTC')::date)::int AS recorded_sale_days
         FROM sales s
         JOIN sale_items si
           ON si.business_id = s.business_id
          AND si.sale_id = s.id
         JOIN business_daily_sales_coverage c
           ON c.business_id = s.business_id
          AND c.coverage_date = (s.sale_date AT TIME ZONE 'UTC')::date
          AND c.coverage_status = 'complete'
          AND c.data_source = s.data_source
          AND (
            c.data_source <> 'synthetic_demo'
            OR c.source_reference = s.source_reference
          )
         WHERE s.business_id = $1
           AND s.status = 'completed'
         GROUP BY si.product_id
         ORDER BY si.product_id`,
        [businessId],
      )
    : Promise.resolve({ rows: [] });
  const [
    businessResult,
    productsResult,
    observedHistoryResult,
    verifiedHistoryResult,
    coverageResult,
  ] = await Promise.all([
    pool.query(
      'SELECT id, CURRENT_DATE::text AS as_of_date FROM businesses WHERE id = $1',
      [businessId],
    ),
    pool.query(
      `SELECT
         p.id AS product_id,
         p.name AS product_name,
         p.sku,
         p.purchase_price,
         p.stock_quantity AS current_stock,
         p.reorder_level,
         p.unit_of_measure,
         c.name AS category_name,
         s.name AS supplier_name
       FROM products p
       LEFT JOIN categories c
         ON c.business_id = p.business_id
        AND c.id = p.category_id
       LEFT JOIN suppliers s
         ON s.business_id = p.business_id
        AND s.id = p.supplier_id
       WHERE p.business_id = $1
       ORDER BY p.name, p.id`,
      [businessId],
    ),
    observedHistorySummaryQuery,
    verifiedHistorySummaryQuery,
    pool.query(
      `SELECT coverage_date::text AS coverage_date, coverage_status,
              data_source, source_reference
       FROM business_daily_sales_coverage
       WHERE business_id = $1
       ORDER BY coverage_date`,
      [businessId],
    ),
  ]);
  if (businessResult.rowCount === 0) return null;

  const makeSummaryMap = (rows) => new Map(rows.map((row) => [
    String(row.product_id),
    {
      first_sale_date: String(row.first_sale_date).slice(0, 10),
      last_sale_date: String(row.last_sale_date).slice(0, 10),
      recorded_sale_days: Number(row.recorded_sale_days),
    },
  ]));
  const observedHistorySummaries = makeSummaryMap(observedHistoryResult.rows);
  const verifiedHistorySummaries = makeSummaryMap(verifiedHistoryResult.rows);
  const {
    verified_coverage_dates: verifiedCoverageDates,
    ...coverage
  } = summarizeCoverage(coverageResult.rows);
  const historySummaries = coverage.status === 'verified'
    ? verifiedHistorySummaries
    : observedHistorySummaries;
  return {
    asOfDate: String(businessResult.rows[0].as_of_date).slice(0, 10),
    products: productsResult.rows.map((row) => ({
      ...row,
      product_id: String(row.product_id),
      purchase_price: Number(row.purchase_price),
      current_stock: Number(row.current_stock),
      reorder_level: Number(row.reorder_level),
    })),
    historySummaries,
    coverage,
    verifiedCoverageDates,
  };
}

async function loadDailyHistories(businessId, productIds) {
  if (productIds.length === 0) return new Map();
  const result = await pool.query(
    `SELECT
       si.product_id,
       (s.sale_date AT TIME ZONE 'UTC')::date::text AS sale_date,
       SUM(si.quantity) AS quantity_sold
     FROM sales s
     JOIN sale_items si
       ON si.business_id = s.business_id
      AND si.sale_id = s.id
     JOIN business_daily_sales_coverage c
       ON c.business_id = s.business_id
      AND c.coverage_date = (s.sale_date AT TIME ZONE 'UTC')::date
      AND c.coverage_status = 'complete'
      AND c.data_source = s.data_source
      AND (
        c.data_source <> 'synthetic_demo'
        OR c.source_reference = s.source_reference
      )
     WHERE s.business_id = $1
       AND s.status = 'completed'
       AND si.product_id = ANY($2::bigint[])
     GROUP BY si.product_id, (s.sale_date AT TIME ZONE 'UTC')::date
     ORDER BY si.product_id, (s.sale_date AT TIME ZONE 'UTC')::date`,
    [businessId, productIds],
  );
  const histories = new Map();
  for (const row of result.rows) {
    const key = String(row.product_id);
    const records = histories.get(key) ?? [];
    records.push({
      sale_date: normalizeSaleDate(row.sale_date),
      quantity_sold: row.quantity_sold,
    });
    histories.set(key, records);
  }
  return histories;
}

function getHistorySummaryStats(summary, coverage, asOfDate) {
  const firstDate = summary?.first_sale_date ?? null;
  const lastSaleDate = summary?.last_sale_date ?? null;
  const isVerified = coverage.status === 'verified';
  return {
    first_date: coverage.first_verified_date ?? firstDate,
    last_date: coverage.latest_verified_date ?? lastSaleDate,
    last_sale_date: lastSaleDate,
    as_of_date: coverage.latest_verified_date ?? asOfDate ?? null,
    latest_verified_date: coverage.latest_verified_date,
    coverage_status: coverage.status,
    calendar_days: coverage.verified_calendar_days,
    verified_calendar_days: coverage.verified_calendar_days,
    observed_sale_days: summary?.recorded_sale_days ?? 0,
    positive_demand_days: isVerified ? summary?.recorded_sale_days ?? 0 : 0,
    recorded_positive_demand_days: summary?.recorded_sale_days ?? 0,
  };
}

function getHistoryStats(records = [], coverage, asOfDate) {
  const dates = records
    .map((row) => normalizeSaleDate(row.sale_date))
    .sort();
  return getHistorySummaryStats(
    dates.length
      ? {
          first_sale_date: dates[0],
          last_sale_date: dates[dates.length - 1],
          recorded_sale_days: new Set(
            records
              .filter((row) => Number(row.quantity_sold) > 0)
              .map((row) => normalizeSaleDate(row.sale_date)),
          ).size,
        }
      : null,
    coverage,
    asOfDate,
  );
}

export function historyEligibility(stats) {
  const reasons = [];
  if (stats.coverage_status !== 'verified') {
    reasons.push(
      stats.coverage_status === 'incomplete'
        ? INCOMPLETE_COVERAGE_WARNING
        : COVERAGE_WARNING,
    );
  }
  if (stats.verified_calendar_days < MIN_HISTORY_DAYS) {
    reasons.push(
      `At least ${MIN_HISTORY_DAYS} verified calendar days are required.`,
    );
  }
  if (stats.positive_demand_days < MIN_POSITIVE_DEMAND_DAYS) {
    reasons.push(
      `At least ${MIN_POSITIVE_DEMAND_DAYS} verified days with positive demand are required.`,
    );
  }
  return reasons;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value;
}

function validMetrics(metrics) {
  const valid = metrics
    && Number.isFinite(metrics.mae)
    && metrics.mae >= 0
    && Number.isFinite(metrics.rmse)
    && metrics.rmse >= 0
    && (
      metrics.mape === null
      || (Number.isFinite(metrics.mape) && metrics.mape >= 0)
    )
    && Number.isInteger(metrics.mape_observations)
    && metrics.mape_observations >= 0;
  const additionalMetricsValid = valid
    && Number.isFinite(metrics.smape)
    && metrics.smape >= 0
    && metrics.smape <= 200
    && (
      metrics.r2 === null
      || Number.isFinite(metrics.r2)
    )
    && Number.isInteger(metrics.observations)
    && metrics.observations > 0
    && metrics.mape_observations <= metrics.observations;
  return Boolean(
    additionalMetricsValid
    && (
      metrics.mape === null
        ? metrics.mape_observations === 0
        : metrics.mape_observations > 0
    ),
  );
}

function validPredictionSeries(series, metadata) {
  if (
    !Array.isArray(series)
    || series.length !== metadata.test_observations
    || series.length === 0
  ) {
    return false;
  }
  for (let index = 0; index < series.length; index += 1) {
    const point = series[index];
    if (
      !validDate(point.date)
      || !Number.isFinite(point.actual_demand)
      || point.actual_demand < 0
      || !Number.isFinite(point.predicted_demand)
      || point.predicted_demand < 0
    ) {
      return false;
    }
    if (index > 0) {
      const previous = new Date(`${series[index - 1].date}T00:00:00Z`);
      previous.setUTCDate(previous.getUTCDate() + 1);
      if (previous.toISOString().slice(0, 10) !== point.date) return false;
    }
  }
  return series[0].date === metadata.evaluation_test_from
    && series.at(-1).date === metadata.evaluation_test_through;
}

function validModelComparison(comparison, selectedAlgorithm, testObservations) {
  return Array.isArray(comparison)
    && comparison.length >= 2
    && comparison.some((row) => row.algorithm === selectedAlgorithm && row.selected)
    && comparison.some((row) => row.algorithm === 'moving_average_7_day')
    && comparison.every((row) => (
      typeof row.algorithm === 'string'
      && typeof row.selected === 'boolean'
      && row.metrics?.observations === testObservations
      && validMetrics(row.metrics)
    ));
}

export function isValidatedModelMetadata(metadata, businessId, productId) {
  return Boolean(
    metadata
    && metadata.model_version === MODEL_VERSION
    && metadata.coverage_status === 'verified'
    && ['business', 'synthetic_demo'].includes(metadata.coverage_source)
    && String(metadata.business_id) === String(businessId)
    && String(metadata.product_id) === String(productId)
    && typeof metadata.training_run_id === 'string'
    && metadata.training_run_id.length > 0
    && metadata.evaluation_method === 'chronological_rolling_one_day_ahead'
    && metadata.model_selection_metric === 'validation_mae'
    && Number.isInteger(metadata.training_observations)
    && metadata.training_observations >= MIN_TRAINING_SAMPLES
    && Number.isInteger(metadata.validation_observations)
    && metadata.validation_observations >= 1
    && Number.isInteger(metadata.model_fit_observations)
    && metadata.model_fit_observations
      === metadata.training_observations + metadata.validation_observations
    && Number.isInteger(metadata.test_observations)
    && metadata.test_observations >= 2
    && metadata.evaluation_horizon_days === metadata.test_observations
    && validDate(metadata.training_data_from)
    && validDate(metadata.training_data_through)
    && validDate(metadata.validation_data_from)
    && validDate(metadata.validation_data_through)
    && validDate(metadata.model_fit_data_through)
    && validDate(metadata.evaluation_test_from)
    && validDate(metadata.evaluation_test_through)
    && validDate(metadata.latest_verified_coverage_date)
    && metadata.training_data_from <= metadata.training_data_through
    && metadata.training_data_through < metadata.validation_data_from
    && metadata.validation_data_from <= metadata.validation_data_through
    && metadata.validation_data_through === metadata.model_fit_data_through
    && metadata.model_fit_data_through < metadata.evaluation_test_from
    && metadata.evaluation_test_from <= metadata.evaluation_test_through
    && metadata.latest_verified_coverage_date >= metadata.evaluation_test_through
    && validMetrics(metadata.selected_test_metrics)
    && validPredictionSeries(metadata.selected_test_predictions, metadata)
    && validModelComparison(
      metadata.model_comparison,
      metadata.algorithm,
      metadata.test_observations,
    ),
  );
}

function isLegacyForecastableMetadata(metadata, businessId, productId) {
  const metrics = metadata?.selected_test_metrics;
  const validLegacyMetrics = metrics
    && Number.isFinite(metrics.mae)
    && metrics.mae >= 0
    && Number.isFinite(metrics.rmse)
    && metrics.rmse >= 0
    && Number.isInteger(metrics.mape_observations)
    && metrics.mape_observations >= 0
    && (
      metrics.mape === null
        ? metrics.mape_observations === 0
        : Number.isFinite(metrics.mape) && metrics.mape >= 0
    );
  return Boolean(
    metadata
    && metadata.model_version === LEGACY_MODEL_VERSION
    && metadata.coverage_status === 'verified'
    && String(metadata.business_id) === String(businessId)
    && String(metadata.product_id) === String(productId)
    && typeof metadata.training_run_id === 'string'
    && metadata.training_run_id.length > 0
    && typeof metadata.algorithm === 'string'
    && metadata.algorithm.length > 0
    && metadata.evaluation_method === 'chronological_rolling_one_day_ahead'
    && validDate(metadata.training_data_from)
    && validDate(metadata.training_data_through)
    && validDate(metadata.evaluation_test_from)
    && validDate(metadata.evaluation_test_through)
    && validDate(metadata.latest_verified_coverage_date)
    && metadata.training_data_from <= metadata.training_data_through
    && metadata.training_data_through < metadata.evaluation_test_from
    && metadata.evaluation_test_from <= metadata.evaluation_test_through
    && metadata.latest_verified_coverage_date >= metadata.evaluation_test_through
    && validLegacyMetrics
  );
}

export function isForecastableModelMetadata(metadata, businessId, productId) {
  return isValidatedModelMetadata(metadata, businessId, productId)
    || isLegacyForecastableMetadata(metadata, businessId, productId);
}

export function classifyInventoryRecommendation(product, forecast) {
  const currentStock = Number(product.current_stock);
  const reorderLevel = Number(product.reorder_level);
  if (
    !Number.isFinite(currentStock)
    || currentStock < 0
    || !Number.isFinite(reorderLevel)
    || reorderLevel < 0
  ) {
    return {
      recommendation_category: 'Insufficient Historical Data',
      reason: 'Valid current stock and reorder-level values are unavailable.',
      predicted_demand: null,
      projected_stock_after_horizon: null,
      reorder_point: null,
      recommended_quantity: null,
    };
  }

  const predictedDemand = forecast?.status === 'ready'
    && Number.isFinite(forecast.forecast_total)
    && forecast.forecast_total >= 0
    ? forecast.forecast_total
    : null;
  const projectedStock = predictedDemand === null
    ? null
    : Number((currentStock - predictedDemand).toFixed(3));

  if (currentStock <= reorderLevel) {
    return {
      recommendation_category: 'Reorder Stock',
      reason: forecast?.status === 'incomplete_data_coverage'
        ? `Current on-hand stock is at or below the configured reorder level. ${COVERAGE_WARNING}`
        : 'Current on-hand stock is at or below the configured reorder level.',
      predicted_demand: predictedDemand,
      projected_stock_after_horizon: projectedStock,
      reorder_point: null,
      recommended_quantity: null,
    };
  }

  if (predictedDemand === null) {
    return {
      recommendation_category: forecast?.status === 'incomplete_data_coverage'
        ? 'Incomplete Data Coverage'
        : 'Insufficient Historical Data',
      reason: forecast?.status === 'incomplete_data_coverage'
        ? COVERAGE_WARNING
        : 'No validated demand forecast is available; future demand is not estimated.',
      predicted_demand: null,
      projected_stock_after_horizon: null,
      reorder_point: null,
      recommended_quantity: null,
    };
  }

  if (projectedStock <= reorderLevel) {
    return {
      recommendation_category: 'Monitor Stock',
      reason: 'Forecast demand is expected to bring stock to or below the configured reorder level during the selected horizon.',
      predicted_demand: predictedDemand,
      projected_stock_after_horizon: projectedStock,
      reorder_point: null,
      recommended_quantity: null,
    };
  }

  return {
    recommendation_category: 'Stock Sufficient',
    reason: 'Projected stock remains above the configured reorder level for the selected horizon.',
    predicted_demand: predictedDemand,
    projected_stock_after_horizon: projectedStock,
    reorder_point: null,
    recommended_quantity: null,
  };
}

function observedHistory(records, maximumCalendarDays = 90) {
  if (records.length === 0) return [];
  const lastDate = normalizeSaleDate(records.at(-1).sale_date);
  const firstDate = new Date(`${lastDate}T00:00:00Z`);
  firstDate.setUTCDate(firstDate.getUTCDate() - maximumCalendarDays + 1);
  const firstDateText = firstDate.toISOString().slice(0, 10);
  return records
    .filter((row) => normalizeSaleDate(row.sale_date) >= firstDateText)
    .map((row) => ({
      date: normalizeSaleDate(row.sale_date),
      actual_demand: Number(row.quantity_sold),
    }));
}

function productWithReadiness(product, stats, metadata, businessId) {
  const reasons = historyEligibility(stats);
  const incompleteCoverage = stats.coverage_status !== 'verified';
  const validMetadata = isForecastableModelMetadata(
    metadata,
    businessId,
    product.product_id,
  );
  return {
    product_id: product.product_id,
    product_name: product.product_name,
    sku: product.sku,
    current_stock: product.current_stock,
    reorder_level: product.reorder_level,
    category_name: product.category_name,
    supplier_name: product.supplier_name,
    history: stats,
    readiness: incompleteCoverage
      ? 'incomplete_data_coverage'
      : reasons.length === 0
        ? 'sufficient_history'
        : 'insufficient_history',
    reasons,
    model_status: incompleteCoverage
      ? 'coverage_unverified'
      : validMetadata
        ? 'trained'
        : metadata
          ? 'unvalidated'
          : 'not_trained',
    model: validMetadata
      ? {
          training_run_id: metadata.training_run_id,
          algorithm: metadata.algorithm,
          model_version: metadata.model_version,
          trained_at: metadata.trained_at,
          training_data_through: metadata.training_data_through,
        }
      : null,
  };
}

export async function getForecastOverview(businessId) {
  const businessData = await loadBusinessData(businessId);
  if (!businessData) return null;
  const products = await Promise.all(
    businessData.products.map(async (product) => {
      const metadata = await readModelMetadata(businessId, product.product_id);
      const stats = getHistorySummaryStats(
        businessData.historySummaries.get(product.product_id),
        businessData.coverage,
        businessData.asOfDate,
      );
      return productWithReadiness(
        product,
        stats,
        metadata,
        businessId,
      );
    }),
  );
  const sufficient = products.filter(
    (product) => product.readiness === 'sufficient_history',
  ).length;
  const trained = products.filter((product) => product.model_status === 'trained').length;
  const requiringAttention = products.filter(
    (product) =>
      product.readiness !== 'sufficient_history'
      || product.model_status !== 'trained',
  ).length;
  return {
    status: products.length === 0
      ? 'no_products'
      : businessData.coverage.status !== 'verified'
        ? 'incomplete_data_coverage'
        : sufficient === 0
          ? 'insufficient_history'
          : trained === 0
            ? 'not_trained'
            : 'ready',
    coverage: businessData.coverage,
    summary: {
      total_products: products.length,
      products_with_sufficient_history: sufficient,
      products_with_trained_models: trained,
      products_requiring_attention: requiringAttention,
      product_demand_days: [...businessData.historySummaries.values()].reduce(
        (total, summary) => total + Number(summary.recorded_sale_days ?? 0),
        0,
      ),
    },
    minimum_history: {
      calendar_days: MIN_HISTORY_DAYS,
      positive_demand_days: MIN_POSITIVE_DEMAND_DAYS,
    },
    products,
  };
}

async function loadProduct(businessId, productId) {
  requireDatabase();
  const businessData = await loadBusinessData(businessId);
  if (!businessData) return null;
  const product = businessData.products.find(
    (row) => row.product_id === String(productId),
  );
  if (!product) return null;
  const [historyResult, verifiedHistories] = await Promise.all([
    pool.query(
      `SELECT
         (s.sale_date AT TIME ZONE 'UTC')::date::text AS sale_date,
         SUM(si.quantity) AS quantity_sold
       FROM sales s
       JOIN sale_items si
         ON si.business_id = s.business_id
        AND si.sale_id = s.id
       WHERE s.business_id = $1
         AND si.product_id = $2
         AND s.status = 'completed'
       GROUP BY (s.sale_date AT TIME ZONE 'UTC')::date
       ORDER BY (s.sale_date AT TIME ZONE 'UTC')::date`,
      [businessId, productId],
    ),
    loadDailyHistories(businessId, [productId]),
  ]);
  return {
    product,
    asOfDate: businessData.asOfDate,
    coverage: businessData.coverage,
    verifiedCoverageDates: businessData.verifiedCoverageDates,
    verifiedHistory: verifiedHistories.get(String(productId)) ?? [],
    history: historyResult.rows.map((row) => ({
      sale_date: normalizeSaleDate(row.sale_date),
      quantity_sold: row.quantity_sold,
    })),
  };
}

function statusWithoutForecast(
  history,
  stats,
  status,
  metadata = null,
) {
  return {
    status,
    reasons: historyEligibility(stats),
    coverage_status: stats.coverage_status,
    latest_verified_coverage_date: stats.latest_verified_date,
    history_stats: stats,
    history: observedHistory(history),
    historical: observedHistory(history),
    forecast: [],
    model: metadata
      ? {
          training_run_id: metadata.training_run_id,
          model_version: metadata.model_version,
          coverage_status: metadata.coverage_status,
          coverage_source: metadata.coverage_source,
          algorithm: metadata.algorithm,
        }
      : null,
    model_performance: metadata
      ? metadata.selected_test_metrics ?? null
      : null,
  };
}

function forecastContext(product, result, horizonDays) {
  return {
    product_name: product.product_name,
    sku: product.sku,
    forecast_horizon_days: horizonDays,
    predicted_demand_total: result.forecast_total,
    current_stock: product.current_stock,
    reorder_level: product.reorder_level,
    projected_stock_after_horizon:
      product.current_stock - result.forecast_total,
  };
}

export async function getProductForecast(
  businessId,
  productId,
  { horizonDays, includeExplanation },
) {
  const loaded = await loadProduct(businessId, productId);
  if (!loaded) return null;
  const verifiedHistory = loaded.coverage.status === 'verified'
    ? loaded.verifiedHistory
    : loaded.history;
  const stats = getHistoryStats(
    verifiedHistory,
    loaded.coverage,
    loaded.asOfDate,
  );
  const displayHistory = loaded.coverage.status === 'verified'
    ? loaded.verifiedHistory
    : loaded.history;
  const metadata = await readModelMetadata(businessId, productId);
  const validMetadata = isForecastableModelMetadata(
    metadata,
    businessId,
    productId,
  );
  if (stats.coverage_status !== 'verified') {
    return {
      product: loaded.product,
      horizon_days: horizonDays,
      ...statusWithoutForecast(
        displayHistory,
        stats,
        'incomplete_data_coverage',
      ),
    };
  }
  if (historyEligibility(stats).length > 0) {
    const unavailable = statusWithoutForecast(
      displayHistory,
      stats,
      'insufficient_history',
    );
    return {
      product: loaded.product,
      horizon_days: horizonDays,
      ...unavailable,
    };
  }
  if (!validMetadata) {
    return {
      product: loaded.product,
      horizon_days: horizonDays,
      ...statusWithoutForecast(
        displayHistory,
        stats,
        metadata ? 'unvalidated_model' : 'model_not_trained',
      ),
    };
  }

  const result = await runPython({
    action: 'forecast',
    business_id: businessId,
    product: { product_id: productId },
    history: loaded.verifiedHistory,
    horizon_days: horizonDays,
    as_of_date: loaded.asOfDate,
    verified_coverage_dates: loaded.verifiedCoverageDates,
    coverage_source: loaded.coverage.data_source,
  });
  if (result.status !== 'ready') {
    return {
      product: loaded.product,
      horizon_days: horizonDays,
      ...result,
    };
  }

  const response = {
    product: loaded.product,
    horizon_days: horizonDays,
    ...result,
    model_performance: result.model?.selected_test_metrics ?? null,
  };
  if (includeExplanation) {
    response.explanation = await explainForecast(
      forecastContext(loaded.product, result, horizonDays),
    );
  }
  return response;
}

export async function getForecastRecommendations(
  businessId,
  { horizonDays, includeExplanation },
) {
  const businessData = await loadBusinessData(businessId);
  if (!businessData) return null;

  const withMetadata = await Promise.all(
    businessData.products.map(async (product) => ({
      product,
      historyStats: getHistorySummaryStats(
        businessData.historySummaries.get(product.product_id),
        businessData.coverage,
        businessData.asOfDate,
      ),
      metadata: await readModelMetadata(businessId, product.product_id),
    })),
  );
  const trainable = withMetadata.filter(
    ({ product, historyStats, metadata }) =>
      historyStats.coverage_status === 'verified'
      && historyEligibility(historyStats).length === 0
      && isForecastableModelMetadata(
        metadata,
        businessId,
        product.product_id,
      ),
  );
  const histories = await loadDailyHistories(
    businessId,
    trainable.map(({ product }) => product.product_id),
  );
  let forecastById = new Map();
  if (trainable.length > 0) {
    const result = await runPython({
      action: 'forecast_batch',
      business_id: businessId,
      horizon_days: horizonDays,
      as_of_date: businessData.asOfDate,
      verified_coverage_dates: businessData.verifiedCoverageDates,
      coverage_source: businessData.coverage.data_source,
      products: trainable.map(({ product }) => ({
        product_id: product.product_id,
        history: histories.get(product.product_id) ?? [],
      })),
    });
    forecastById = new Map(
      (result.products ?? []).map((forecast) => [
        forecast.product_id,
        forecast,
      ]),
    );
  }

  const products = withMetadata.map(({ product, historyStats, metadata }) => {
    const forecast = forecastById.get(product.product_id) ?? {
      status: historyStats.coverage_status !== 'verified'
        ? 'incomplete_data_coverage'
        : historyEligibility(historyStats).length > 0
          ? 'insufficient_history'
          : metadata
            ? 'unvalidated_model'
            : 'model_not_trained',
    };
    const classification = classifyInventoryRecommendation(product, forecast);
    const commonFields = {
      product_id: product.product_id,
      product_name: product.product_name,
      sku: product.sku,
      current_stock: product.current_stock,
      available_stock: null,
      reorder_level: product.reorder_level,
      purchase_cost_per_unit: product.purchase_price,
      unit_of_measure: product.unit_of_measure,
      supplier_name: product.supplier_name,
      supplier_lead_time_days: null,
      safety_stock: null,
      horizon_days: horizonDays,
      predicted_demand: classification.predicted_demand,
      forecasted_demand: classification.predicted_demand,
      projected_stock_after_horizon:
        classification.projected_stock_after_horizon,
      reorder_point: null,
      recommended_quantity: null,
      recommended_order_quantity: null,
      order_quantity_available: false,
      recommendation_category: classification.recommendation_category,
      reason: classification.reason,
      history: historyStats,
      latest_verified_coverage_date: historyStats.latest_verified_date,
      data_limitations: [
        'Available stock cannot be calculated because reserved and unavailable quantities are not stored; current_stock is on-hand stock.',
        'Supplier lead time and safety stock are not available, so a calculated reorder point and order quantity are omitted.',
        'No business-defined overstock threshold is configured; overstock risk is not classified.',
        'The schema does not attest that dates without sale rows are complete zero-demand periods.',
      ],
    };
    if (
      forecast?.status === 'ready'
      && classification.predicted_demand !== null
    ) {
      const currentlyAtReorder = product.current_stock <= product.reorder_level;
      const projectedAtReorder =
        classification.projected_stock_after_horizon <= product.reorder_level;
      const reasons = [];
      if (currentlyAtReorder) reasons.push('Current stock is at or below the reorder level.');
      if (!currentlyAtReorder && projectedAtReorder) {
        reasons.push('Forecast demand projects stock to the reorder level or below.');
      }
      const warnings = forecast.stale_model
        ? ['New completed sales exist after the model training date.']
        : [];
      return {
        ...commonFields,
        status: reasons.length ? 'ATTENTION' : 'MONITOR',
        reasons,
        model_stale: forecast.stale_model,
        model_status: 'trained',
        warnings,
        model_performance: forecast.model?.selected_test_metrics ?? null,
      };
    }
    const readiness = productWithReadiness(
      product,
      historyStats,
      metadata,
      businessId,
    );
    const currentlyAtReorder = product.current_stock <= product.reorder_level;
    const modelUnavailable = forecast
      && ![
        'incomplete_data_coverage',
        'insufficient_history',
        'model_not_trained',
      ].includes(forecast.status);
    const reasons = [...readiness.reasons];
    if (currentlyAtReorder) {
      reasons.unshift('Current stock is at or below the reorder level.');
    } else if (modelUnavailable) {
      reasons.unshift('The saved forecasting model is unavailable for this product.');
    } else if (readiness.readiness === 'sufficient_history') {
      reasons.unshift('No demand forecast is available until a model has been trained.');
    }
    const dataLimitations = [...commonFields.data_limitations];
    if (classification.predicted_demand === null) {
      dataLimitations.push(
        'No validated forecast is available; forecast demand and projected stock are omitted.',
      );
    }
    return {
      ...commonFields,
      data_limitations: dataLimitations,
      status: currentlyAtReorder
        ? 'ATTENTION'
        : readiness.readiness === 'incomplete_data_coverage'
          ? 'INCOMPLETE_DATA_COVERAGE'
          : readiness.readiness === 'insufficient_history'
          ? 'INSUFFICIENT_HISTORY'
          : modelUnavailable
            ? 'MODEL_UNAVAILABLE'
            : 'MODEL_NOT_TRAINED',
      reasons,
      model_status: forecast?.status ?? readiness.model_status,
    };
  });

  const attentionProducts = products.filter(
    (product) => product.status === 'ATTENTION',
  );
  const response = {
    horizon_days: horizonDays,
    summary: {
      products_checked: products.length,
      products_requiring_attention: attentionProducts.length,
      products_with_forecasts: products.filter(
        (product) => product.predicted_demand !== null,
      ).length,
      recommendation_categories: products.reduce((counts, product) => {
        counts[product.recommendation_category] =
          (counts[product.recommendation_category] ?? 0) + 1;
        return counts;
      }, {}),
      overstock_risk_assessed: false,
    },
    limitations: [
      'Available stock cannot be calculated because reserved and unavailable quantities are not stored; current_stock is on-hand stock.',
      'The schema does not provide supplier lead time or safety stock; reorder points and order quantities are not calculated.',
      'No business-defined overstock threshold is configured; overstock risk is not classified.',
      businessData.coverage.status === 'verified'
        ? `Recommendations use the configured reorder level and a validated model forecast when available. Complete daily coverage is verified through ${businessData.coverage.latest_verified_date}; days without matching sales are treated as zero only within this verified source.`
        : `Recommendations use the configured reorder level and a validated model forecast when available. ${businessData.coverage.warning}`,
    ],
    coverage: businessData.coverage,
    products,
  };
  if (includeExplanation && attentionProducts.length > 0) {
    response.explanation = await explainForecast({
      horizon_days: horizonDays,
      products: attentionProducts.map((product) => ({
        product_name: product.product_name,
        sku: product.sku,
        current_stock: product.current_stock,
        reorder_level: product.reorder_level,
        predicted_demand: product.predicted_demand,
        projected_stock_after_horizon: product.projected_stock_after_horizon,
        reasons: product.reasons,
      })),
    });
  }
  return response;
}

export async function getForecastModelPerformance(businessId) {
  const businessData = await loadBusinessData(businessId, {
    includeSalesSummary: false,
  });
  if (!businessData) return null;
  if (businessData.products.length === 0) {
    return {
      status: 'not_trained',
      trained_models: 0,
      coverage: businessData.coverage,
      reason: 'No products are available for model evaluation.',
      metrics: EVALUATION_METRIC_DESCRIPTIONS,
      models: [],
    };
  }
  if (businessData.coverage.status !== 'verified') {
    return {
      status: 'data_coverage_unverified',
      trained_models: 0,
      coverage: businessData.coverage,
      reason: businessData.coverage.warning,
      metrics: EVALUATION_METRIC_DESCRIPTIONS,
      models: [],
    };
  }
  const models = await Promise.all(
    businessData.products.map(async (product) => {
      const metadata = await readModelMetadata(businessId, product.product_id);
      if (!isValidatedModelMetadata(metadata, businessId, product.product_id)) {
        return null;
      }
      return {
        product_id: product.product_id,
        product_name: product.product_name,
        sku: product.sku,
        training_run_id: metadata.training_run_id,
        model_version: metadata.model_version,
        coverage_status: metadata.coverage_status,
        coverage_source: metadata.coverage_source,
        algorithm: metadata.algorithm,
        trained_at: metadata.trained_at,
        training_data_from: metadata.training_data_from,
        training_data_through: metadata.training_data_through,
        training_observations: metadata.training_observations,
        validation_data_from: metadata.validation_data_from,
        validation_data_through: metadata.validation_data_through,
        validation_observations: metadata.validation_observations,
        model_fit_data_through: metadata.model_fit_data_through,
        model_fit_observations: metadata.model_fit_observations,
        evaluation_test_from: metadata.evaluation_test_from,
        evaluation_test_through: metadata.evaluation_test_through,
        test_observations: metadata.test_observations,
        evaluation_method: metadata.evaluation_method,
        evaluation_status: 'validated',
        validation_metrics: metadata.validation_metrics,
        selected_test_metrics: metadata.selected_test_metrics,
        baseline_test_metrics: metadata.baseline_test_metrics,
        model_comparison: metadata.model_comparison,
        selected_test_predictions: metadata.selected_test_predictions,
        model_selection_metric: metadata.model_selection_metric,
        selected_beats_baseline_on_validation:
          metadata.selected_beats_baseline_on_validation,
      };
    }),
  );
  const trainedModels = models.filter(Boolean);
  return {
    status: trainedModels.length ? 'available' : 'not_trained',
    trained_models: trainedModels.length,
    coverage: businessData.coverage,
    metrics: EVALUATION_METRIC_DESCRIPTIONS,
    models: trainedModels,
  };
}

async function trainBusinessForecastModels(businessId) {
  const businessData = await loadBusinessData(businessId);
  if (!businessData) return null;
  const products = businessData.products.map((product) => ({
    product_id: product.product_id,
    product_name: product.product_name,
    business_id: businessId,
  }));
  if (products.length === 0) {
    return {
      status: 'no_products',
      models_trained: 0,
      minimum_history: {
        calendar_days: MIN_HISTORY_DAYS,
        positive_demand_days: MIN_POSITIVE_DEMAND_DAYS,
      },
      coverage: businessData.coverage,
      products: [],
    };
  }
  if (businessData.coverage.status !== 'verified') {
    return {
      status: 'data_coverage_unverified',
      models_trained: 0,
      minimum_history: {
        calendar_days: MIN_HISTORY_DAYS,
        positive_demand_days: MIN_POSITIVE_DEMAND_DAYS,
      },
      coverage: businessData.coverage,
      products: products.map((product) => {
        const stats = getHistorySummaryStats(
          businessData.historySummaries.get(product.product_id),
          businessData.coverage,
          businessData.asOfDate,
        );
        return {
          product_id: product.product_id,
          product_name: product.product_name,
          status: 'incomplete_data_coverage',
          history: stats,
          reasons: historyEligibility(stats),
        };
      }),
    };
  }
  const eligibleProducts = products.filter((product) => {
    return historyEligibility(
      getHistorySummaryStats(
        businessData.historySummaries.get(product.product_id),
        businessData.coverage,
        businessData.asOfDate,
      ),
    ).length === 0;
  });
  if (eligibleProducts.length === 0) {
    return {
      status: 'insufficient_history',
      models_trained: 0,
      minimum_history: {
        calendar_days: MIN_HISTORY_DAYS,
        positive_demand_days: MIN_POSITIVE_DEMAND_DAYS,
      },
      products: products.map((product) => {
        const stats = getHistorySummaryStats(
          businessData.historySummaries.get(product.product_id),
          businessData.coverage,
          businessData.asOfDate,
        );
        return {
          product_id: product.product_id,
          product_name: product.product_name,
          status: 'insufficient_history',
          history: stats,
          reasons: historyEligibility(stats),
        };
      }),
    };
  }

  const histories = await loadDailyHistories(
    businessId,
    eligibleProducts.map((product) => product.product_id),
  );
  const result = await runPython({
    action: 'train',
    as_of_date: businessData.asOfDate,
    verified_coverage_dates: businessData.verifiedCoverageDates,
    coverage_source: businessData.coverage.data_source,
    products: eligibleProducts,
    histories: Object.fromEntries(
      eligibleProducts.map((product) => [
        product.product_id,
        histories.get(product.product_id) ?? [],
      ]),
    ),
  });
  const trainedResults = new Map(
    result.products.map((product) => [product.product_id, product]),
  );
  return {
    ...result,
    products: products.map((product) => {
      const trainedResult = trainedResults.get(product.product_id);
      if (trainedResult) return trainedResult;
      const stats = getHistorySummaryStats(
        businessData.historySummaries.get(product.product_id),
        businessData.coverage,
        businessData.asOfDate,
      );
      return {
        product_id: product.product_id,
        product_name: product.product_name,
        status: 'insufficient_history',
        history: stats,
        reasons: historyEligibility(stats),
      };
    }),
  };
}

export async function trainForecastModels(businessId) {
  const key = String(businessId);
  if (activeTrainingBusinesses.has(key)) {
    throw new ForecastTrainingInProgressError();
  }
  activeTrainingBusinesses.add(key);
  try {
    return await trainBusinessForecastModels(key);
  } finally {
    activeTrainingBusinesses.delete(key);
  }
}
