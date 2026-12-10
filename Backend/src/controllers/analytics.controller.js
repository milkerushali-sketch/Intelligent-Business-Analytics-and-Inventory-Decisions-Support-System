import {
  getCategoryPerformance,
  getAnalyticsOverview,
  getInventoryAnalytics,
  getSalesTrends,
  getStockMovementAnalytics,
  getTopProducts,
} from '../services/analytics.service.js';

export async function getCategoryPerformanceForBusiness(req, res, next) {
  try {
    const data = await getCategoryPerformance(
      req.businessId,
      req.analyticsFilters,
      req.pagination,
    );
    return res.status(200).json(data);
  } catch (error) {
    return next(error);
  }
}

export async function getOverview(req, res, next) {
  try {
    const data = await getAnalyticsOverview(req.businessId, req.analyticsFilters);
    if (!data) return res.status(404).json({ message: 'Business not found.' });
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}

export async function getSalesTrendsForBusiness(req, res, next) {
  try {
    const data = await getSalesTrends(req.businessId, req.analyticsFilters);
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}

export async function getTopProductsForBusiness(req, res, next) {
  try {
    const data = await getTopProducts(
      req.businessId,
      req.analyticsFilters,
      req.pagination,
    );
    return res.status(200).json(data);
  } catch (error) {
    return next(error);
  }
}

export async function getInventoryForBusiness(req, res, next) {
  try {
    const data = await getInventoryAnalytics(
      req.businessId,
      req.analyticsFilters,
      req.pagination,
    );
    return res.status(200).json(data);
  } catch (error) {
    return next(error);
  }
}

export async function getStockMovementsForBusiness(req, res, next) {
  try {
    const data = await getStockMovementAnalytics(
      req.businessId,
      req.analyticsFilters,
      req.pagination,
    );
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}
