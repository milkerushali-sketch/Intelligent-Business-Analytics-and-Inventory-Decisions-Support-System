import { checkDatabaseConnection } from '../config/database.js';

export function getHealth(_req, res) {
  res.status(200).json({ status: 'ok', message: 'Backend is running.' });
}

export async function getDatabaseHealth(_req, res) {
  try {
    await checkDatabaseConnection();
    return res.status(200).json({ status: 'ok', database: { connected: true } });
  } catch (error) {
    console.error('Database health check failed:', error.code ?? 'unavailable');
    return res.status(503).json({ status: 'error', database: { connected: false } });
  }
}
