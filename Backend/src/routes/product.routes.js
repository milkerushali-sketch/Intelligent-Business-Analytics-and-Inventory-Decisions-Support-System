import { Router } from 'express';
import {
  getProduct,
  getProducts,
  postProduct,
  putProduct,
  removeProduct,
} from '../controllers/product.controller.js';
import {
  validateBusinessScope,
  validateProductBody,
  validateProductId,
} from '../middleware/product-validation.js';
import { productStockMovementRouter } from './stock-movement.routes.js';

const productRouter = Router();

productRouter.use('/:id/stock-movements', productStockMovementRouter);
productRouter.get('/', validateBusinessScope, getProducts);
productRouter.get('/:id', validateBusinessScope, validateProductId, getProduct);
productRouter.post('/', validateProductBody({ create: true }), postProduct);
productRouter.put(
  '/:id',
  validateBusinessScope,
  validateProductId,
  validateProductBody(),
  putProduct,
);
productRouter.delete('/:id', validateBusinessScope, validateProductId, removeProduct);

export default productRouter;
