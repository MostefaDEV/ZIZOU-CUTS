'use strict';
const { query } = require('../db/pool');

async function getSettings() {
  const { rows } = await query('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function getSetting(key) {
  const { rows } = await query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}

async function setSetting(key, value, client = { query }) {
  await client.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)]
  );
}

async function listServices({ includeInactive = false } = {}) {
  const { rows } = await query(
    `SELECT id, name, price, sort_order, active FROM services ${includeInactive ? '' : 'WHERE active'} ORDER BY sort_order, id`
  );
  return rows;
}

async function listProducts({ includeInactive = false } = {}) {
  const { rows } = await query(
    `SELECT id, name, description, image_id, sort_order, active FROM products ${includeInactive ? '' : 'WHERE active'} ORDER BY sort_order, id`
  );
  return rows;
}

module.exports = { getSettings, getSetting, setSetting, listServices, listProducts };
