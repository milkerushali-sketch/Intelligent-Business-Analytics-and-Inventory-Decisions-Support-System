import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDemoForecastDataset } from '../src/services/demo-forecast-dataset.js';

const products = Array.from({ length: 12 }, (_, index) => ({
  product_id: String(80 + index),
}));

test('creates a deterministic, complete synthetic coverage period with daily variation', () => {
  const first = buildDemoForecastDataset(products, '2026-12-12', 120);
  const second = buildDemoForecastDataset(products, '2026-12-12', 120);

  assert.equal(first.firstDate, '2026-08-15');
  assert.equal(first.lastDate, '2026-12-12');
  assert.equal(first.coverageDays.length, 120);
  assert.deepEqual(first, second);
  assert.ok(first.sales.length > 0 && first.sales.length <= first.coverageDays.length);
  assert.ok(Object.values(first.positiveDaysByProduct).every(
    (count) => count >= 8 && count < first.coverageDays.length,
  ));
  assert.ok(
    new Set(first.sales.flatMap((sale) => sale.items.map((item) => item.quantity))).size > 1,
  );
});

test('rejects invalid date ranges and empty product lists', () => {
  assert.throws(
    () => buildDemoForecastDataset(products, '2026-02-30', 56),
    /valid YYYY-MM-DD/,
  );
  assert.throws(
    () => buildDemoForecastDataset([], '2026-12-12', 56),
    /existing product/,
  );
});
