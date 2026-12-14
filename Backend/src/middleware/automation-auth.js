import { timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

function validBusinessId(value) {
  if (
    typeof value !== 'string'
    || !/^[1-9]\d{0,18}$/.test(value)
    || BigInt(value) > 9223372036854775807n
  ) {
    return false;
  }
  return true;
}

function sendError(res, status, code, message) {
  return res.status(status).json({ code, message });
}

export function createAutomationAuth(options = {}) {
  return function requireAutomationAuth(req, res, next) {
    const token = options.token ?? env.n8nAutomationToken;
    const businessId = options.businessId ?? env.n8nAutomationBusinessId;
    if (
      typeof token !== 'string'
      || Buffer.byteLength(token, 'utf8') < 32
      || !validBusinessId(businessId)
    ) {
      return sendError(
        res,
        503,
        'AUTOMATION_NOT_CONFIGURED',
        'The automation integration is not configured.',
      );
    }

    const authorization = req.get('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    const supplied = Buffer.from(match?.[1] ?? '', 'utf8');
    const expected = Buffer.from(token, 'utf8');
    if (
      supplied.length !== expected.length
      || !timingSafeEqual(supplied, expected)
    ) {
      return sendError(
        res,
        401,
        'AUTOMATION_AUTHENTICATION_REQUIRED',
        'A valid automation credential is required.',
      );
    }

    const requestedIds = [
      req.query?.business_id,
      req.body?.business_id,
    ].filter((value) => value !== undefined);
    if (requestedIds.some((value) => value !== businessId)) {
      return sendError(
        res,
        403,
        'BUSINESS_ACCESS_DENIED',
        'Business access is not authorized.',
      );
    }

    req.authorizedBusinessId = businessId;
    req.businessId = businessId;
    return next();
  };
}

export const requireAutomationAuth = createAutomationAuth();
