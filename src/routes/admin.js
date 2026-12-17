'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const QRCode = require('qrcode');
const brand = require('../../config/brand');
const config = require('../config');
const auth = require('../lib/auth');
const { query, tx } = require('../db/pool');
const { schemas, parse } = require('../lib/validate');
const { isValidDate, todayLocal, addDays } = require('../lib/time');
const { sniffImage, upload } = require('../lib/images');
const settings = require('../services/settings');
const bookings = require('../services/bookings');
const loyalty = require('../services/loyalty');

const router = express.Router();

// ---- session -------------------------------------------------------------
const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'rate_limited' },
});

router.post('/login', loginLimiter, (req, res) => {
  const data = parse(schemas.login, req.body, res);
  if (!data) return;
  if (!auth.checkPassword(data.password)) return res.status(401).json({ error: 'wrong_password' });
  auth.issue(res);
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  auth.clear(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => res.json({ authed: auth.isAuthed(req) }));

// Everything below requires the admin cookie.
router.use(auth.requireAdmin);

const id = (req, res) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) {
    res.status(404).json({ error: 'not_found' });
    return null;
  }
  return n;
};

// ---- bookings ------------------------------------------------------------
router.get('/bookings', async (req, res) => {
  const today = todayLocal();
  const from = isValidDate(String(req.query.from)) ? String(req.query.from) : today;
  const to = isValidDate(String(req.query.to)) ? String(req.query.to) : addDays(today, brand.bookingDaysAhead);
  if (to < from || addDays(from, 62) < to) return res.status(400).json({ error: 'invalid_range' });
  const rows = await bookings.listRange(from, to);
  res.json({
    today,
    bookings: rows.map((b) => ({
      id: b.id, date: b.date, time: b.time, status: b.status, name: b.name, family_name: b.family_name, phone: b.phone,
      instagram: b.instagram, client_id: b.client_id, haircut_count: b.haircut_count,
      gift_due: b.haircut_count >= loyalty.GOAL - 1, haircut_logged: b.haircut_logged,
      decided_via: b.decided_via, created_at: b.created_at,
    })),
  });
});

router.post('/bookings/:id/:action', async (req, res) => {
  const bid = id(req, res);
  if (!bid) return;
  const { action } = req.params;
  if (action === 'accept' || action === 'decline') {
    const r = await bookings.decide(bid, action, 'admin');
    if (!r.changed) return res.status(409).json({ error: 'not_changed', status: r.booking.status });
    return res.json({ status: r.booking.status });
  }
  if (action === 'done') {
    const b = await bookings.getById(bid);
    if (!b) return res.status(404).json({ error: 'not_found' });
    return res.json(await loyalty.addHaircut(b.client_id, b.id));
  }
  res.status(404).json({ error: 'not_found' });
});

// ---- clients & loyalty ---------------------------------------------------
router.get('/clients', async (req, res) => {
  res.json({ clients: await loyalty.listClients(String(req.query.q || '')) });
});

router.post('/clients', async (req, res) => {
  const data = parse(schemas.newClient, req.body, res);
  if (!data) return;
  res.status(201).json(await loyalty.createClient(data));
});

router.get('/clients/:id', async (req, res) => {
  const cid = id(req, res);
  if (cid) res.json(await loyalty.clientDetail(cid));
});

router.post('/clients/:id/haircut', async (req, res) => {
  const cid = id(req, res);
  if (cid) res.json(await loyalty.addHaircut(cid));
});

router.post('/clients/:id/undo', async (req, res) => {
  const cid = id(req, res);
  if (cid) res.json(await loyalty.undoHaircut(cid));
});

router.post('/clients/:id/gift', async (req, res) => {
  const cid = id(req, res);
  if (!cid) return;
  const data = parse(schemas.gift, req.body, res);
  if (data) res.json(await loyalty.giveGift(cid, data.gift));
});

// ---- site settings -------------------------------------------------------
router.get('/settings', async (req, res) => {
  const [s, services, products] = await Promise.all([
    settings.getSettings(),
    settings.listServices({ includeInactive: true }),
    settings.listProducts({ includeInactive: true }),
  ]);
  res.json({
    ...s,
    logo: s.logo?.imageId ? `/img/${s.logo.imageId}` : null,
    services,
    products: products.map((p) => ({ ...p, image: p.image_id ? `/img/${p.image_id}` : null })),
    giftSuggestions: brand.giftSuggestions,
    publicUrl: config.publicUrl,
  });
});

for (const key of ['hours', 'socials', 'address']) {
  router.put(`/settings/${key}`, async (req, res) => {
    const data = parse(schemas[key], req.body, res);
    if (!data) return;
    if (key === 'hours') data.sort((a, b) => a.day - b.day);
    await settings.setSetting(key, data);
    res.json(data);
  });
}

// services (price list)
router.post('/services', async (req, res) => {
  const d = parse(schemas.service, req.body, res);
  if (!d) return;
  const { rows } = await query('INSERT INTO services (name, price, sort_order, active) VALUES ($1, $2, $3, $4) RETURNING *', [
    JSON.stringify(d.name), d.price, d.sort_order, d.active,
  ]);
  res.status(201).json(rows[0]);
});

router.put('/services/:id', async (req, res) => {
  const sid = id(req, res);
  if (!sid) return;
  const d = parse(schemas.service, req.body, res);
  if (!d) return;
  const { rows } = await query('UPDATE services SET name = $2, price = $3, sort_order = $4, active = $5 WHERE id = $1 RETURNING *', [
    sid, JSON.stringify(d.name), d.price, d.sort_order, d.active,
  ]);
  if (!rows.length) return res.status(404).json({ error: 'not_found' });
  res.json(rows[0]);
});

router.delete('/services/:id', async (req, res) => {
  const sid = id(req, res);
  if (!sid) return;
  await query('DELETE FROM services WHERE id = $1', [sid]);
  res.json({ ok: true });
});

// products
router.post('/products', async (req, res) => {
  const d = parse(schemas.product, req.body, res);
  if (!d) return;
  const { rows } = await query('INSERT INTO products (name, description, sort_order, active) VALUES ($1, $2, $3, $4) RETURNING *', [
    d.name, JSON.stringify(d.description), d.sort_order, d.active,
  ]);
  res.status(201).json(rows[0]);
});

router.put('/products/:id', async (req, res) => {
  const pid = id(req, res);
  if (!pid) return;
  const d = parse(schemas.product, req.body, res);
  if (!d) return;
  const { rows } = await query(
    'UPDATE products SET name = $2, description = $3, sort_order = $4, active = $5 WHERE id = $1 RETURNING *',
    [pid, d.name, JSON.stringify(d.description), d.sort_order, d.active]
  );
  if (!rows.length) return res.status(404).json({ error: 'not_found' });
  res.json(rows[0]);
});

router.delete('/products/:id', async (req, res) => {
  const pid = id(req, res);
  if (!pid) return;
  await tx(async (c) => {
    const { rows } = await c.query('DELETE FROM products WHERE id = $1 RETURNING image_id', [pid]);
    if (rows[0]?.image_id) await c.query('DELETE FROM images WHERE id = $1', [rows[0].image_id]);
  });
  res.json({ ok: true });
});

/** Store an uploaded image after checking its real type. */
async function saveImage(c, file) {
  const mime = sniffImage(file?.buffer);
  if (!mime) return null;
  const { rows } = await c.query('INSERT INTO images (mime, data) VALUES ($1, $2) RETURNING id', [mime, file.buffer]);
  return rows[0].id;
}

router.post('/products/:id/image', upload.single('image'), async (req, res) => {
  const pid = id(req, res);
  if (!pid) return;
  const result = await tx(async (c) => {
    const { rows } = await c.query('SELECT image_id FROM products WHERE id = $1 FOR UPDATE', [pid]);
    if (!rows.length) return { status: 404, body: { error: 'not_found' } };
    const imageId = await saveImage(c, req.file);
    if (!imageId) return { status: 400, body: { error: 'invalid_image' } };
    await c.query('UPDATE products SET image_id = $2 WHERE id = $1', [pid, imageId]);
    if (rows[0].image_id) await c.query('DELETE FROM images WHERE id = $1', [rows[0].image_id]);
    return { status: 200, body: { image: `/img/${imageId}` } };
  });
  res.status(result.status).json(result.body);
});

router.post('/logo', upload.single('image'), async (req, res) => {
  const result = await tx(async (c) => {
    const imageId = await saveImage(c, req.file);
    if (!imageId) return { status: 400, body: { error: 'invalid_image' } };
    const { rows } = await c.query("SELECT value FROM settings WHERE key = 'logo' FOR UPDATE");
    const old = rows[0]?.value?.imageId;
    await settings.setSetting('logo', { imageId }, c);
    if (old) await c.query('DELETE FROM images WHERE id = $1', [old]);
    return { status: 200, body: { logo: `/img/${imageId}` } };
  });
  res.status(result.status).json(result.body);
});

router.delete('/logo', async (req, res) => {
  await tx(async (c) => {
    const { rows } = await c.query("SELECT value FROM settings WHERE key = 'logo' FOR UPDATE");
    const old = rows[0]?.value?.imageId;
    await settings.setSetting('logo', { imageId: null }, c);
    if (old) await c.query('DELETE FROM images WHERE id = $1', [old]);
  });
  res.json({ logo: null });
});

// ---- QR code -------------------------------------------------------------
const qrTarget = () => `${config.publicUrl}/?src=qr`;
const fileBase = () => brand.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';

router.get('/qr.png', async (req, res) => {
  const buf = await QRCode.toBuffer(qrTarget(), { type: 'png', width: 1200, margin: 2, errorCorrectionLevel: 'H' });
  res.set('Content-Type', 'image/png');
  if (req.query.download) res.attachment(`${fileBase()}-qr.png`);
  res.send(buf);
});

router.get('/qr.svg', async (req, res) => {
  const svg = await QRCode.toString(qrTarget(), { type: 'svg', margin: 2, errorCorrectionLevel: 'H' });
  res.set('Content-Type', 'image/svg+xml');
  if (req.query.download) res.attachment(`${fileBase()}-qr.svg`);
  res.send(svg);
});

module.exports = router;
