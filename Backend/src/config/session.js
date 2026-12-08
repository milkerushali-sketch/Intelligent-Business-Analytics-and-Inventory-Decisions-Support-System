import { randomBytes } from 'node:crypto';
import connectPgSimple from 'connect-pg-simple';
import session from 'express-session';
import { env } from './env.js';
import { pool } from './database.js';

export const sessionCookieName = 'ibads.sid';
export const sessionCookieOptions = {
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
  path: '/',
  maxAge: 8 * 60 * 60 * 1000,
};

const sessionSecret = env.sessionSecret
  || (env.nodeEnv === 'production' ? '' : randomBytes(64).toString('hex'));
const sessionSecretIsValid = Buffer.byteLength(sessionSecret) >= 32;
const PgSessionStore = connectPgSimple(session);

export const sessionMiddleware = pool && sessionSecretIsValid
  ? session({
      name: sessionCookieName,
      secret: sessionSecret,
      store: new PgSessionStore({
        pool,
        tableName: 'user_sessions',
        createTableIfMissing: false,
        pruneSessionInterval: 900,
      }),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: sessionCookieOptions,
    })
  : null;
