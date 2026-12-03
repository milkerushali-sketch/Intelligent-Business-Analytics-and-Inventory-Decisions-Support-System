import {
  getAlertSummary,
  getProductAlert,
  listLowStockProducts,
  listOutOfStockProducts,
} from '../services/alert.service.js';

export async function getLowStockAlerts(req, res, next) {
  try {
    const result = await listLowStockProducts(req.businessId, req.pagination);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getOutOfStockAlerts(req, res, next) {
  try {
    const result = await listOutOfStockProducts(req.businessId, req.pagination);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getAlertSummaryForBusiness(req, res, next) {
  try {
    const summary = await getAlertSummary(req.businessId);
    return res.status(200).json({ data: summary });
  } catch (error) {
    return next(error);
  }
}

export async function getProductAlertDetails(req, res, next) {
  try {
    const product = await getProductAlert(req.businessId, req.productId);
    if (!product) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    return res.status(200).json({ data: product });
  } catch (error) {
    return next(error);
  }
}
