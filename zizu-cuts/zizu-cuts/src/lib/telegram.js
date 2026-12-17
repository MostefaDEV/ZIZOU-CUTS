'use strict';
/**
 * Minimal Telegram Bot API client (no dependency). Sends Zizu a message with
 * Accept / Decline buttons for each new booking and edits it once decided.
 */
const config = require('../config');
const brand = require('../../config/brand');
const { formatPhone } = require('./phone');

// Receiving updates (webhook / polling) only needs the token, so "/id" works before TELEGRAM_CHAT_ID is set.
const canReceive = () => Boolean(config.telegram.token && config.telegram.mode !== 'off');
// Sending booking notifications also needs Zizu's chat ID.
const enabled = () => Boolean(canReceive() && config.telegram.chatId);

async function api(method, body) {
  const res = await fetch(`${config.telegram.apiBase}/bot${config.telegram.token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(method === 'getUpdates' ? 40_000 : 10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`telegram ${method}: ${data.description || res.status}`);
  return data.result;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function prettyWhen(b) {
  const d = new Date(`${b.date}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${b.date.slice(8, 10)}/${b.date.slice(5, 7)} à ${b.time}`;
}

const STATUS_LINE = {
  pending: '⏳ <b>En attente</b>',
  accepted: '✅ <b>Acceptée</b>',
  declined: '❌ <b>Refusée</b>',
  expired: '⌛ <b>Expirée</b> (pas de réponse avant l’heure)',
};

/** b: booking row joined with local date/time and the client's loyalty count. */
function bookingText(b) {
  const goal = brand.loyaltyGoal;
  const lines = [
    `💈 <b>Nouvelle réservation — ${esc(brand.name)}</b>`,
    '',
    `📅 ${esc(prettyWhen(b))}`,
    `👤 ${esc(b.name)}`,
    `📞 ${esc(formatPhone(b.phone))}`,
    `📸 <a href="https://instagram.com/${esc(b.instagram)}">@${esc(b.instagram)}</a>`,
    `🎟️ Carte fidélité : ${b.haircut_count ?? 0} / ${goal}${(b.haircut_count ?? 0) >= goal - 1 ? ' — 🎁 cadeau à offrir !' : ''}`,
    '',
    STATUS_LINE[b.status] || b.status,
  ];
  if (b.status !== 'pending' && b.decided_via === 'admin') lines.push('<i>(depuis l’espace admin)</i>');
  return lines.join('\n');
}

const keyboard = (id) => ({
  inline_keyboard: [
    [
      { text: '✅ Accepter', callback_data: `a:${id}` },
      { text: '❌ Refuser', callback_data: `d:${id}` },
    ],
  ],
});

async function sendBookingRequest(b) {
  if (!enabled()) return null;
  const msg = await api('sendMessage', {
    chat_id: config.telegram.chatId,
    text: bookingText(b),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: keyboard(b.id),
  });
  return msg.message_id;
}

/** Replace the buttons with the final status. */
async function updateBookingMessage(b) {
  if (!enabled() || !b.telegram_message_id) return;
  await api('editMessageText', {
    chat_id: config.telegram.chatId,
    message_id: Number(b.telegram_message_id),
    text: bookingText(b),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: b.status === 'pending' ? keyboard(b.id) : { inline_keyboard: [] },
  }).catch((err) => {
    if (!/message is not modified/.test(err.message)) throw err;
  });
}

async function answerCallback(id, text) {
  return api('answerCallbackQuery', { callback_query_id: id, text, show_alert: false });
}

async function setWebhook(url) {
  return api('setWebhook', {
    url,
    secret_token: config.telegram.webhookSecret,
    allowed_updates: ['callback_query', 'message'],
    drop_pending_updates: false,
  });
}

/** Long-polling loop for local development (no public URL needed). */
function startPolling(onUpdate) {
  let offset = 0;
  let stopped = false;
  (async () => {
    await api('deleteWebhook', {}).catch((e) => console.warn('[telegram] deleteWebhook', e.message));
    console.log('[telegram] polling for updates');
    while (!stopped) {
      try {
        const updates = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['callback_query', 'message'] });
        for (const u of updates) {
          offset = u.update_id + 1;
          await onUpdate(u).catch((e) => console.error('[telegram] update failed', e.message));
        }
      } catch (err) {
        if (!stopped) {
          console.warn('[telegram] polling error:', err.message);
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }
  })();
  return () => {
    stopped = true;
  };
}

async function sendText(chatId, text) {
  return api('sendMessage', { chat_id: chatId, text });
}

module.exports = { enabled, canReceive, api, sendBookingRequest, updateBookingMessage, answerCallback, setWebhook, startPolling, sendText, bookingText };
