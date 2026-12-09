import { timingSafeEqual } from 'node:crypto';

const BIGINT_MAX = 9223372036854775807n;
const SUPPORTED_HORIZONS = new Set([7, 14, 30]);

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

function parseHorizon(value, errors) {
  if (value === undefined) return 7;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    errors.horizon_days = 'Must be 7, 14, or 30.';
    return 7;
  }
  const horizon = Number(value);
  if (!SUPPORTED_HORIZONS.has(horizon)) {
    errors.horizon_days = 'Must be 7, 14, or 30.';
    return 7;
  }
  return horizon;
}

function parseExplanation(value, errors) {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  errors.include_explanation = 'Must be true or false.';
  return false;
}

function sendErrors(res, errors) {
  return res.status(400).json({ message: 'Validation failed.', errors });
}

export function validateForecastQuery(req, res, next) {
  const errors = {};
  const suppliedBusinessId =
    req.query.business_id === undefined
      ? undefined
      : parseId(req.query.business_id, 'business_id', errors);
  const businessId = req.authorizedBusinessId;
  if (!businessId) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }
  if (suppliedBusinessId && suppliedBusinessId !== businessId) {
    errors.business_id = 'Business access is not authorized.';
  }
  const horizonDays = parseHorizon(req.query.horizon_days, errors);
  const includeExplanation = parseExplanation(
    req.query.include_explanation,
    errors,
  );
  if (Object.keys(errors).length > 0) return sendErrors(res, errors);

  req.businessId = businessId;
  req.forecastOptions = { horizonDays, includeExplanation };
  return next();
}

export function validateForecastProduct(req, res, next) {
  const errors = {};
  const suppliedBusinessId =
    req.query.business_id === undefined
      ? undefined
      : parseId(req.query.business_id, 'business_id', errors);
  const businessId = req.authorizedBusinessId;
  if (!businessId) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }
  if (suppliedBusinessId && suppliedBusinessId !== businessId) {
    errors.business_id = 'Business access is not authorized.';
  }
  const productId = parseId(req.params.id, 'product_id', errors);
  const horizonDays = parseHorizon(req.query.horizon_days, errors);
  const includeExplanation = parseExplanation(
    req.query.include_explanation,
    errors,
  );
  if (Object.keys(errors).length > 0) return sendErrors(res, errors);

  req.businessId = businessId;
  req.productId = productId;
  req.forecastOptions = { horizonDays, includeExplanation };
  return next();
}

export function validateForecastTraining(req, res, next) {
  const errors = {};
  const suppliedBusinessId =
    req.body?.business_id === undefined
      ? undefined
      : parseId(req.body.business_id, 'business_id', errors);
  const businessId = req.authorizedBusinessId;
  if (!businessId) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }
  if (suppliedBusinessId && suppliedBusinessId !== businessId) {
    errors.business_id = 'Business access is not authorized.';
  }
  if (Object.keys(errors).length > 0) return sendErrors(res, errors);

  req.businessId = businessId;
  return next();
}

export function requireForecastTrainingToken(req, res, next) {
  if (!process.env.FORECAST_TRAINING_TOKEN) {
    return res.status(503).json({
      message: 'Forecast model training is not configured.',
    });
  }

  const expected = Buffer.from(process.env.FORECAST_TRAINING_TOKEN);
  const supplied = Buffer.from(req.get('x-forecast-training-token') ?? '');
  if (
    expected.length !== supplied.length
    || !timingSafeEqual(expected, supplied)
  ) {
    return res.status(403).json({ message: 'Training authorization failed.' });
  }
  return next();
}
