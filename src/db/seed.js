'use strict';
const brand = require('../../config/brand');
const { pool, tx } = require('./pool');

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
  });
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
