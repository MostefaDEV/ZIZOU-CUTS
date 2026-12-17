'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const brand = require('../../config/brand');
const { query } = require('../db/pool');
const { schemas, parse } = require('../lib/validate');
const { isValidDate } = require('../lib/time');
const settings = require('../services/settings');
const bookings = require('../services/bookings');
const loyalty = require('../services/loyalty');

const router = express.Router();

const limiter = (windowMin, max) =>
  rateLimit({
    windowMs: windowMin * 60_000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'rate_limited' },
  });

const bookingLimiter = limiter(15, 6); // 6 booking attempts / 15 min / IP
const lookupLimiter = limiter(15, 30);

const imageUrl = (id) => (id ? `/img/${id}` : null);

/** Everything the public page needs in one call. */
router.get('/site', async (req, res) => {
  const [s, services, products] = await Promise.all([settings.getSettings(), settings.listServices(), settings.listProducts()]);
  res.set('Cache-Control', 'no-cache');
  res.json({
    brand: {
      name: brand.name,
      barberName: brand.barberName,
      city: brand.city,
      tagline: brand.tagline,
      currency: brand.currency,
      loyaltyGoal: brand.loyaltyGoal,
      slotMinutes: brand.slotMinutes,
      defaultLanguage: brand.defaultLanguage,
      languages: brand.languages,
    },
    hours: s.hours,
    socials: s.socials,
    address: s.address,
    logo: imageUrl(s.logo?.imageId),
    services: services.map(({ id, name, price }) => ({ id, name, price })),
    products: products.map(({ id, name, description, image_id }) => ({ id, name, description, image: imageUrl(image_id) })),
  });
});

router.get('/days', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ days: await bookings.bookableDays() });
});

router.get('/slots', async (req, res) => {
  const date = String(req.query.date || '');
  if (!isValidDate(date)) return res.status(400).json({ error: 'invalid_date' });
  res.set('Cache-Control', 'no-store');
  res.json(await bookings.availability(date));
});

router.post('/bookings', bookingLimiter, async (req, res) => {
  const data = parse(schemas.booking, req.body, res);
  if (!data) return;
  if (data.website) return res.status(400).json({ error: 'validation' });
  const b = await bookings.createBooking(data);
  res.status(201).json({ token: b.token, status: b.status, date: b.date, time: b.time });
});

router.get('/bookings/:token', async (req, res) => {
  const token = String(req.params.token);
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return res.status(404).json({ error: 'not_found' });
  const b = await bookings.getByToken(token);
  if (!b) return res.status(404).json({ error: 'not_found' });
  res.set('Cache-Control', 'no-store');
  res.json({ status: b.status, date: b.date, time: b.time, name: b.name.split(' ')[0] });
});

router.post('/loyalty', lookupLimiter, async (req, res) => {
  const data = parse(schemas.lookup, req.body, res);
  if (!data) return;
  res.json(await loyalty.lookupByPhone(data.phone));
});

/** Serves uploaded images (logo, products). Ids are never reused, so cache hard. */
const images = express.Router();
images.get('/img/:id', async (req, res, next) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return next(); // static files such as /img/favicon.svg
  const id = Number(req.params.id);
  const { rows } = await query('SELECT mime, data FROM images WHERE id = $1', [id]);
  if (!rows.length) return res.status(404).end();
  res.set('Content-Type', rows[0].mime);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(rows[0].data);
});

module.exports = { router, images };
