import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool } from '../config/database.js';

const PASSWORD_HASH_ROUNDS = 12;
let dummyPasswordHash;

async function getDummyPasswordHash() {
  if (!dummyPasswordHash) {
    dummyPasswordHash = bcrypt.hash(
      randomBytes(32).toString('base64url'),
      PASSWORD_HASH_ROUNDS,
    );
  }
  return dummyPasswordHash;
}

export async function createBusinessOwner({ email, password, businessName }) {
  const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;
    const userResult = await client.query(
      `INSERT INTO app_users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id::text AS id, email`,
      [email, passwordHash],
    );
    const businessResult = await client.query(
      `INSERT INTO businesses (name)
       VALUES ($1)
       RETURNING id::text AS business_id, name AS business_name`,
      [businessName],
    );
    const business = businessResult.rows[0];
    await client.query(
      `INSERT INTO business_memberships (user_id, business_id, role)
       VALUES ($1, $2, 'owner')`,
      [userResult.rows[0].id, business.business_id],
    );
    await client.query('COMMIT');
    transactionStarted = false;

    return {
      user: userResult.rows[0],
      businesses: [business],
    };
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function authenticateCredentials(email, password) {
  const result = await pool.query(
    `SELECT id::text AS id, email, password_hash, is_active
     FROM app_users
     WHERE email = $1`,
    [email],
  );
  const user = result.rows[0];
  const passwordHash = user?.password_hash ?? await getDummyPasswordHash();
  const passwordMatches = await bcrypt.compare(password, passwordHash);

  if (!user || !user.is_active || !passwordMatches) return null;

  const businesses = await listUserBusinesses(user.id);
  if (businesses.length === 0) return null;

  return {
    user: { id: user.id, email: user.email },
    businesses,
  };
}

export async function findActiveUser(userId) {
  const result = await pool.query(
    `SELECT id::text AS id, email
     FROM app_users
     WHERE id = $1 AND is_active = TRUE`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function listUserBusinesses(userId) {
  const result = await pool.query(
    `SELECT bm.business_id::text AS business_id,
            b.name AS business_name,
            bm.role
     FROM business_memberships bm
     JOIN businesses b ON b.id = bm.business_id
     WHERE bm.user_id = $1
       AND bm.is_active = TRUE
     ORDER BY bm.created_at, bm.business_id`,
    [userId],
  );
  return result.rows;
}

export async function findBusinessMembership(userId, businessId) {
  const result = await pool.query(
    `SELECT role
     FROM business_memberships
     WHERE user_id = $1
       AND business_id = $2
       AND is_active = TRUE`,
    [userId, businessId],
  );
  return result.rows[0] ?? null;
}
