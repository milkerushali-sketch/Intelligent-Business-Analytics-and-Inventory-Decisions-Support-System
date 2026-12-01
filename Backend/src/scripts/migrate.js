import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { closeDatabasePool, pool } from '../config/database.js';

const migrationDirectory = fileURLToPath(
  new URL('../../migrations/', import.meta.url),
);
const advisoryLockId = 184627391;

async function runMigrations() {
  if (!pool) {
    throw new Error('DATABASE_URL is not configured.');
  }

  let client;
  let lockAcquired = false;

  try {
    client = await pool.connect();
    await client.query('SELECT pg_advisory_lock($1)', [advisoryLockId]);
    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS backend_schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const filenames = (await readdir(migrationDirectory))
      .filter((filename) => /^\d{3,}_[a-z0-9_]+\.sql$/.test(filename))
      .sort();
    const versions = new Set();

    for (const filename of filenames) {
      const [, version, name] = filename.match(/^(\d{3,})_([a-z0-9_]+)\.sql$/);
      if (versions.has(version)) {
        throw new Error(`Duplicate migration version: ${version}.`);
      }
      versions.add(version);

      const sql = await readFile(new URL(`../../migrations/${filename}`, import.meta.url), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = await client.query(
        'SELECT checksum FROM backend_schema_migrations WHERE version = $1',
        [version],
      );

      if (existing.rowCount > 0) {
        if (existing.rows[0].checksum.trim() !== checksum) {
          throw new Error(`Applied migration ${version} has changed; add a new migration instead.`);
        }
        console.log(`Already applied ${version}_${name}.`);
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO backend_schema_migrations (version, name, checksum)
           VALUES ($1, $2, $3)`,
          [version, name, checksum],
        );
        await client.query('COMMIT');
        console.log(`Applied ${version}_${name}.`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    if (filenames.length === 0) {
      console.log('No migration files found.');
    }
  } finally {
    if (client) {
      if (lockAcquired) {
        await client.query('SELECT pg_advisory_unlock($1)', [advisoryLockId]);
      }
      client.release();
    }
    await closeDatabasePool();
  }
}

runMigrations().catch((error) => {
  console.error('Migration failed:', error.code ?? error.message);
  process.exitCode = 1;
});
