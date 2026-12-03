const BIGINT_MAX = 9223372036854775807n;
const MAX_QUANTITY_MILLI_UNITS = 99999999999999n;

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
  if (BigInt(value) > BIGINT_MAX) {
    errors[field] = 'ID exceeds the supported range.';
    return undefined;
  }
  return value;
}

function parsePaginationValue(value, field, defaultValue, errors) {
  if (value === undefined) return defaultValue;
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

function parseDate(value, field, errors, endOfDate = false) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    errors[field] = 'Must be an ISO 8601 date or timestamp.';
    return undefined;
  }

  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const timestamp =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  if (!dateOnly && !timestamp) {
    errors[field] = 'Must be an ISO 8601 date or timestamp.';
    return undefined;
  }

  const calendarDate = value.slice(0, 10);
  if (
    new Date(`${calendarDate}T00:00:00.000Z`).toISOString().slice(0, 10)
    !== calendarDate
  ) {
    errors[field] = 'Must be a valid calendar date.';
    return undefined;
  }

  const date = new Date(
    dateOnly && endOfDate ? `${value}T23:59:59.999Z` : value,
  );
  if (Number.isNaN(date.getTime())) {
    errors[field] = 'Must be a valid date.';
    return undefined;
  }
  return date.toISOString();
}

function parseQuantity(value, field, errors) {
  const quantity =
    typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : '';
  if (!/^(?:0|[1-9]\d{0,10})(?:\.\d{1,3})?$/.test(quantity)) {
    errors[field] = 'Must be positive with at most 3 decimal places.';
    return undefined;
  }

  const [whole, fraction = ''] = quantity.split('.');
  const milliUnits = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
  if (milliUnits === 0n) {
    errors[field] = 'Must be greater than zero.';
    return undefined;
  }
  return milliUnits;
}

function formatQuantity(milliUnits) {
  const whole = milliUnits / 1000n;
  const fraction = String(milliUnits % 1000n).padStart(3, '0');
  return `${whole}.${fraction}`;
}

function readBusinessId(req, errors) {
  return parseId(req.query.business_id, 'business_id', errors);
}

export function validateSalesSummaryScope(req, res, next) {
  const errors = {};
  const businessId = readBusinessId(req, errors);
  if (Object.keys(errors).length > 0) return sendValidationError(res, errors);
  req.businessId = businessId;
  return next();
}

export function validateSalesListScope(req, res, next) {
  const errors = {};
  const businessId = readBusinessId(req, errors);
  const page = parsePaginationValue(req.query.page, 'page', 1, errors);
  const limit = parsePaginationValue(req.query.limit, 'limit', 20, errors);
  const saleId = req.query.sale_id === undefined
    ? undefined
    : parseId(req.query.sale_id, 'sale_id', errors);
  const startDate = parseDate(req.query.start_date, 'start_date', errors);
  const endDate = parseDate(req.query.end_date, 'end_date', errors, true);

  if (startDate && endDate && startDate > endDate) {
    errors.date_range = 'start_date must be earlier than or equal to end_date.';
  }
  if (
    page > 0
    && limit > 0
    && (page - 1) * limit > Number.MAX_SAFE_INTEGER
  ) {
    errors.page = 'Page is too large.';
  }
  if (Object.keys(errors).length > 0) return sendValidationError(res, errors);

  req.businessId = businessId;
  req.pagination = { page, limit };
  req.saleFilters = { saleId, startDate, endDate };
  return next();
}

export function validateSaleDetailScope(req, res, next) {
  const errors = {};
  const businessId = readBusinessId(req, errors);
  const saleId = parseId(req.params.id, 'id', errors);
  if (Object.keys(errors).length > 0) return sendValidationError(res, errors);
  req.businessId = businessId;
  req.saleId = saleId;
  return next();
}

export function validateCreateSale(req, res, next) {
  if (
    req.body === null
    || typeof req.body !== 'object'
    || Array.isArray(req.body)
  ) {
    return sendValidationError(res, { body: 'Must be a JSON object.' });
  }

  const errors = {};
  const allowedFields = new Set(['business_id', 'items', 'notes']);
  for (const field of Object.keys(req.body)) {
    if (!allowedFields.has(field)) {
      errors[field] = 'Field is not supported. Sale prices and totals are calculated by the server.';
    }
  }

  const businessId = parseId(req.body.business_id, 'business_id', errors);
  const items = req.body.items;
  const combinedItems = new Map();
  if (!Array.isArray(items) || items.length === 0) {
    errors.items = 'At least one sale item is required.';
  } else if (items.length > 100) {
    errors.items = 'A sale may contain at most 100 item entries.';
  } else {
    items.forEach((item, index) => {
      const field = `items[${index}]`;
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        errors[field] = 'Must be an object with product_id and quantity.';
        return;
      }

      for (const key of Object.keys(item)) {
        if (!['product_id', 'quantity'].includes(key)) {
          errors[`${field}.${key}`] = 'Field is not supported.';
        }
      }

      const productId = parseId(item.product_id, `${field}.product_id`, errors);
      const quantity = parseQuantity(item.quantity, `${field}.quantity`, errors);
      if (productId === undefined || quantity === undefined) return;

      const total = (combinedItems.get(productId) ?? 0n) + quantity;
      if (total > MAX_QUANTITY_MILLI_UNITS) {
        errors[`${field}.quantity`] = 'Combined quantity exceeds the supported range.';
        return;
      }
      combinedItems.set(productId, total);
    });
  }

  let notes = null;
  if (Object.hasOwn(req.body, 'notes')) {
    if (
      req.body.notes !== null
      && (typeof req.body.notes !== 'string' || req.body.notes.length > 2000)
    ) {
      errors.notes = 'Must be a string of 2000 characters or fewer.';
    } else if (typeof req.body.notes === 'string') {
      notes = req.body.notes.trim() || null;
    }
  }

  if (Object.keys(errors).length > 0) return sendValidationError(res, errors);

  req.saleInput = {
    businessId,
    notes,
    items: [...combinedItems.entries()].map(([productId, milliUnits]) => ({
      product_id: productId,
      quantity: formatQuantity(milliUnits),
    })),
  };
  return next();
}
