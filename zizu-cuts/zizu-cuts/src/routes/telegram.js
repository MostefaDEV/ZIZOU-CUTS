'use strict';
const express = require('express');
const crypto = require('crypto');
const config = require('../config');
const telegram = require('../lib/telegram');
const bookings = require('../services/bookings');

const REPLIES = {
  accepted: '✅ Réservation acceptée',
  declined: '❌ Réservation refusée',
  already: 'Déjà traitée',
  unknown: 'Réservation introuvable',
  forbidden: 'Non autorisé',
};

/** Handles one Telegram update (from the webhook or from polling). */
async function handleUpdate(update) {
  const cq = update.callback_query;
  if (cq) {
    const chatId = String(cq.message?.chat?.id ?? '');
    if (chatId !== String(config.telegram.chatId)) {
      return telegram.answerCallback(cq.id, REPLIES.forbidden);
    }
    const m = /^([ad]):(\d+)$/.exec(cq.data || '');
    if (!m) return telegram.answerCallback(cq.id, REPLIES.unknown);
    try {
      const { changed, booking } = await bookings.decide(Number(m[2]), m[1] === 'a' ? 'accept' : 'decline', 'telegram');
      if (!changed) {
        await telegram.updateBookingMessage(booking).catch(() => {});
        return telegram.answerCallback(cq.id, `${REPLIES.already} (${booking.status})`);
      }
      return telegram.answerCallback(cq.id, REPLIES[booking.status]);
    } catch (err) {
      if (err.code === 'not_found') return telegram.answerCallback(cq.id, REPLIES.unknown);
      throw err;
    }
  }
  // "/id" or "/start" → reply with the chat ID (makes setup easy, see README).
  const msg = update.message;
  if (msg?.text && /^\/(start|id)\b/.test(msg.text)) {
    await telegram.sendText(msg.chat.id, `Chat ID: ${msg.chat.id}\n\nMettez ce nombre dans TELEGRAM_CHAT_ID.`);
  }
}

const router = express.Router();
router.post('/telegram/webhook/:secret', express.json({ limit: '1mb' }), async (req, res) => {
  const expected = config.telegram.webhookSecret;
  const ok = (v) => typeof v === 'string' && v.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected));
  if (!ok(req.params.secret) || !ok(req.get('x-telegram-bot-api-secret-token'))) return res.status(404).end();
  try {
    await handleUpdate(req.body || {});
  } catch (err) {
    console.error('[telegram] webhook update failed', err.message);
  }
  res.json({ ok: true }); // always 200 so Telegram doesn't retry forever
});

module.exports = { router, handleUpdate };
