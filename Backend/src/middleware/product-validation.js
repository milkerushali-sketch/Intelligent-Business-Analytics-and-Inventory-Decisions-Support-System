const BIGINT_MAX = 9223372036854775807n;
const PRODUCT_FIELDS = new Set([
  'name',
  'sku',
  'category_id',
  'supplier_id',
  'purchase_price',
  'selling_price',
  'stock_quantity',
  'reorder_level',
  'unit_of_measure',
]);

function sendValidationError(res, errors) {
  return res.status(400).json({ message: 'Validation failed.', errors });
}

function parseId(value, field, errors) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    value = String(value);
  }

  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)) {
    errors[field] = 'Must be a positive integer ID.';
    return undefined;
  }

  try {
    if (BigInt(value) > BIGINT_MAX) {
      errors[field] = 'ID exceeds the supported range.';
      return undefined;
    }
  } catch {
    errors[field] = 'Must be a positive integer ID.';
    return undefined;
  }

  return value;
}

function parseText(value, field, maxLength, errors) {
  if (typeof value !== 'string') {
    errors[field] = 'Must be a string.';
    return undefined;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    errors[field] = 'Must not be empty.';
    return undefined;
  }
  if (trimmed.length > maxLength) {
    errors[field] = `Must be ${maxLength} characters or fewer.`;
    return undefined;
  }

  return trimmed;
}

function parseNonNegativeDecimal(value, field, scale, maxWholeDigits, errors) {
  const decimal =
    typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : '';
  const pattern = new RegExp(
    `^(?:0|[1-9]\\d{0,${maxWholeDigits - 1}})(?:\\.\\d{1,${scale}})?$`,
  );

  if (!pattern.test(decimal)) {
    errors[field] = `Must be non-negative with at most ${scale} decimal places.`;
    return undefined;
  }

  return decimal;
}

export function validateBusinessScope(req, res, next) {
  const errors = {};
  const businessId = parseId(req.query.business_id, 'business_id', errors);
  const page = parsePaginationValue(req.query.page, 'page', 1, errors);
  const limit = parsePaginationValue(req.query.limit, 'limit', 20, errors);

  if (limit > 0 && page > 0 && (page - 1) * limit > Number.MAX_SAFE_INTEGER) {
    errors.page = 'Page is too large.';
  }

  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }

  req.businessId = businessId;
  req.pagination = { page, limit };
  return next();
}

function parsePaginationValue(value, field, defaultValue, errors) {
  if (value === undefined) {
    return defaultValue;
  }

  if (
    typeof value !== 'string'
    || !/^[1-9]\d*$/.test(value)
    || !Number.isSafeInteger(Number(value))
  ) {
    errors[field] = 'Must be a positive integer.';
    return 0;
  }

  const parsedValue = Number(value);
  if (field === 'limit' && parsedValue > 100) {
    errors[field] = 'Must be 100 or fewer.';
    return 0;
  }

  return parsedValue;
}

export function validateProductId(req, res, next) {
  const errors = {};
  const productId = parseId(req.params.id, 'id', errors);

  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }

  req.productId = productId;
  return next();
}

export function validateProductBody({ create = false } = {}) {
  return (req, res, next) => {
    if (
      req.body === null
      || typeof req.body !== 'object'
      || Array.isArray(req.body)
    ) {
      return sendValidationError(res, { body: 'Must be a JSON object.' });
    }

    const errors = {};
    const input = {};
    const allowedFields = create
      ? new Set([...PRODUCT_FIELDS, 'business_id'])
      : new Set([...PRODUCT_FIELDS].filter((field) => field !== 'stock_quantity'));

    for (const field of Object.keys(req.body)) {
      if (!allowedFields.has(field)) {
        errors[field] =
          !create && field === 'stock_quantity'
            ? 'Stock quantity cannot be changed through product details.'
            : 'Field is not supported.';
      }
    }

    if (create) {
      input.business_id = parseId(req.body.business_id, 'business_id', errors);
    }

    const requiredFields = create
      ? ['name', 'sku', 'category_id', 'purchase_price', 'selling_price']
      : [];
    for (const field of requiredFields) {
      if (!Object.hasOwn(req.body, field)) {
        errors[field] = 'Field is required.';
      }
    }

    if (!create && Object.keys(req.body).length === 0) {
      errors.body = 'Provide at least one product field to update.';
    }

    if (Object.hasOwn(req.body, 'name')) {
      input.name = parseText(req.body.name, 'name', 200, errors);
    }
    if (Object.hasOwn(req.body, 'sku')) {
      input.sku = parseText(req.body.sku, 'sku', 100, errors);
    }
    if (Object.hasOwn(req.body, 'category_id')) {
      input.category_id = parseId(req.body.category_id, 'category_id', errors);
    } else if (create) {
      errors.category_id = 'Field is required.';
    }
    if (Object.hasOwn(req.body, 'supplier_id')) {
      input.supplier_id =
        req.body.supplier_id === null
          ? null
          : parseId(req.body.supplier_id, 'supplier_id', errors);
    } else if (create) {
      input.supplier_id = null;
    }
    if (Object.hasOwn(req.body, 'purchase_price')) {
      input.purchase_price = parseNonNegativeDecimal(
        req.body.purchase_price,
        'purchase_price',
        2,
        12,
        errors,
      );
    }
    if (Object.hasOwn(req.body, 'selling_price')) {
      input.selling_price = parseNonNegativeDecimal(
        req.body.selling_price,
        'selling_price',
        2,
        12,
        errors,
      );
    }
    if (Object.hasOwn(req.body, 'stock_quantity')) {
      input.stock_quantity = parseNonNegativeDecimal(
        req.body.stock_quantity,
        'stock_quantity',
        3,
        11,
        errors,
      );
    } else if (create) {
      input.stock_quantity = '0';
    }
    if (Object.hasOwn(req.body, 'reorder_level')) {
      input.reorder_level = parseNonNegativeDecimal(
        req.body.reorder_level,
        'reorder_level',
        3,
        11,
        errors,
      );
    } else if (create) {
      input.reorder_level = '0';
    }
    if (Object.hasOwn(req.body, 'unit_of_measure')) {
      input.unit_of_measure = parseText(
        req.body.unit_of_measure,
        'unit_of_measure',
        32,
        errors,
      );
    } else if (create) {
      input.unit_of_measure = 'each';
    }

    if (Object.keys(errors).length > 0) {
      return sendValidationError(res, errors);
    }

    req.productInput = input;
    return next();
  };
}
