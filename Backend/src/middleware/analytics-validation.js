const BIGINT_MAX = 9223372036854775807n;
const MAX_LIMIT = 100;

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

function parseDate(value, field, errors) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    errors[field] = 'Must be a date in YYYY-MM-DD format.';
    return undefined;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    value.startsWith('0000-')
    || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== value
  ) {
    errors[field] = 'Must be a valid calendar date.';
    return undefined;
  }
  return value;
}

function parsePagination(query, errors) {
  function parse(value, field, defaultValue) {
    if (value === undefined) return defaultValue;
    if (
      typeof value !== 'string'
      || !/^[1-9]\d*$/.test(value)
      || !Number.isSafeInteger(Number(value))
    ) {
      errors[field] = 'Must be a positive integer.';
      return defaultValue;
    }
    const number = Number(value);
    if (field === 'limit' && number > MAX_LIMIT) {
      errors[field] = `Must be ${MAX_LIMIT} or fewer.`;
      return defaultValue;
    }
    return number;
  }

  const page = parse(query.page, 'page', 1);
  const limit = parse(query.limit, 'limit', 20);
  if ((page - 1) * limit > Number.MAX_SAFE_INTEGER) {
    errors.page = 'Page is too large.';
  }
  return { page, limit };
}

function parseScope(req, errors) {
  const businessId = parseId(req.query.business_id, 'business_id', errors);
  const startDate = parseDate(req.query.start_date, 'start_date', errors);
  const endDate = parseDate(req.query.end_date, 'end_date', errors);
  if (startDate && endDate && startDate > endDate) {
    errors.date_range = 'start_date must be earlier than or equal to end_date.';
  }
  return { businessId, startDate, endDate };
}

function parseGranularity(query, errors) {
  const granularity = query.granularity ?? 'day';
  if (!['day', 'month'].includes(granularity)) {
    errors.granularity = 'Must be day or month.';
    return 'day';
  }
  return granularity;
}

function validate(req, res, next, options = {}) {
  const errors = {};
  const scope = parseScope(req, errors);
  const pagination = options.pagination
    ? parsePagination(req.query, errors)
    : undefined;
  const granularity = options.granularity
    ? parseGranularity(req.query, errors)
    : undefined;

  let status;
  if (options.status) {
    status = req.query.status ?? 'ALL';
    if (!['ALL', 'NORMAL', 'LOW_STOCK', 'OUT_OF_STOCK'].includes(status)) {
      errors.status = 'Must be ALL, NORMAL, LOW_STOCK, or OUT_OF_STOCK.';
    }
  }

  let sortBy;
  if (options.sortBy) {
    sortBy = req.query.sort_by ?? 'revenue';
    if (!['revenue', 'quantity', 'fast_moving', 'slow_moving'].includes(sortBy)) {
      errors.sort_by = 'Must be revenue, quantity, fast_moving, or slow_moving.';
    }
  }

  if (Object.keys(errors).length > 0) return sendValidationError(res, errors);

  req.businessId = scope.businessId;
  req.analyticsFilters = {
    startDate: scope.startDate,
    endDate: scope.endDate,
    granularity,
    status,
    sortBy,
  };
  if (pagination) req.pagination = pagination;
  return next();
}

export function validateAnalyticsOverview(req, res, next) {
  return validate(req, res, next);
}

export function validateSalesTrends(req, res, next) {
  return validate(req, res, next, { granularity: true });
}

export function validateTopProducts(req, res, next) {
  return validate(req, res, next, { pagination: true, sortBy: true });
}

export function validateCategoryPerformance(req, res, next) {
  return validate(req, res, next, { pagination: true });
}

export function validateInventoryAnalytics(req, res, next) {
  return validate(req, res, next, { pagination: true, status: true });
}

export function validateStockMovementAnalytics(req, res, next) {
  return validate(req, res, next, { pagination: true, granularity: true });
}
