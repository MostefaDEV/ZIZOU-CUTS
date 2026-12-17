'use strict';
/**
 * Time helpers. Every slot lives in Africa/Algiers. Conversions from a local
 * date + time to an absolute instant are done by Postgres
 * (`(date + time) AT TIME ZONE 'Africa/Algiers'`), so they stay correct even
 * if the zone's rules ever change.
 */
const brand = require('../../config/brand');

const TZ = brand.timeZone;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Local date/time parts of an instant in Africa/Algiers. */
function localParts(instant = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function todayLocal() {
  return localParts().date;
}

function isValidDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
function weekday(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Slot start times for a day: every `step` minutes, the last one ends at closing time. */
function slotTimes(open, close, step = brand.slotMinutes) {
  const out = [];
  for (let m = toMin(open); m + step <= toMin(close); m += step) out.push(fromMin(m));
  return out;
}

/** Slot start times for a calendar date, using the weekly hours setting. */
function slotsForDate(dateStr, hours) {
  const h = hours.find((x) => x.day === weekday(dateStr));
  if (!h || h.closed) return [];
  return slotTimes(h.open, h.close);
}

module.exports = { TZ, TIME_RE, DATE_RE, localParts, todayLocal, isValidDate, addDays, weekday, slotTimes, slotsForDate, toMin };
