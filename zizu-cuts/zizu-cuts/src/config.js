'use strict';
/** Runtime configuration from environment variables (secrets never live in code). */
const crypto = require('crypto');

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name) {
  const v = env[name];
  if (!v) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return v;
}

const config = {
  isProd,
  port: Number(env.PORT) || 3000,
  databaseUrl: required('DATABASE_URL'),
  databaseSsl: env.DATABASE_SSL === 'true',
  adminPassword: isProd ? required('ADMIN_PASSWORD') : env.ADMIN_PASSWORD || 'change-me',
  // Signs the admin session cookie. If missing, a random one is used (sessions end on restart).
  sessionSecret: env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  // Public address of the site: used for the QR code, Telegram links and the webhook.
  publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${Number(env.PORT) || 3000}`).replace(/\/+$/, ''),
  telegram: {
    token: env.TELEGRAM_BOT_TOKEN || '',
    chatId: env.TELEGRAM_CHAT_ID || '',
    // 'webhook' (production), 'polling' (local dev), or 'off'
    mode: env.TELEGRAM_MODE || (env.TELEGRAM_BOT_TOKEN ? (isProd ? 'webhook' : 'polling') : 'off'),
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET || '',
    apiBase: (env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, ''),
  },
  trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) : 1,
};

if (!config.telegram.webhookSecret) {
  // Derive a stable secret from the bot token so the webhook URL is unguessable.
  config.telegram.webhookSecret = crypto
    .createHash('sha256')
    .update(`webhook:${config.telegram.token}:${config.sessionSecret}`)
    .digest('hex')
    .slice(0, 40);
}

module.exports = config;
