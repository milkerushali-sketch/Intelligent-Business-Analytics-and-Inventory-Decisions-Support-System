import { checkDatabaseConnection, pool } from '../config/database.js';

export function getHealth(_req, res) {
  res.status(200).json({ status: 'ok', message: 'Backend is running.' });
}

export async function getDatabaseHealth(_req, res) {
  try {
    await checkDatabaseConnection();
    return res.status(200).json({ status: 'ok', database: { connected: true } });
  } catch (error) {
    const connectionError = [
      'ECONNREFUSED',
      'ECONNRESET',
      'ETIMEDOUT',
      'EHOSTUNREACH',
      'ENOTFOUND',
    ].includes(error.code) || error.code?.startsWith('08');
    const code = !pool
      ? 'DATABASE_NOT_CONFIGURED'
      : connectionError
        ? 'DATABASE_UNAVAILABLE'
        : 'DATABASE_QUERY_FAILED';
    console.error('Database health check failed:', code, error.code ?? 'unavailable');
    return res.status(503).json({
      status: 'error',
      code,
      database: { connected: false },
    });
  }
}
