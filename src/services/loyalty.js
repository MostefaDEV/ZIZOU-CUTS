'use strict';
/**
 * Loyalty card: one per phone number. haircut_count goes 0 → 9.
 * At 9 the client's next (10th) visit is the gift: Zizu picks it, gives it,
 * and the card goes back to 0. Only the admin side can change a card.
 */
const brand = require('../../config/brand');
const { query, tx } = require('../db/pool');
const { BookingError } = require('./bookings');

const GOAL = brand.loyaltyGoal;
const giftDue = (count) => count >= GOAL - 1;

async function lookupByPhone(phone) {
  const { rows } = await query(
    `SELECT c.haircut_count,
            (SELECT count(*)::int FROM loyalty_events e WHERE e.client_id = c.id AND e.type = 'gift') AS gifts
     FROM clients c WHERE c.phone = $1`,
    [phone]
  );
  if (!rows.length) return { found: false, count: 0, goal: GOAL, giftDue: false, gifts: 0 };
  const r = rows[0];
  return { found: true, count: r.haircut_count, goal: GOAL, giftDue: giftDue(r.haircut_count), gifts: r.gifts };
}

async function addHaircut(clientId, bookingId = null) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT haircut_count FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
    if (!rows.length) throw new BookingError('not_found', 404);
    if (giftDue(rows[0].haircut_count)) throw new BookingError('gift_due', 409);
    if (bookingId) {
      const r = await c.query(
        `UPDATE bookings SET haircut_logged = TRUE
         WHERE id = $1 AND client_id = $2 AND status = 'accepted' AND NOT haircut_logged RETURNING id`,
        [bookingId, clientId]
      );
      if (!r.rows.length) throw new BookingError('already_logged', 409);
    }
    const { rows: [u] } = await c.query(
      'UPDATE clients SET haircut_count = haircut_count + 1, updated_at = now() WHERE id = $1 RETURNING haircut_count',
      [clientId]
    );
    await c.query('INSERT INTO loyalty_events (client_id, type, booking_id, count_after) VALUES ($1, $2, $3, $4)', [
      clientId, 'haircut', bookingId, u.haircut_count,
    ]);
    return { count: u.haircut_count, goal: GOAL, giftDue: giftDue(u.haircut_count) };
  });
}

/** Undo a +1 entered by mistake. */
async function undoHaircut(clientId) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT haircut_count FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
    if (!rows.length) throw new BookingError('not_found', 404);
    if (rows[0].haircut_count === 0) throw new BookingError('nothing_to_undo', 409);
    const { rows: [u] } = await c.query(
      'UPDATE clients SET haircut_count = haircut_count - 1, updated_at = now() WHERE id = $1 RETURNING haircut_count',
      [clientId]
    );
    await c.query('INSERT INTO loyalty_events (client_id, type, count_after) VALUES ($1, $2, $3)', [clientId, 'undo', u.haircut_count]);
    return { count: u.haircut_count, goal: GOAL, giftDue: giftDue(u.haircut_count) };
  });
}

async function giveGift(clientId, gift) {
  return tx(async (c) => {
    const { rows } = await c.query('SELECT haircut_count FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
    if (!rows.length) throw new BookingError('not_found', 404);
    if (!giftDue(rows[0].haircut_count)) throw new BookingError('gift_not_due', 409);
    await c.query('UPDATE clients SET haircut_count = 0, updated_at = now() WHERE id = $1', [clientId]);
    await c.query('INSERT INTO loyalty_events (client_id, type, gift, count_after) VALUES ($1, $2, $3, 0)', [clientId, 'gift', gift]);
    return { count: 0, goal: GOAL, giftDue: false };
  });
}

async function listClients(q = '') {
  const term = q.trim().slice(0, 60);
  const digits = term.replace(/\D/g, '').replace(/^0/, '');
  const { rows } = await query(
    `SELECT c.id, c.name, c.family_name, c.phone, c.instagram, c.haircut_count, c.created_at,
            (SELECT max(starts_at) FROM bookings b WHERE b.client_id = c.id AND b.status = 'accepted') AS last_visit
     FROM clients c
     WHERE $1 = '' OR (c.name || ' ' || coalesce(c.family_name, '')) ILIKE '%' || $1 || '%'
           OR c.family_name ILIKE '%' || $1 || '%' OR c.instagram ILIKE '%' || $1 || '%'
           OR ($2 <> '' AND c.phone LIKE '%' || $2 || '%')
     ORDER BY (c.haircut_count >= $3) DESC, c.updated_at DESC
     LIMIT 200`,
    [term.replace(/[%_\\]/g, ''), digits, GOAL - 1]
  );
  return rows.map((r) => ({ ...r, gift_due: giftDue(r.haircut_count) }));
}

async function createClient({ name, phone, familyName }) {
  const { rows } = await query(
    `INSERT INTO clients (name, phone, family_name) VALUES ($1, $2, NULLIF($3, ''))
     ON CONFLICT (phone) DO NOTHING RETURNING id`,
    [name, phone, familyName || '']
  );
  if (!rows.length) throw new BookingError('phone_exists', 409);
  return rows[0];
}

async function clientDetail(id) {
  const { rows: [client] } = await query('SELECT * FROM clients WHERE id = $1', [id]);
  if (!client) throw new BookingError('not_found', 404);
  const { rows: history } = await query(
    'SELECT id, type, gift, booking_id, count_after, created_at FROM loyalty_events WHERE client_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200',
    [id]
  );
  const { rows: bookings } = await query(
    `SELECT id, status, haircut_logged, starts_at,
            to_char(starts_at AT TIME ZONE 'Africa/Algiers', 'YYYY-MM-DD') AS date,
            to_char(starts_at AT TIME ZONE 'Africa/Algiers', 'HH24:MI') AS time
     FROM bookings WHERE client_id = $1 ORDER BY starts_at DESC LIMIT 50`,
    [id]
  );
  return { client: { ...client, gift_due: giftDue(client.haircut_count) }, history, bookings };
}

module.exports = { GOAL, lookupByPhone, addHaircut, undoHaircut, giveGift, listClients, createClient, clientDetail };
