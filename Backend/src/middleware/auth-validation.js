import { Buffer } from 'node:buffer';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MAX_BYTES = 72;

function sendValidationError(res, errors) {
  return res.status(400).json({ message: 'Validation failed.', errors });
}

function validateCredentials(req, res, next, { registration = false } = {}) {
  if (
    req.body === null
    || typeof req.body !== 'object'
    || Array.isArray(req.body)
  ) {
    return sendValidationError(res, { body: 'Must be a JSON object.' });
  }

  const allowedFields = registration
    ? new Set(['email', 'password', 'business_name'])
    : new Set(['email', 'password']);
  const errors = {};

  for (const field of Object.keys(req.body)) {
    if (!allowedFields.has(field)) errors[field] = 'Field is not supported.';
  }

  const email = typeof req.body.email === 'string'
    ? req.body.email.trim().toLowerCase()
    : '';
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  const password = req.body.password;
  const passwordBytes = typeof password === 'string'
    ? Buffer.byteLength(password, 'utf8')
    : 0;
  if (
    typeof password !== 'string'
    || passwordBytes === 0
    || passwordBytes > PASSWORD_MAX_BYTES
    || (registration && passwordBytes < 12)
  ) {
    errors.password = registration
      ? 'Use a password between 12 and 72 UTF-8 bytes.'
      : 'Enter a valid password.';
  }

  let businessName;
  if (registration) {
    businessName = typeof req.body.business_name === 'string'
      ? req.body.business_name.trim()
      : '';
    if (!businessName || businessName.length > 200) {
      errors.business_name = 'Enter a business name of 1 to 200 characters.';
    }
  }

  if (Object.keys(errors).length > 0) {
    return sendValidationError(res, errors);
  }

  req.authInput = { email, password, businessName };
  return next();
}

export function validateRegistration(req, res, next) {
  return validateCredentials(req, res, next, { registration: true });
}

export function validateLogin(req, res, next) {
  return validateCredentials(req, res, next);
}
