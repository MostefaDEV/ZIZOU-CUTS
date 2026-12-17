'use strict';
const config = require('./config');
const { pool } = require('./db/pool');
const { migrate } = require('./db/migrate');
const { seed } = require('./db/seed');
const { createApp } = require('./app');
const telegram = require('./lib/telegram');
const { handleUpdate } = require('./routes/telegram');
const bookings = require('./services/bookings');

async function main() {
  await migrate();
  await seed();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[http] listening on :${config.port} — public URL ${config.publicUrl}`);
  });

  let stopPolling = null;
  if (telegram.canReceive() && !telegram.enabled()) {
    console.warn('[telegram] TELEGRAM_CHAT_ID is not set: send /id to your bot to get it');
  }
  if (!telegram.canReceive()) {
    console.warn('[telegram] disabled: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to get booking notifications');
  } else if (config.telegram.mode === 'webhook') {
    const url = `${config.publicUrl}/telegram/webhook/${config.telegram.webhookSecret}`;
    telegram
      .setWebhook(url)
      .then(() => console.log('[telegram] webhook set'))
      .catch((err) => console.error('[telegram] setWebhook failed:', err.message));
  } else if (config.telegram.mode === 'polling') {
    stopPolling = telegram.startPolling(handleUpdate);
  }

  // Pending requests whose time has passed are marked "expired" every minute.
  const timer = setInterval(() => bookings.expirePast().catch((e) => console.error('[expire]', e.message)), 60_000);

  const shutdown = () => {
    clearInterval(timer);
    if (stopPolling) stopPolling();
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
