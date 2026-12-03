import { Router } from 'express';
import {
  getAlertSummaryForBusiness,
  getLowStockAlerts,
  getOutOfStockAlerts,
  getProductAlertDetails,
} from '../controllers/alert.controller.js';
import {
  validateBusinessScope,
  validateProductId,
} from '../middleware/product-validation.js';

const alertRouter = Router();

alertRouter.get('/low-stock', validateBusinessScope, getLowStockAlerts);
alertRouter.get('/out-of-stock', validateBusinessScope, getOutOfStockAlerts);
alertRouter.get('/summary', validateBusinessScope, getAlertSummaryForBusiness);
alertRouter.get(
  '/:id',
  validateBusinessScope,
  validateProductId,
  getProductAlertDetails,
);

export default alertRouter;
