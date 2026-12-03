import {
  createStockMovement,
  getStockMovement as findStockMovement,
  InsufficientStockError,
  listProductStockMovements,
  listStockMovements,
} from '../services/stock-movement.service.js';

function handleKnownMovementError(res, error) {
  if (error instanceof InsufficientStockError) {
    return res.status(409).json({ message: 'Insufficient stock for this movement.' });
  }
  if (error.code === '23503') {
    return res.status(404).json({ message: 'Product not found.' });
  }
  if (error.code === '23514') {
    return res.status(409).json({ message: 'Stock movement conflicts with an inventory rule.' });
  }
  if (['22P02', '22003'].includes(error.code)) {
    return res.status(400).json({ message: 'Stock movement data is invalid.' });
  }
  return null;
}

export async function postStockMovement(req, res, next) {
  try {
    const result = await createStockMovement(
      req.movementInput.business_id,
      req.movementInput,
    );
    if (!result) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    return res.status(201).json(result);
  } catch (error) {
    return handleKnownMovementError(res, error) ?? next(error);
  }
}

export async function getStockMovements(req, res, next) {
  try {
    const result = await listStockMovements(
      req.businessId,
      req.pagination,
      req.movementFilters,
    );
    return res.status(200).json(result);
  } catch (error) {
    return handleKnownMovementError(res, error) ?? next(error);
  }
}

export async function getStockMovement(req, res, next) {
  try {
    const movement = await findStockMovement(req.businessId, req.movementId);
    if (!movement) {
      return res.status(404).json({ message: 'Stock movement not found.' });
    }
    return res.status(200).json({ data: movement });
  } catch (error) {
    return handleKnownMovementError(res, error) ?? next(error);
  }
}

export async function getProductStockMovements(req, res, next) {
  try {
    const result = await listProductStockMovements(
      req.businessId,
      req.productId,
      req.pagination,
    );
    if (!result) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    return res.status(200).json(result);
  } catch (error) {
    return handleKnownMovementError(res, error) ?? next(error);
  }
}
