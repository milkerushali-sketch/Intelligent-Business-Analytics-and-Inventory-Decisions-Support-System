import { Router } from 'express';
import {
  getProductStockMovements,
  getStockMovement,
  getStockMovements,
  postStockMovement,
} from '../controllers/stock-movement.controller.js';
import {
  validateCreateMovement,
  validateMovementId,
  validateMovementProductId,
  validateMovementScope,
} from '../middleware/stock-movement-validation.js';

const stockMovementRouter = Router();

stockMovementRouter.post('/', validateCreateMovement, postStockMovement);
stockMovementRouter.get('/', validateMovementScope, getStockMovements);
stockMovementRouter.get('/:id', validateMovementScope, validateMovementId, getStockMovement);

export const productStockMovementRouter = Router({ mergeParams: true });
productStockMovementRouter.get(
  '/',
  validateMovementScope,
  validateMovementProductId,
  getProductStockMovements,
);

export default stockMovementRouter;
