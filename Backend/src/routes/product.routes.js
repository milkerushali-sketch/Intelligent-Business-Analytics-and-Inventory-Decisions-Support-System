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

const productRouter = Router();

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
