import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getSession,
  issueCsrfToken,
  login,
  logout,
  register,
} from '../controllers/auth.controller.js';
import {
  requireAuthenticatedUser,
  verifyCsrfToken,
} from '../middleware/auth.js';
import {
  validateLogin,
  validateRegistration,
} from '../middleware/auth-validation.js';

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'AUTH_RATE_LIMITED',
    message: 'Too many sign-in attempts. Try again later.',
  },
});

const registrationRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'REGISTRATION_RATE_LIMITED',
    message: 'Too many registration attempts. Try again later.',
  },
});

const authRouter = Router();

authRouter.get('/csrf', issueCsrfToken);
authRouter.post(
  '/register',
  registrationRateLimiter,
  verifyCsrfToken,
  validateRegistration,
  register,
);
authRouter.post(
  '/login',
  loginRateLimiter,
  verifyCsrfToken,
  validateLogin,
  login,
);
authRouter.get('/me', requireAuthenticatedUser, getSession);
authRouter.post('/logout', requireAuthenticatedUser, verifyCsrfToken, logout);

export default authRouter;
