const BIGINT_MAX = 9223372036854775807n;
const MOVEMENT_TYPES = new Map([
  ['IN', 'IN'],
  ['OUT', 'OUT'],
  ['STOCK_IN', 'IN'],
  ['STOCK_OUT', 'OUT'],
]);

function sendValidationError(res, errors) {
  return res.status(400).json({ message: 'Validation failed.', errors });
}

function parseId(value, field, errors) {
  if (
    typeof value !== 'string'
    || !/^[1-9]\d{0,18}$/.test(value)
    || BigInt(value) > BIGINT_MAX
  ) {
    errors[field] = 'Must be a positive integer ID.';
    return undefined;
  }
  return value;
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

function parseDate(value, field, errors, endOfDate = false) {
  if (value === undefined) {
    return undefined;
  }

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

export function validateMovementScope(req, res, next) {
  const errors = {};
  const businessId = parseId(req.query.business_id, 'business_id', errors);
  const page = parsePaginationValue(req.query.page, 'page', 1, errors);
  const limit = parsePaginationValue(req.query.limit, 'limit', 20, errors);
  const productId = req.query.product_id === undefined
    ? undefined
    : parseId(req.query.product_id, 'product_id', errors);
  let movementType;

  if (req.query.movement_type !== undefined) {
    if (
      typeof req.query.movement_type !== 'string'
      || !MOVEMENT_TYPES.has(req.query.movement_type.toUpperCase())
    ) {
      errors.movement_type = 'Must be IN, OUT, STOCK_IN, or STOCK_OUT.';
    } else {
      movementType = MOVEMENT_TYPES.get(req.query.movement_type.toUpperCase());
    }
  }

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

  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }

  req.businessId = businessId;
  req.pagination = { page, limit };
  req.movementFilters = {
    productId,
    movementType,
    startDate,
    endDate,
  };
  return next();
}

export function validateMovementId(req, res, next) {
  const errors = {};
  const movementId = parseId(req.params.id, 'id', errors);
  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }
  req.movementId = movementId;
  return next();
}

export function validateMovementProductId(req, res, next) {
  const errors = {};
  const productId = parseId(req.params.id, 'id', errors);
  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }
  req.productId = productId;
  return next();
}

export function validateCreateMovement(req, res, next) {
  if (
    req.body === null
    || typeof req.body !== 'object'
    || Array.isArray(req.body)
  ) {
    return sendValidationError(res, { body: 'Must be a JSON object.' });
  }

  const errors = {};
  const input = {};
  const allowedFields = new Set([
    'business_id',
    'product_id',
    'movement_type',
    'quantity',
    'reason',
    'reference',
    'movement_date',
  ]);
  for (const field of Object.keys(req.body)) {
    if (!allowedFields.has(field)) {
      errors[field] = 'Field is not supported by the database schema.';
    }
  }

  input.business_id = parseId(req.body.business_id, 'business_id', errors);
  input.product_id = parseId(req.body.product_id, 'product_id', errors);

  if (
    typeof req.body.movement_type !== 'string'
    || !MOVEMENT_TYPES.has(req.body.movement_type.toUpperCase())
  ) {
    errors.movement_type = 'Must be IN, OUT, STOCK_IN, or STOCK_OUT.';
  } else {
    input.movement_type = MOVEMENT_TYPES.get(req.body.movement_type.toUpperCase());
  }

  const quantity =
    typeof req.body.quantity === 'number' && Number.isFinite(req.body.quantity)
      ? String(req.body.quantity)
      : typeof req.body.quantity === 'string'
        ? req.body.quantity.trim()
        : '';
  if (!/^(?:0|[1-9]\d{0,10})(?:\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0) {
    errors.quantity = 'Must be positive with at most 3 decimal places.';
  } else {
    input.quantity = quantity;
  }

  for (const field of ['reason', 'reference']) {
    if (req.body[field] !== undefined) {
      if (typeof req.body[field] !== 'string' || req.body[field].length > 500) {
        errors[field] = 'Must be a string of 500 characters or fewer.';
      } else {
        input[field] = req.body[field].trim() || null;
      }
    }
  }
  if (!input.reason && !input.reference) {
    errors.reason = 'Provide a non-empty reason or reference.';
  }

  if (req.body.movement_date !== undefined) {
    input.movement_date = parseDate(
      req.body.movement_date,
      'movement_date',
      errors,
    );
  }

  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }
  req.movementInput = input;
  return next();
}
