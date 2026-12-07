import assert from 'node:assert/strict';
import test from 'node:test';
import forecastRouter from '../src/routes/forecast.routes.js';
import {
  classifyInventoryRecommendation,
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

test('rejects invalid stock values without returning a negative quantity', () => {
  const result = classifyInventoryRecommendation(
    product({ current_stock: -1 }),
    readyForecast(100),
  );

  assert.equal(result.recommendation_category, 'Insufficient Historical Data');
  assert.equal(result.projected_stock_after_horizon, null);
  assert.equal(result.recommended_quantity, null);
});

test('does not register the unauthenticated recommendation route', () => {
  const route = forecastRouter.stack.find(
    (layer) => layer.route?.path === '/recommendations',
  );

  assert.equal(route, undefined);
});
