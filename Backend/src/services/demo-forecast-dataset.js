const DAY_MS = 24 * 60 * 60 * 1000;
const ANCHOR = Date.UTC(2025, 0, 1);
const TREND_ANCHOR = Date.UTC(2026, 0, 1);
const WEEKDAY_FACTORS = [0.78, 1.04, 0.94, 1.14, 0.88, 1.32, 0.72];

function parseIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError('endDate must be a valid YYYY-MM-DD date.');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new TypeError('endDate must be a valid YYYY-MM-DD date.');
  }
  return parsed;
}

function demandForProduct(productIndex, day) {
  const dayIndex = Math.floor((day.getTime() - ANCHOR) / DAY_MS);
  const daysSinceTrendAnchor = Math.max(
    0,
    Math.floor((day.getTime() - TREND_ANCHOR) / DAY_MS),
  );
  if ((dayIndex + productIndex * 3) % 13 === 0) return 0;

  const trendType = productIndex % 4;
  const trend = trendType === 0
    ? 1 + 0.12 * Math.sin((2 * Math.PI * dayIndex) / 45)
    : trendType === 1
      ? 0.85 + 0.001 * daysSinceTrendAnchor
      : trendType === 2
        ? Math.max(0.55, 1.35 - 0.0015 * daysSinceTrendAnchor)
        : 0.95 + 0.2 * Math.sin((2 * Math.PI * dayIndex) / 30);
  const base = 1 + (productIndex % 4);
  const demand = Math.round(base * trend * WEEKDAY_FACTORS[day.getUTCDay()]);
  return Math.max(1, demand);
}

export function buildDemoForecastDataset(products, endDate, dayCount = 120) {
  if (!Array.isArray(products) || products.length === 0) {
    throw new TypeError('At least one existing product is required.');
  }
  if (!Number.isInteger(dayCount) || dayCount < 1) {
    throw new TypeError('dayCount must be a positive integer.');
  }
  const finalDay = parseIsoDate(endDate);
  const firstDay = new Date(finalDay.getTime() - (dayCount - 1) * DAY_MS);
  const coverageDays = [];
  const sales = [];
  const positiveDaysByProduct = new Map(
    products.map((product) => [String(product.product_id), 0]),
  );

  for (let offset = 0; offset < dayCount; offset += 1) {
    const day = new Date(firstDay.getTime() + offset * DAY_MS);
    const date = day.toISOString().slice(0, 10);
    const items = products.flatMap((product, productIndex) => {
      const quantity = demandForProduct(productIndex, day);
      if (quantity === 0) return [];
      const productId = String(product.product_id);
      positiveDaysByProduct.set(
        productId,
        positiveDaysByProduct.get(productId) + 1,
      );
      return [{ productId, quantity }];
    });

    coverageDays.push(date);
    if (items.length > 0) {
      sales.push({
        date,
        saleReference: `DEMO-FORECAST-V1-${date.replaceAll('-', '')}`,
        items,
      });
    }
  }

  return {
    firstDate: coverageDays[0],
    lastDate: coverageDays[coverageDays.length - 1],
    coverageDays,
    sales,
    positiveDaysByProduct: Object.fromEntries(positiveDaysByProduct),
  };
}
