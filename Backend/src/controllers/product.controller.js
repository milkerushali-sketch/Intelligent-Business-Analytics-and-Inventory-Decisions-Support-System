import {
  createProduct,
  deleteProduct,
  findProduct,
  listProducts,
  ProductReferenceError,
  updateProduct,
} from '../services/product.service.js';

function handleProductError(res, error, operation) {
  if (error instanceof ProductReferenceError) {
    return res.status(400).json({
      message: 'Invalid business, category, or supplier reference.',
      field: error.field,
    });
  }

  if (error.code === '23505') {
    return res.status(409).json({
      message: 'A product with this SKU already exists in this business.',
    });
  }

  if (error.code === '23001' && operation === 'delete') {
    return res.status(409).json({
      message: 'Product has related history and cannot be deleted.',
    });
  }

  if (error.code === '23503') {
    if (operation === 'delete') {
      return res.status(409).json({
        message: 'Product has related history and cannot be deleted.',
      });
    }
    return res.status(400).json({
      message: 'Invalid business, category, or supplier reference.',
    });
  }

  if (['22P02', '22003', '23514'].includes(error.code)) {
    return res.status(400).json({ message: 'Product data violates a database constraint.' });
  }

  return null;
}

export async function getProducts(req, res, next) {
  try {
    const result = await listProducts(req.businessId, req.pagination);
    return res.status(200).json(result);
  } catch (error) {
    return handleProductError(res, error, 'list') ?? next(error);
  }
}

export async function getProduct(req, res, next) {
  try {
    const product = await findProduct(req.businessId, req.productId);
    if (!product) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    return res.status(200).json({ data: product });
  } catch (error) {
    return handleProductError(res, error, 'get') ?? next(error);
  }
}

export async function postProduct(req, res, next) {
  try {
    const product = await createProduct(
      req.productInput.business_id,
      req.productInput,
    );
    return res.status(201).json({ data: product });
  } catch (error) {
    return handleProductError(res, error, 'create') ?? next(error);
  }
}

export async function putProduct(req, res, next) {
  try {
    const product = await updateProduct(
      req.businessId,
      req.productId,
      req.productInput,
    );
    if (!product) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    return res.status(200).json({ data: product });
  } catch (error) {
    return handleProductError(res, error, 'update') ?? next(error);
  }
}

export async function removeProduct(req, res, next) {
  try {
    const result = await deleteProduct(req.businessId, req.productId);
    if (!result.found) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    if (!result.deleted) {
      return res.status(409).json({
        message: 'Product has stock remaining and cannot be deleted.',
      });
    }
    return res.status(200).json({ message: 'Product deleted.' });
  } catch (error) {
    return handleProductError(res, error, 'delete') ?? next(error);
  }
}
