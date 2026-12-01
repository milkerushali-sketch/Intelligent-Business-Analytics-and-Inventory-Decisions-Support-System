import { Pool } from 'pg';
import { env } from './env.js';

export const pool = env.databaseUrl
  ? new Pool({
      connectionString: env.databaseUrl,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      max: 10,
    })
  : null;

pool?.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error.code ?? 'unavailable');
});

export async function checkDatabaseConnection() {
  if (!pool) {
    throw new Error('DATABASE_URL is not configured.');
  }

  await pool.query('SELECT 1');
}

export async function closeDatabasePool() {
  await pool?.end();
}
