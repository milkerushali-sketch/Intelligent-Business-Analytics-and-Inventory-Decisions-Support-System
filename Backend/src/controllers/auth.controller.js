import { randomBytes } from 'node:crypto';
import {
  authenticateCredentials,
  createBusinessOwner,
  listUserBusinesses,
} from '../services/auth.service.js';
import { sessionCookieName, sessionCookieOptions } from '../config/session.js';

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function establishSession(req, userId) {
  await regenerateSession(req);
  req.session.userId = userId;
  req.session.csrfToken = randomBytes(32).toString('base64url');
  await saveSession(req);
  return req.session.csrfToken;
}

export async function issueCsrfToken(req, res, next) {
  try {
    if (!req.session.csrfToken) {
      req.session.csrfToken = randomBytes(32).toString('base64url');
      await saveSession(req);
    }
    return res.json({ csrfToken: req.session.csrfToken });
  } catch (error) {
    return next(error);
  }
}

export async function register(req, res, next) {
  try {
    const account = await createBusinessOwner(req.authInput);
    const csrfToken = await establishSession(req, account.user.id);
    return res.status(201).json({ ...account, csrfToken });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        message: 'Unable to create an account with those details.',
      });
    }
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const account = await authenticateCredentials(
      req.authInput.email,
      req.authInput.password,
    );
    if (!account) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const csrfToken = await establishSession(req, account.user.id);
    return res.json({ ...account, csrfToken });
  } catch (error) {
    return next(error);
  }
}

export async function getSession(req, res, next) {
  try {
    const businesses = await listUserBusinesses(req.user.id);
    return res.json({ user: req.user, businesses });
  } catch (error) {
    return next(error);
  }
}

export function logout(req, res, next) {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie(sessionCookieName, sessionCookieOptions);
    return res.status(204).end();
  });
}
