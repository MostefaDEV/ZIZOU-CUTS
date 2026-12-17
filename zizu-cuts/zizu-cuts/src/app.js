'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const brand = require('../config/brand');
const config = require('./config');
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');
const telegramRoutes = require('./routes/telegram');
const { BookingError } = require('./services/bookings');

const PUBLIC = path.join(__dirname, '..', 'public');

/** Fill brand placeholders in the HTML pages once at startup (title, meta tags). */
function renderPage(file) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return fs
    .readFileSync(path.join(PUBLIC, file), 'utf8')
    .replaceAll('{{NAME}}', esc(brand.name))
    .replaceAll('{{TAGLINE}}', esc(brand.tagline[brand.defaultLanguage]))
    .replaceAll('{{LANG}}', brand.defaultLanguage)
    .replaceAll('{{URL}}', esc(config.publicUrl));
}

/** Brand colours → CSS custom properties, so colours live only in config/brand.js. */
function brandCss() {
  const kebab = (k) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
  const vars = Object.entries(brand.colors).map(([k, v]) => `  --${kebab(k)}: ${v};`).join('\n');
  return `:root {\n${vars}\n}\n`;
}

function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", 'https://fonts.googleapis.com', "'unsafe-inline'"],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          frameSrc: ['https://www.google.com', 'https://maps.google.com'],
          connectSrc: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: config.isProd ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(compression());
  app.use(cookieParser());

  // Telegram webhook (has its own body parser + secret check)
  app.use(telegramRoutes.router);

  app.use('/api', express.json({ limit: '50kb' }));
  app.use('/api', publicRoutes.router);
  app.use('/api/admin', adminRoutes);
  app.use(publicRoutes.images);

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  const pages = {
    index: renderPage('index.html'),
    booking: renderPage('booking.html'),
    admin: renderPage('admin.html'),
  };
  const sendPage = (name) => (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.type('html').send(pages[name]);
  };
  app.get('/', sendPage('index'));
  app.get('/b/:token', sendPage('booking'));
  app.get('/admin', sendPage('admin'));
  app.get('/brand.css', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.type('css').send(brandCss());
  });

  app.use(
    express.static(PUBLIC, {
      index: false,
      setHeaders: (res) => res.set('Cache-Control', 'no-cache'),
    })
  );

  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));
  app.use((req, res) => res.status(404).type('html').send(pages.index));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof BookingError) return res.status(err.status).json({ error: err.code });
    if (err instanceof multer.MulterError) {
      return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'file_too_large' : 'invalid_upload' });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
    console.error('[error]', req.method, req.path, err);
    res.status(500).json({ error: 'server_error' });
  });

  return app;
}

module.exports = { createApp };
