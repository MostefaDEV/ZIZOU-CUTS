'use strict';
const crypto = require('crypto');
const brand = require('../../config/brand');
const { query, tx } = require('../db/pool');
const { TZ, todayLocal, addDays, slotsForDate } = require('../lib/time');
const { getSetting } = require('./settings');
const telegram = require('../lib/telegram');

class BookingError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

// Columns every booking read returns: local date/time in Algiers + the client's loyalty count.
const SELECT = `
  SELECT b.*, to_char(b.starts_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS date,
         to_char(b.starts_at AT TIME ZONE '${TZ}', 'HH24:MI') AS time,
         c.haircut_count
  FROM bookings b JOIN clients c ON c.id = b.client_id`;

/** The days clients can pick: today … today + bookingDaysAhead (closed days flagged). */
async function bookableDays() {
  const hours = await getSetting('hours');
  const today = todayLocal();
  const days = [];
  for (let i = 0; i <= brand.bookingDaysAhead; i++) {
    const date = addDays(today, i);
    days.push({ date, closed: slotsForDate(date, hours).length === 0 });
  }
  return days;
}

/**
 * Every slot of a day with its state: free | taken | past.
 * "taken" covers pending and accepted requests alike, so no one else can pick them.
 */
async function availability(date) {
  const today = todayLocal();
  if (date < today || date > addDays(today, brand.bookingDaysAhead)) throw new BookingError('date_out_of_range');
  const hours = await getSetting('hours');
  const times = slotsForDate(date, hours);
  if (!times.length) return { date, closed: true, slots: [] };
  const { rows } = await query(
    `WITH s AS (
       SELECT t, (($1::date + t::time) AT TIME ZONE '${TZ}') AS starts_at
       FROM unnest($2::text[]) AS t
     )
     SELECT s.t AS time,
            CASE
              WHEN s.starts_at <= now() + make_interval(mins => $3) THEN 'past'
              WHEN b.id IS NOT NULL THEN 'taken'
              ELSE 'free'
            END AS state
     FROM s
     LEFT JOIN bookings b ON b.starts_at = s.starts_at AND b.status IN ('pending', 'accepted')
     ORDER BY s.t`,
    [date, times, brand.minLeadMinutes]
  );
  return { date, closed: false, slots: rows };
}

/**
 * Create a pending request. The partial unique index on bookings(starts_at)
 * makes a second live booking for the same slot fail inside Postgres, so two
 * people pressing Confirm at the same instant can never both get it.
 */
async function createBooking({ date, time, name, familyName, phone }) {
  const today = todayLocal();
  if (date < today || date > addDays(today, brand.bookingDaysAhead)) throw new BookingError('date_out_of_range');
  const hours = await getSetting('hours');
  if (!slotsForDate(date, hours).includes(time)) throw new BookingError('slot_not_offered');

  const token = crypto.randomBytes(18).toString('base64url');

  const booking = await tx(async (c) => {
    const { rows: [slot] } = await c.query(
      `SELECT (($1::date + $2::time) AT TIME ZONE '${TZ}') AS starts_at,
              (($1::date + $2::time) AT TIME ZONE '${TZ}') > now() + make_interval(mins => $3) AS bookable`,
      [date, time, brand.minLeadMinutes]
    );
    if (!slot.bookable) throw new BookingError('slot_in_past');

    const { rows: [client] } = await c.query(
      `INSERT INTO clients (phone, name, family_name) VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, family_name = EXCLUDED.family_name, updated_at = now()
       RETURNING id`,
      [phone, name, familyName]
    );

    const { rows: [{ n }] } = await c.query(
      `SELECT count(*)::int AS n FROM bookings
       WHERE phone = $1 AND status IN ('pending', 'accepted') AND starts_at > now()`,
      [phone]
    );
    if (n >= brand.maxActiveBookingsPerPhone) throw new BookingError('too_many_bookings', 409);

    try {
      const { rows: [b] } = await c.query(
        `INSERT INTO bookings (token, client_id, name, family_name, phone, starts_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [token, client.id, name, familyName, phone, slot.starts_at]
      );
      return b;
    } catch (err) {
      if (err.code === '23505') throw new BookingError('slot_taken', 409);
      throw err;
    }
  });

  const full = await getById(booking.id);
  // Notify Zizu. A Telegram outage must not lose the booking: it stays pending
  // and is visible on the admin side.
  try {
    const messageId = await telegram.sendBookingRequest(full);
    if (messageId) {
      await query('UPDATE bookings SET telegram_message_id = $1 WHERE id = $2', [messageId, full.id]);
      full.telegram_message_id = messageId;
    }
  } catch (err) {
    console.error('[telegram] could not send booking', full.id, err.message);
  }
  return full;
}

async function getById(id) {
  const { rows } = await query(`${SELECT} WHERE b.id = $1`, [id]);
  return rows[0] || null;
}

async function getByToken(token) {
  await expirePast();
  const { rows } = await query(`${SELECT} WHERE b.token = $1`, [token]);
  return rows[0] || null;
}

/**
 * Accept or decline. Accept works on pending requests only. Decline works on
 * pending ones and, from the admin side, on accepted ones (cancel), which frees the slot.
 */
async function decide(id, action, via) {
  const status = action === 'accept' ? 'accepted' : 'declined';
  const from = action === 'accept' || via !== 'admin' ? ['pending'] : ['pending', 'accepted'];
  const { rows } = await query(
    `UPDATE bookings SET status = $2::booking_status, decided_at = now(), decided_via = $3
     WHERE id = $1 AND status = ANY($4::booking_status[]) AND (starts_at > now() OR $2::booking_status = 'declined')
     RETURNING id`,
    [id, status, via, from]
  );
  const b = await getById(id);
  if (!b) throw new BookingError('not_found', 404);
  if (!rows.length) return { changed: false, booking: b };
  await telegram.updateBookingMessage(b).catch((e) => console.error('[telegram] edit failed', e.message));
  return { changed: true, booking: b };
}

/** Pending requests whose time has passed become "expired". */
async function expirePast() {
  const { rows } = await query(
    `UPDATE bookings SET status = 'expired', decided_at = now(), decided_via = 'system'
     WHERE status = 'pending' AND starts_at < now() RETURNING id`
  );
  for (const r of rows) {
    const b = await getById(r.id);
    await telegram.updateBookingMessage(b).catch(() => {});
  }
  return rows.length;
}

async function listRange(from, to) {
  await expirePast();
  const { rows } = await query(
    `${SELECT}
     WHERE b.starts_at >= ($1::date AT TIME ZONE '${TZ}') AND b.starts_at < (($2::date + 1) AT TIME ZONE '${TZ}')
     ORDER BY b.starts_at, b.created_at`,
    [from, to]
  );
  return rows;
}

module.exports = { BookingError, bookableDays, availability, createBooking, getById, getByToken, decide, expirePast, listRange };
