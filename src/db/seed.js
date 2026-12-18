'use strict';
const fs = require('fs');
const path = require('path');
const brand = require('../../config/brand');
const { pool, tx } = require('./pool');

const PHOTO_DIR = path.join(__dirname, 'default-photos');
const PHOTO_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

/** Insert the brand defaults into an empty database. Never overwrites Zizu's edits. */
async function seed() {
  await tx(async (c) => {
    const defaults = {
      hours: brand.defaults.hours,
      socials: brand.defaults.socials,
      address: brand.defaults.address,
      logo: { imageId: null },
    };
    for (const [key, value] of Object.entries(defaults)) {
      await c.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(value)]);
    }
    const { rows: s } = await c.query('SELECT 1 FROM services LIMIT 1');
    if (!s.length) {
      for (const [i, svc] of brand.defaults.services.entries()) {
        await c.query('INSERT INTO services (name, price, sort_order) VALUES ($1, $2, $3)', [JSON.stringify(svc.name), svc.price, i]);
      }
    }
    const { rows: p } = await c.query('SELECT 1 FROM products LIMIT 1');
    if (!p.length) {
      for (const [i, prod] of brand.defaults.products.entries()) {
        await c.query('INSERT INTO products (name, description, sort_order) VALUES ($1, $2, $3)', [prod.name, JSON.stringify(prod.description), i]);
      }
    }
    await attachDefaultPhotos(c);
  });
}

/**
 * Give the default products their photo, once. Only products that still have
 * their default name and no photo get one, so Zizou's own products and photos
 * are never touched, and a photo he removes is not put back.
 */
async function attachDefaultPhotos(c) {
  const flag = 'default_product_photos_v1';
  const { rows: done } = await c.query('SELECT 1 FROM settings WHERE key = $1', [flag]);
  if (done.length) return;
  for (const prod of brand.defaults.products) {
    if (!prod.photo) continue;
    const file = path.join(PHOTO_DIR, prod.photo);
    const mime = PHOTO_MIME[path.extname(file).toLowerCase()];
    if (!mime || !fs.existsSync(file)) continue;
    const { rows: targets } = await c.query('SELECT id FROM products WHERE name = $1 AND image_id IS NULL', [prod.name]);
    for (const { id } of targets) {
      const { rows: [img] } = await c.query('INSERT INTO images (mime, data) VALUES ($1, $2) RETURNING id', [mime, fs.readFileSync(file)]);
      await c.query('UPDATE products SET image_id = $1 WHERE id = $2', [img.id, id]);
    }
  }
  await c.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [flag, 'true']);
}

module.exports = { seed };

if (require.main === module) {
  require('./migrate')
    .migrate()
    .then(seed)
    .then(() => pool.end())
    .then(() => console.log('[db] seeded'))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
