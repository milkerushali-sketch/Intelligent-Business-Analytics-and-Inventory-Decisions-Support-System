import {
  createSale,
  getSale as findSale,
  getSalesSummary,
  InsufficientSaleStockError,
  listSales,
  SaleProductsNotFoundError,
} from '../services/sales.service.js';

function handleSaleError(res, error) {
  if (error instanceof SaleProductsNotFoundError) {
    return res.status(404).json({
      message: error.message,
      product_ids: error.productIds,
    });
  }
  if (error instanceof InsufficientSaleStockError) {
    return res.status(409).json({
      message: error.message,
      product_id: error.productId,
      available_quantity: error.available,
      requested_quantity: error.requested,
    });
  }
  if (error.code === '23505') {
    return res.status(409).json({ message: 'A sale with this reference already exists.' });
  }
  if (error.code === '23503') {
    return res.status(404).json({ message: 'Business or product not found.' });
  }
  if (error.code === '23514') {
    return res.status(409).json({ message: 'Sale conflicts with an inventory constraint.' });
  }
  if (['22P02', '22003'].includes(error.code)) {
    return res.status(400).json({ message: 'Sale data is outside the supported range.' });
  }
  return null;
}

export async function postSale(req, res, next) {
  try {
    const sale = await createSale(req.saleInput);
    return res.status(201).json({ data: sale });
  } catch (error) {
    return handleSaleError(res, error) ?? next(error);
  }
}

export async function getSales(req, res, next) {
  try {
    const result = await listSales(
      req.businessId,
      req.pagination,
      req.saleFilters,
    );
    return res.status(200).json(result);
  } catch (error) {
    return handleSaleError(res, error) ?? next(error);
  }
}

export async function getSaleDetails(req, res, next) {
  try {
    const sale = await findSale(req.businessId, req.saleId);
    if (!sale) {
      return res.status(404).json({ message: 'Sale not found.' });
    }
    return res.status(200).json({ data: sale });
  } catch (error) {
    return handleSaleError(res, error) ?? next(error);
  }
}

export async function getSalesSummaryForBusiness(req, res, next) {
  try {
    const summary = await getSalesSummary(req.businessId);
    return res.status(200).json({ data: summary });
  } catch (error) {
    return handleSaleError(res, error) ?? next(error);
  }
}
