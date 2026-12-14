import assert from 'node:assert/strict';
import test from 'node:test';
import forecastRouter from '../src/routes/forecast.routes.js';
import {
  classifyInventoryRecommendation,
  historyEligibility,
  isForecastableModelMetadata,
  isValidatedModelMetadata,
  normalizeSaleDate,
  summarizeCoverage,
} from '../src/services/forecast.service.js';

function product(overrides = {}) {
  return {
    current_stock: 20,
    reorder_level: 5,
    ...overrides,
  };
}

function readyForecast(forecastTotal) {
  return {
    status: 'ready',
    forecast_total: forecastTotal,
  };
}

test('normalizes PostgreSQL date values and rejects invalid dates', () => {
  assert.equal(
    normalizeSaleDate(new Date('2026-12-10T00:00:00.000Z')),
    '2026-12-10',
  );
  assert.equal(normalizeSaleDate('2026-12-10'), '2026-12-10');
  assert.throws(
    () => normalizeSaleDate(new Date(Number.NaN)),
    /invalid sale date/,
  );
});

test('classifies stock at the configured reorder level as reorder stock', () => {
  const result = classifyInventoryRecommendation(
    product({ current_stock: 5 }),
    null,
  );

  assert.equal(result.recommendation_category, 'Reorder Stock');
  assert.equal(result.predicted_demand, null);
  assert.equal(result.reorder_point, null);
  assert.equal(result.recommended_quantity, null);
});

test('includes available forecast while flagging stock already at reorder level', () => {
  const result = classifyInventoryRecommendation(
    product({ current_stock: 4 }),
    readyForecast(3),
  );

  assert.equal(result.recommendation_category, 'Reorder Stock');
  assert.equal(result.predicted_demand, 3);
  assert.equal(result.projected_stock_after_horizon, 1);
});

test('classifies projected depletion to the reorder level as monitor stock', () => {
  const result = classifyInventoryRecommendation(
    product(),
    readyForecast(15),
  );

  assert.equal(result.recommendation_category, 'Monitor Stock');
  assert.equal(result.projected_stock_after_horizon, 5);
});

test('classifies projected stock above the reorder level as sufficient', () => {
  const result = classifyInventoryRecommendation(
    product({ current_stock: 1000 }),
    readyForecast(10),
  );

  assert.equal(result.recommendation_category, 'Stock Sufficient');
  assert.equal(result.projected_stock_after_horizon, 990);
  assert.equal(Object.hasOwn(result, 'overstock_risk'), false);
});

test('does not estimate demand or quantities when forecast data is unavailable', () => {
  const result = classifyInventoryRecommendation(product(), {
    status: 'model_not_trained',
  });

  assert.equal(result.recommendation_category, 'Insufficient Historical Data');
  assert.equal(result.predicted_demand, null);
  assert.equal(result.projected_stock_after_horizon, null);
  assert.equal(result.reorder_point, null);
  assert.equal(result.recommended_quantity, null);
});

test('reports incomplete coverage separately without estimating demand', () => {
  const result = classifyInventoryRecommendation(
    product(),
    { status: 'incomplete_data_coverage' },
  );

  assert.equal(result.recommendation_category, 'Incomplete Data Coverage');
  assert.equal(result.predicted_demand, null);
  assert.equal(result.projected_stock_after_horizon, null);
  assert.match(result.reason, /coverage is not currently tracked/i);
});

test('preserves reorder alerts when forecast coverage is incomplete', () => {
  const result = classifyInventoryRecommendation(
    product({ current_stock: 4 }),
    { status: 'incomplete_data_coverage' },
  );

  assert.equal(result.recommendation_category, 'Reorder Stock');
  assert.equal(result.predicted_demand, null);
  assert.equal(result.projected_stock_after_horizon, null);
  assert.match(result.reason, /at or below the configured reorder level/i);
  assert.match(result.reason, /coverage is not currently tracked/i);
});

test('requires verified calendar days and positive-demand days for eligibility', () => {
  const eligible = {
    coverage_status: 'verified',
    verified_calendar_days: 56,
    positive_demand_days: 8,
  };
  assert.deepEqual(historyEligibility(eligible), []);

  const insufficient = historyEligibility({
    ...eligible,
    verified_calendar_days: 55,
    positive_demand_days: 7,
  });
  assert.equal(insufficient.length, 2);
  assert.match(insufficient[0], /56 verified calendar days/);
  assert.match(insufficient[1], /8 verified days with positive demand/);
});

test('never treats an unverified date span as eligible history', () => {
  const reasons = historyEligibility({
    coverage_status: 'untracked',
    verified_calendar_days: 0,
    positive_demand_days: 0,
    observed_sale_days: 365,
  });

  assert.equal(reasons.length, 3);
  assert.match(reasons[0], /coverage is not currently tracked/i);
});

test('marks only contiguous complete source-specific dates as verified coverage', () => {
  const rows = [
    '2026-01-01',
    '2026-01-02',
    '2026-01-03',
  ].map((coverage_date) => ({
    coverage_date,
    coverage_status: 'complete',
    data_source: 'synthetic_demo',
    source_reference: 'demo-forecast-v1',
  }));
  const verified = summarizeCoverage(rows);

  assert.equal(verified.status, 'verified');
  assert.equal(verified.verified_calendar_days, 3);
  assert.deepEqual(verified.verified_coverage_dates, [
    '2026-01-01',
    '2026-01-02',
    '2026-01-03',
  ]);
  assert.equal(summarizeCoverage([rows[0], rows[2]]).status, 'incomplete');
  assert.equal(summarizeCoverage([{ ...rows[0], coverage_status: 'incomplete' }]).status, 'incomplete');
  assert.equal(summarizeCoverage([]).status, 'untracked');
});

test('accepts evaluation metrics only for matching verified product training runs', () => {
  const testDates = [
    '2026-03-05',
    '2026-03-06',
    '2026-03-07',
    '2026-03-08',
    '2026-03-09',
    '2026-03-10',
    '2026-03-11',
  ];
  const metrics = {
    mae: 1,
    rmse: 1.5,
    mape: 12.5,
    mape_observations: 6,
    smape: 15,
    r2: 0.75,
    observations: 7,
  };
  const metadata = {
    model_version: 'daily-demand-v3-chronological-evaluation',
    coverage_status: 'verified',
    coverage_source: 'synthetic_demo',
    business_id: '10',
    product_id: '1',
    training_run_id: 'run-1',
    evaluation_method: 'chronological_rolling_one_day_ahead',
    model_selection_metric: 'validation_mae',
    training_data_from: '2026-01-01',
    training_data_through: '2026-02-25',
    training_observations: 42,
    validation_data_from: '2026-02-26',
    validation_data_through: '2026-03-04',
    validation_observations: 7,
    model_fit_data_through: '2026-03-04',
    model_fit_observations: 49,
    evaluation_test_from: testDates[0],
    evaluation_test_through: testDates[testDates.length - 1],
    evaluation_horizon_days: 7,
    test_observations: 7,
    latest_verified_coverage_date: '2026-03-11',
    selected_test_metrics: metrics,
    model_comparison: [
      {
        algorithm: 'moving_average_7_day',
        selected: false,
        metrics,
      },
      {
        algorithm: 'linear_regression',
        selected: true,
        metrics,
      },
    ],
    selected_test_predictions: testDates.map((date, index) => ({
      date,
      actual_demand: index,
      predicted_demand: index + 0.5,
    })),
    algorithm: 'linear_regression',
  };

  assert.equal(isValidatedModelMetadata(metadata, '10', '1'), true);
  assert.equal(isValidatedModelMetadata(metadata, '11', '1'), false);
  assert.equal(isValidatedModelMetadata(metadata, '10', '2'), false);
  assert.equal(isValidatedModelMetadata({
    ...metadata,
    model_fit_data_through: '2026-03-05',
  }, '10', '1'), false);
  assert.equal(isValidatedModelMetadata({
    ...metadata,
    selected_test_predictions: metadata.selected_test_predictions.slice(1),
  }, '10', '1'), false);
  assert.equal(isValidatedModelMetadata({
    ...metadata,
    selected_test_predictions: metadata.selected_test_predictions.map(
      (point, index) => index === 2 ? { ...point, date: '2026-03-09' } : point,
    ),
  }, '10', '1'), false);

  const legacyMetadata = {
    ...metadata,
    model_version: 'daily-demand-v2-verified-coverage',
    selected_test_metrics: {
      mae: 1,
      rmse: 1.5,
      mape: 12.5,
      mape_observations: 6,
    },
  };
  delete legacyMetadata.model_selection_metric;
  delete legacyMetadata.validation_data_from;
  delete legacyMetadata.validation_data_through;
  delete legacyMetadata.training_observations;
  delete legacyMetadata.validation_observations;
  delete legacyMetadata.model_fit_data_through;
  delete legacyMetadata.model_fit_observations;
  delete legacyMetadata.test_observations;
  delete legacyMetadata.evaluation_horizon_days;
  delete legacyMetadata.model_comparison;
  delete legacyMetadata.selected_test_predictions;
  assert.equal(isValidatedModelMetadata(legacyMetadata, '10', '1'), false);
  assert.equal(isForecastableModelMetadata(legacyMetadata, '10', '1'), true);
});

test('rejects invalid stock values without returning a negative quantity', () => {
  const result = classifyInventoryRecommendation(
    product({ current_stock: -1 }),
    readyForecast(100),
  );

  assert.equal(result.recommendation_category, 'Insufficient Historical Data');
  assert.equal(result.projected_stock_after_horizon, null);
  assert.equal(result.recommended_quantity, null);
});

test('registers the authenticated recommendation route', () => {
  const route = forecastRouter.stack.find(
    (layer) => layer.route?.path === '/recommendations',
  );

  assert.ok(route);
});
