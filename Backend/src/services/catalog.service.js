import { pool } from '../config/database.js';

export async function listBusinessCategories(businessId) {
  const result = await pool.query(
    `SELECT id, name
     FROM categories
     WHERE business_id = $1
     ORDER BY name, id`,
    [businessId],
  );
  return result.rows;
}

export async function listBusinessSuppliers(businessId) {
  const result = await pool.query(
    `SELECT id, name
     FROM suppliers
     WHERE business_id = $1
     ORDER BY name, id`,
    [businessId],
  );
  return result.rows;
}
