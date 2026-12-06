import {
  listBusinessCategories,
  listBusinessSuppliers,
} from '../services/catalog.service.js';

export async function getCategories(req, res, next) {
  try {
    const categories = await listBusinessCategories(req.businessId);
    return res.status(200).json({ data: categories });
  } catch (error) {
    return next(error);
  }
}

export async function getSuppliers(req, res, next) {
  try {
    const suppliers = await listBusinessSuppliers(req.businessId);
    return res.status(200).json({ data: suppliers });
  } catch (error) {
    return next(error);
  }
}
