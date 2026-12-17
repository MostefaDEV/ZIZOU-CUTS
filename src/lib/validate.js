'use strict';
const { z } = require('zod');
const { normalizePhone } = require('./phone');
const { isValidDate, TIME_RE } = require('./time');

const cleanText = (max) =>
  z
    .string()
    .transform((s) => s.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1).max(max));

const phone = z
  .string()
  .max(32)
  .transform((s, ctx) => {
    const p = normalizePhone(s);
    if (!p) ctx.addIssue({ code: 'custom', message: 'invalid_phone' });
    return p;
  });

const instagram = z
  .string()
  .max(64)
  .transform((s) => s.trim().replace(/^@+/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, ''))
  .pipe(z.string().regex(/^[A-Za-z0-9._]{1,30}$/, 'invalid_instagram'));

const date = z.string().refine(isValidDate, 'invalid_date');
const time = z.string().regex(TIME_RE, 'invalid_time').refine((t) => t.endsWith(':00') || t.endsWith(':30'), 'invalid_time');

const i18nText = (max, required = true) =>
  z.object({
    fr: required ? cleanText(max) : z.string().max(max).optional().default(''),
    en: z.string().max(max).optional().default(''),
    ar: z.string().max(max).optional().default(''),
  });

const schemas = {
  booking: z.object({
    date,
    time,
    name: cleanText(60),
    instagram,
    phone,
    website: z.string().max(0).optional(), // honeypot: real people never fill it
  }),
  lookup: z.object({ phone }),
  login: z.object({ password: z.string().min(1).max(200) }),
  gift: z.object({ gift: cleanText(80) }),
  newClient: z.object({
    name: cleanText(60),
    phone,
    instagram: z.union([instagram, z.literal('')]).optional(),
  }),
  hours: z
    .array(
      z.object({
        day: z.number().int().min(0).max(6),
        open: z.string().regex(TIME_RE),
        close: z.string().regex(TIME_RE),
        closed: z.boolean(),
      })
    )
    .length(7)
    .refine((a) => new Set(a.map((h) => h.day)).size === 7, 'each_day_once')
    .refine((a) => a.every((h) => h.closed || h.open < h.close), 'open_before_close')
    .refine((a) => a.every((h) => /:(00|30)$/.test(h.open) && /:(00|30)$/.test(h.close)), 'half_hours_only'),
  socials: z.object({
    instagram: z.union([z.url({ protocol: /^https$/ }).max(300), z.literal('')]),
    tiktok: z.union([z.url({ protocol: /^https$/ }).max(300), z.literal('')]),
    facebook: z.union([z.url({ protocol: /^https$/ }).max(300), z.literal('')]),
    whatsapp: z.string().regex(/^(\d{8,15})?$/, 'digits_only'),
  }),
  address: z.object({ line: cleanText(200), mapQuery: cleanText(200) }),
  service: z.object({
    name: i18nText(60),
    price: z.coerce.number().int().min(0).max(1_000_000),
    sort_order: z.coerce.number().int().min(0).max(1000).optional().default(0),
    active: z.boolean().optional().default(true),
  }),
  product: z.object({
    name: cleanText(60),
    description: i18nText(240, false),
    sort_order: z.coerce.number().int().min(0).max(1000).optional().default(0),
    active: z.boolean().optional().default(true),
  }),
};

/** Express helper: parse body with a schema, or answer 400 with the field errors. */
function parse(schema, data, res) {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  res.status(400).json({
    error: 'validation',
    fields: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
  return null;
}

module.exports = { schemas, parse };
