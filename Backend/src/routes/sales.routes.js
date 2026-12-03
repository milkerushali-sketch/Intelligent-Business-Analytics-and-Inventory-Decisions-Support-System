import { Router } from 'express';
import {
  getSaleDetails,
  getSales,
  getSalesSummaryForBusiness,
  postSale,
} from '../controllers/sales.controller.js';
import {
  validateCreateSale,
  validateSaleDetailScope,
  validateSalesListScope,
  validateSalesSummaryScope,
} from '../middleware/sales-validation.js';

const salesRouter = Router();

salesRouter.post('/', validateCreateSale, postSale);
salesRouter.get('/summary', validateSalesSummaryScope, getSalesSummaryForBusiness);
salesRouter.get('/:id', validateSaleDetailScope, getSaleDetails);
salesRouter.get('/', validateSalesListScope, getSales);

export default salesRouter;
