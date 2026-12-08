import { timingSafeEqual } from 'node:crypto';
import {
  findActiveUser,
  findBusinessMembership,
  listUserBusinesses,
} from '../services/auth.service.js';

function sendUnauthorized(res) {
  return res.status(401).json({
    code: 'AUTHENTICATION_REQUIRED',
    message: 'Sign in to continue.',
  });
}

function parseBusinessId(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    value = String(value);
  }
  if (
    typeof value !== 'string'
    || !/^[1-9]\d{0,18}$/.test(value)
    || BigInt(value) > 9223372036854775807n
  ) {
    return null;
  }
  return value;
}

export async function requireAuthenticatedUser(req, res, next) {
  if (!req.session?.userId) return sendUnauthorized(res);

  const user = await findActiveUser(req.session.userId);
  if (!user) {
    req.session.destroy(() => {});
    return sendUnauthorized(res);
  }

  req.user = user;
  return next();
}

export async function requireBusinessMembership(req, res, next) {
  const requestedIds = [
    req.query?.business_id,
    req.body?.business_id,
  ].filter((value) => value !== undefined);
  const normalizedIds = requestedIds.map(parseBusinessId);

  if (
    normalizedIds.some((value) => value === null)
    || new Set(normalizedIds).size > 1
  ) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }

  const memberships = await listUserBusinesses(req.user.id);
  const requestedBusinessId = normalizedIds[0]
    ?? (memberships.length === 1 ? memberships[0].business_id : null);

  if (!requestedBusinessId) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }

  const membership = await findBusinessMembership(
    req.user.id,
    requestedBusinessId,
  );
  if (!membership) {
    return res.status(403).json({
      code: 'BUSINESS_ACCESS_DENIED',
      message: 'Business access is not authorized.',
    });
  }

  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    && !['owner', 'manager'].includes(membership.role)
  ) {
    return res.status(403).json({
      code: 'BUSINESS_ACTION_DENIED',
      message: 'This action is not authorized for your business role.',
    });
  }

  req.authorizedBusinessId = requestedBusinessId;
  return next();
}

export function verifyCsrfToken(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const expected = Buffer.from(req.session?.csrfToken ?? '');
  const supplied = Buffer.from(req.get('x-csrf-token') ?? '');
  if (
    expected.length === 0
    || expected.length !== supplied.length
    || !timingSafeEqual(expected, supplied)
  ) {
    return res.status(403).json({
      code: 'CSRF_TOKEN_INVALID',
      message: 'A valid CSRF token is required.',
    });
  }
  return next();
}
