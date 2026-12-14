import {
  getInventoryAnalytics,
  getSalesTrends,
  getStockMovementAnalytics,
  getTopProducts,
} from './analytics.service.js';
import {
  getAlertSummary,
  listLowStockProducts,
  listOutOfStockProducts,
} from './alert.service.js';
import {
  getForecastModelPerformance,
  getForecastOverview,
  getForecastRecommendations,
} from './forecast.service.js';
import { getSalesSummary } from './sales.service.js';
import { getWatsonxStatus } from './watsonx.service.js';
import {
  answerWithAssistantProvider,
  getGeminiStatus,
} from './ai-provider.service.js';

const PRODUCT_PAGE = { page: 1, limit: 20 };
const ALERT_PAGE = { page: 1, limit: 10 };
const RANKING_PAGE = { page: 1, limit: 5 };
const MOVEMENT_PAGE = { page: 1, limit: 10 };
const MAX_CONTEXT_HISTORY = 3;
const MAX_FORECAST_PRODUCTS = 20;
const MAX_RECOMMENDATION_PRODUCTS = 10;
const MAX_PERFORMANCE_MODELS = 10;

function daysBefore(date, days) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
}

function declineComparison(current, previous) {
  const previousByProduct = new Map(
    previous.data.map((product) => [
      String(product.product_id),
      Number(product.quantity_sold),
    ]),
  );
  return current.data.flatMap((product) => {
    const previousQuantity = previousByProduct.get(String(product.product_id));
    const currentQuantity = Number(product.quantity_sold);
    if (
      previousQuantity === undefined
      || previousQuantity <= 0
      || currentQuantity >= previousQuantity
    ) {
      return [];
    }
    return [{
      product_id: String(product.product_id),
      product_name: product.product_name,
      current_period_units: currentQuantity,
      previous_period_units: previousQuantity,
      change_percent: Number((
        ((currentQuantity - previousQuantity) / previousQuantity) * 100
      ).toFixed(1)),
    }];
  });
}

export function createBusinessContextLoader({
  getInventory = getInventoryAnalytics,
  getTrends = getSalesTrends,
  getMovements = getStockMovementAnalytics,
  getProductRanking = getTopProducts,
  getAlerts = getAlertSummary,
  getLowStock = listLowStockProducts,
  getOutOfStock = listOutOfStockProducts,
  getSalesTotals = getSalesSummary,
  getReadiness = getForecastOverview,
  getPerformance = getForecastModelPerformance,
  getRecommendations = getForecastRecommendations,
} = {}) {
  return async function loadBusinessContext(businessId) {
    const today = new Date().toISOString().slice(0, 10);
    const recentStart = daysBefore(today, 29);
    const previousStart = daysBefore(today, 59);
    const previousEnd = daysBefore(today, 30);
    const recentPeriod = { startDate: recentStart, endDate: today };
    const previousPeriod = { startDate: previousStart, endDate: previousEnd };

    const inventory = await getInventory(
      businessId,
      { status: 'ALL' },
      PRODUCT_PAGE,
    );
    if (!inventory) return null;

    const [
      salesTotals,
      recentTrends,
      recentTopProducts,
      previousTopProducts,
      movementData,
      alertSummary,
      lowStock,
      outOfStock,
      forecastReadiness,
      modelPerformance,
    ] = await Promise.all([
      getSalesTotals(businessId),
      getTrends(businessId, { ...recentPeriod, granularity: 'day' }),
      getProductRanking(
        businessId,
        { ...recentPeriod, sortBy: 'quantity' },
        RANKING_PAGE,
      ),
      getProductRanking(
        businessId,
        { ...previousPeriod, sortBy: 'quantity' },
        RANKING_PAGE,
      ),
      getMovements(
        businessId,
        { ...recentPeriod, granularity: 'day' },
        MOVEMENT_PAGE,
      ),
      getAlerts(businessId),
      getLowStock(businessId, ALERT_PAGE),
      getOutOfStock(businessId, ALERT_PAGE),
      getReadiness(businessId),
      getPerformance(businessId),
    ]);

    const trainedModels = forecastReadiness?.summary
      ?.products_with_trained_models ?? 0;
    const recommendationData = trainedModels > 0
      ? await getRecommendations(businessId, {
        horizonDays: 7,
        includeExplanation: false,
      })
      : null;

    return {
      as_of_date: today,
      inventory: {
        summary: inventory.summary,
        products: inventory.data.map((product) => ({
          product_id: String(product.product_id),
          name: product.product_name,
          sku: product.sku,
          category: product.category_name,
          stock_quantity: product.stock_quantity,
          reorder_level: product.reorder_level,
          status: product.status,
        })),
        products_returned: inventory.data.length,
        products_truncated: inventory.pagination.total > inventory.data.length,
      },
      completed_sales: {
        lifetime_summary: salesTotals,
        recent_period: recentPeriod,
        daily_trends: recentTrends.data,
        best_sellers_last_30_days: recentTopProducts.data,
        declining_products_last_30_days: declineComparison(
          recentTopProducts,
          previousTopProducts,
        ),
        rank_comparison_scope: {
          ranked_products_per_period: RANKING_PAGE.limit,
          exhaustive: recentTopProducts.pagination.total <= RANKING_PAGE.limit
            && previousTopProducts.pagination.total <= RANKING_PAGE.limit,
        },
        previous_comparison_period: previousPeriod,
      },
      stock_movements: {
        period: recentPeriod,
        summary: movementData.summary,
        products: movementData.products,
      },
      inventory_alerts: {
        summary: alertSummary,
        low_stock: {
          products: lowStock.data,
          total_products: lowStock.pagination.total,
          products_truncated: lowStock.pagination.total > lowStock.data.length,
        },
        out_of_stock: {
          products: outOfStock.data,
          total_products: outOfStock.pagination.total,
          products_truncated: outOfStock.pagination.total > outOfStock.data.length,
        },
      },
      forecasting: {
        readiness: forecastReadiness
          ? {
            status: forecastReadiness.status,
            summary: forecastReadiness.summary,
            minimum_history: forecastReadiness.minimum_history,
            products: forecastReadiness.products.slice(0, MAX_FORECAST_PRODUCTS).map((product) => ({
              product_id: product.product_id,
              product_name: product.product_name,
              readiness: product.readiness,
              history: product.history,
              model_status: product.model_status,
            })),
            products_omitted: Math.max(
              0,
              forecastReadiness.products.length - MAX_FORECAST_PRODUCTS,
            ),
          }
          : null,
        model_performance: modelPerformance
          ? {
            status: modelPerformance.status,
            trained_models: modelPerformance.trained_models,
            models: modelPerformance.models.slice(0, MAX_PERFORMANCE_MODELS),
            models_omitted: Math.max(
              0,
              modelPerformance.models.length - MAX_PERFORMANCE_MODELS,
            ),
          }
          : null,
        seven_day_recommendations: recommendationData
          ? {
            summary: recommendationData.summary,
            products: recommendationData.products.slice(
              0,
              MAX_RECOMMENDATION_PRODUCTS,
            ),
            products_omitted: Math.max(
              0,
              recommendationData.products.length - MAX_RECOMMENDATION_PRODUCTS,
            ),
          }
          : null,
        recommendations_status: trainedModels > 0
          ? 'available'
          : 'no_trained_models',
      },
      data_notes: [
        'Completed sales are the only sales included in product rankings and demand summaries.',
        'A missing daily sales record is not proof of zero demand.',
        'Inventory values are current snapshots, not historical stock values.',
        'The declining-products comparison only checks products returned in the top-five rankings for both periods; it may not cover every product.',
        'Inventory, alert, forecast-readiness, model, and recommendation product lists may be limited to their returned counts.',
      ],
    };
  };
}

export const loadBusinessContext = createBusinessContextLoader();

export function getAssistantStatus() {
  const status = getGeminiStatus();
  const fallbackStatus = getWatsonxStatus();
  return {
    status,
    available: status === 'available' || fallbackStatus === 'available',
    primaryAvailable: status === 'available',
    fallbackConfigured: fallbackStatus === 'available',
    fallbackStatus,
  };
}

export async function answerAssistantQuestion({
  businessId,
  question,
  history = [],
  requestId,
  signal,
}) {
  const integration = getAssistantStatus();
  if (!integration.available) return { status: integration.status };

  const context = await loadBusinessContext(businessId);
  if (!context) return null;
  const result = await answerWithAssistantProvider({
    question,
    history: history.slice(-MAX_CONTEXT_HISTORY),
    context,
  }, { requestId, signal });
  return {
    status: 'answered',
    answer: result.answer,
    provider: result.provider,
    fallbackUsed: result.fallbackUsed,
    context_as_of: context.as_of_date,
  };
}
