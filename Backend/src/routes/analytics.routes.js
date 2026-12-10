import { Router } from 'express';
import {
  getCategoryPerformanceForBusiness,
  getInventoryForBusiness,
  getOverview,
  getSalesTrendsForBusiness,
  getStockMovementsForBusiness,
  getTopProductsForBusiness,
} from '../controllers/analytics.controller.js';
import {
  validateCategoryPerformance,
  validateAnalyticsOverview,
  validateInventoryAnalytics,
  validateSalesTrends,
  validateStockMovementAnalytics,
  validateTopProducts,
} from '../middleware/analytics-validation.js';

const analyticsRouter = Router();

analyticsRouter.get('/overview', validateAnalyticsOverview, getOverview);
analyticsRouter.get('/sales-trends', validateSalesTrends, getSalesTrendsForBusiness);
analyticsRouter.get('/top-products', validateTopProducts, getTopProductsForBusiness);
analyticsRouter.get(
  '/category-performance',
  validateCategoryPerformance,
  getCategoryPerformanceForBusiness,
);
analyticsRouter.get('/inventory', validateInventoryAnalytics, getInventoryForBusiness);
analyticsRouter.get('/stock-movements', validateStockMovementAnalytics, getStockMovementsForBusiness);

export default analyticsRouter;
