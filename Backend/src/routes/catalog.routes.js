import { Router } from 'express';
import {
  getCategories,
  getSuppliers,
} from '../controllers/catalog.controller.js';
import { validateBusinessScope } from '../middleware/product-validation.js';

const catalogRouter = Router();

catalogRouter.get('/categories', validateBusinessScope, getCategories);
catalogRouter.get('/suppliers', validateBusinessScope, getSuppliers);

export default catalogRouter;
