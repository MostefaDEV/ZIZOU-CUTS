'use strict';
/**
 * Phone numbers are the loyalty-card key, so they are normalised to one form:
 *   0550 12 34 56  /  +213 550 12 34 56  /  00213550123456  →  +213550123456
 * Algerian mobiles (05/06/07) are expected; other international numbers in
 * +E.164 form are accepted too (visitors).
 */
function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (/^0[5-7]\d{8}$/.test(s)) return `+213${s.slice(1)}`;
  if (/^213[5-7]\d{8}$/.test(s)) return `+${s}`;
  if (/^\+213[5-7]\d{8}$/.test(s)) return s;
  if (/^\+(?!213)[1-9]\d{7,14}$/.test(s)) return s;
  return null;
}

/** +213550123456 → 0550 12 34 56 (local style for Algerian numbers). */
function formatPhone(p) {
  const m = /^\+213(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(p || '');
  return m ? `0${m[1]}${m[2]} ${m[3]} ${m[4]} ${m[5]}` : p;
}

module.exports = { normalizePhone, formatPhone };
