'use strict';
/**
 * End-to-end tests: a real server process, a real Postgres database
 * (TEST_DATABASE_URL, wiped at start) and a fake Telegram Bot API that
 * records every call. Run with:  npm test
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Client } = require('pg');

const DB = process.env.TEST_DATABASE_URL || 'postgres://zizu:zizu@localhost:5432/zizu_test';
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const CHAT_ID = '424242';
const SECRET = 'test-webhook-secret-0123456789';
const PASSWORD = 'test-password-zizu';

let server;
let tg;
const tgCalls = [];
let msgId = 1000;
let ipCounter = 1;
let cookie = '';

// ---------- helpers ----------
const nextIp = () => `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

async function req(method, url, { body, ip, admin, csrf = true, headers = {} } = {}) {
  const h = { 'X-Forwarded-For': ip || nextIp(), ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (admin) h.Cookie = cookie;
  if (admin && csrf) h['X-Requested-With'] = 'zizu';
  const res = await fetch(BASE + url, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, body: json, text, res };
}

function algiersDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function algiersTime() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Algiers', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
}

let phoneSeq = 10000000;
const newPhone = () => `05${String(phoneSeq++).padStart(8, '0')}`;
const booking = (over = {}) => ({ date: algiersDate(2), time: '12:00', name: 'Test', familyName: 'Client', phone: newPhone(), ...over });

const tgFind = (method) => tgCalls.filter((c) => c.method === method);
const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  return fn();
};

function telegramUpdate(data, chatId = CHAT_ID) {
  return {
    update_id: Math.floor(Math.random() * 1e9),
    callback_query: { id: `cb${Math.random()}`, from: { id: Number(chatId) }, data, message: { message_id: 1, chat: { id: Number(chatId) } } },
  };
}
const postWebhook = (update, secret = SECRET) =>
  req('POST', `/telegram/webhook/${secret}`, { body: update, headers: { 'X-Telegram-Bot-Api-Secret-Token': secret } });

// ---------- setup ----------
before(async () => {
  const c = new Client({ connectionString: DB });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();

  tg = http.createServer((rq, rs) => {
    let raw = '';
    rq.on('data', (d) => (raw += d));
    rq.on('end', () => {
      const method = rq.url.split('/').pop();
      const body = raw ? JSON.parse(raw) : {};
      let result = true;
      if (method === 'sendMessage') result = { message_id: ++msgId, chat: { id: body.chat_id } };
      if (method === 'getUpdates') result = [];
      tgCalls.push({ method, body, result, token: rq.url.split('/')[1] });
      rs.setHeader('content-type', 'application/json');
      rs.end(JSON.stringify({ ok: true, result }));
    });
  });
  await new Promise((r) => tg.listen(0, '127.0.0.1', r));

  server = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(PORT),
      DATABASE_URL: DB,
      ADMIN_PASSWORD: PASSWORD,
      SESSION_SECRET: 'test-session-secret',
      TELEGRAM_BOT_TOKEN: '123:TESTTOKEN',
      TELEGRAM_CHAT_ID: CHAT_ID,
      TELEGRAM_MODE: 'webhook',
      TELEGRAM_WEBHOOK_SECRET: SECRET,
      TELEGRAM_API_BASE: `http://127.0.0.1:${tg.address().port}`,
      PUBLIC_URL: 'https://zizu.example.com',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  const ok = await waitFor(() => /listening/.test(log), 15000);
  if (!ok) throw new Error(`server did not start:\n${log}`);
});

after(async () => {
  server?.kill('SIGTERM');
  await new Promise((r) => tg?.close(r));
});

// ---------- tests ----------
test('startup registers the Telegram webhook with its secret', async () => {
  const call = await waitFor(() => tgFind('setWebhook')[0]);
  assert.ok(call, 'setWebhook called');
  assert.equal(call.body.url, `https://zizu.example.com/telegram/webhook/${SECRET}`);
  assert.equal(call.body.secret_token, SECRET);
});

test('public site data and pages', async () => {
  const site = await req('GET', '/api/site');
  assert.equal(site.status, 200);
  assert.equal(site.body.brand.name, 'Zizou Hairstyle');
  assert.equal(site.body.hours.length, 7);
  assert.ok(site.body.hours.every((h) => h.open === '12:00' && h.close === '21:00'));
  // Default: closed on Sunday (day 0), open the other six days.
  assert.deepEqual(site.body.hours.filter((h) => h.closed).map((h) => h.day), [0]);
  // The other tests book on fixed day offsets, so open every day for them.
  const allOpen = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, open: '12:00', close: '21:00', closed: false }));
  const c = new Client({ connectionString: DB });
  await c.connect();
  await c.query(`UPDATE settings SET value = $1 WHERE key = 'hours'`, [JSON.stringify(allOpen)]);
  await c.end();
  assert.ok((await req('GET', '/api/site')).body.hours.every((h) => !h.closed));
  assert.ok(site.body.services.length > 0);
  assert.ok(site.body.products.length > 0);
  // Default products come with their photo, served as a real JPEG.
  assert.ok(site.body.products.every((p) => /^\/img\/\d+/.test(p.image || '')), 'every default product has a photo');
  const photo = await fetch(BASE + site.body.products[0].image);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/jpeg');
  for (const p of ['/', '/admin', '/b/abcdefghijklmnopqrstuv']) {
    const r = await req('GET', p);
    assert.equal(r.status, 200, p);
    assert.match(r.text, /Zizou Hairstyle/);
  }
  const home = await req('GET', '/');
  assert.match(home.res.headers.get('content-security-policy'), /default-src 'self'/);
});

test('a day has 18 slots of 30 minutes, 12:00 → 20:30', async () => {
  const r = await req('GET', `/api/slots?date=${algiersDate(2)}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.slots.length, 18);
  assert.equal(r.body.slots[0].time, '12:00');
  assert.equal(r.body.slots[17].time, '20:30');
  assert.ok(r.body.slots.every((s) => s.state === 'free'));
  const days = await req('GET', '/api/days');
  assert.equal(days.body.days[0].date, algiersDate(0));
  assert.equal(days.body.days.length, 15);
});

test('booking input is validated', async () => {
  const cases = [
    [{ phone: '12345' }, 'phone'],
    [{ phone: '0450123456' }, 'phone'], // not a mobile
    [{ familyName: '  ' }, 'familyName'],
    [{ familyName: undefined }, 'familyName'],
    [{ name: '   ' }, 'name'],
    [{ time: '12:15' }, 'time'],
    [{ time: '25:00' }, 'time'],
    [{ date: '2026-02-31' }, 'date'],
  ];
  for (const [over, field] of cases) {
    const r = await req('POST', '/api/bookings', { body: booking(over) });
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.ok(r.body.fields.some((f) => f.path === field), `${field} flagged for ${JSON.stringify(over)}`);
  }
  assert.equal((await req('POST', '/api/bookings', { body: booking({ date: algiersDate(-1) }) })).body.error, 'date_out_of_range');
  assert.equal((await req('POST', '/api/bookings', { body: booking({ date: algiersDate(40) }) })).body.error, 'date_out_of_range');
  assert.equal((await req('POST', '/api/bookings', { body: booking({ time: '21:00' }) })).body.error, 'slot_not_offered');
  assert.equal((await req('POST', '/api/bookings', { body: booking({ website: 'spam' }) })).status, 400); // honeypot
  const bad = await fetch(`${BASE}/api/bookings`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': nextIp() }, body: '{oops' });
  assert.equal(bad.status, 400);
});

test('phone formats are normalised to the same loyalty card', async () => {
  const { normalizePhone } = require('../src/lib/phone');
  for (const p of ['0550123456', '0550 12 34 56', '+213550123456', '00213 550-12-34-56', '213550123456']) {
    assert.equal(normalizePhone(p), '+213550123456', p);
  }
  assert.equal(normalizePhone('+33612345678'), '+33612345678');
  assert.equal(normalizePhone('0212345678'), null);
});

let accepted; // shared with later tests

test('booking → pending → Telegram Accept → booked for everyone', async () => {
  const before = tgFind('sendMessage').length;
  const body = booking({ time: '14:00', name: 'Yacine', familyName: 'Benali' });
  const r = await req('POST', '/api/bookings', { body });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'pending');
  assert.match(r.body.token, /^[A-Za-z0-9_-]{24}$/);

  // Zizu gets a message with the client details and Accept / Decline buttons.
  const msg = await waitFor(() => tgFind('sendMessage')[before]);
  assert.equal(String(msg.body.chat_id), CHAT_ID);
  assert.match(msg.body.text, /Yacine Benali/);
  assert.doesNotMatch(msg.body.text, /instagram/i);
  assert.match(msg.body.text, /0\d{3} \d{2} \d{2} \d{2}/);
  assert.match(msg.body.text, /14:00/);
  const [accept, decline] = msg.body.reply_markup.inline_keyboard[0];
  assert.match(accept.callback_data, /^a:\d+$/);
  assert.match(decline.callback_data, /^d:\d+$/);

  // The slot is held while pending.
  let slots = (await req('GET', `/api/slots?date=${body.date}`)).body.slots;
  assert.equal(slots.find((s) => s.time === '14:00').state, 'taken');
  assert.equal((await req('GET', `/api/bookings/${r.body.token}`)).body.status, 'pending');

  // Nobody else can take it.
  const again = await req('POST', '/api/bookings', { body: booking({ time: '14:00' }) });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'slot_taken');

  // Zizu taps Accept.
  const edits = tgFind('editMessageText').length;
  const cb = await postWebhook(telegramUpdate(accept.callback_data));
  assert.equal(cb.status, 200);
  assert.equal((await req('GET', `/api/bookings/${r.body.token}`)).body.status, 'accepted');
  const answer = tgFind('answerCallbackQuery').at(-1);
  assert.match(answer.body.text, /accept/i);
  const edit = await waitFor(() => tgFind('editMessageText')[edits]);
  assert.equal(edit.body.message_id, msg.result.message_id);
  assert.deepEqual(edit.body.reply_markup.inline_keyboard, []); // buttons removed
  assert.match(edit.body.text, /Acceptée/);

  slots = (await req('GET', `/api/slots?date=${body.date}`)).body.slots;
  assert.equal(slots.find((s) => s.time === '14:00').state, 'taken');

  // A second tap does nothing.
  await postWebhook(telegramUpdate(decline.callback_data));
  assert.equal((await req('GET', `/api/bookings/${r.body.token}`)).body.status, 'accepted');
  assert.match(tgFind('answerCallbackQuery').at(-1).body.text, /Déjà/);
  accepted = { token: r.body.token, phone: body.phone, date: body.date, id: Number(accept.callback_data.slice(2)) };
});

test('Telegram Decline frees the slot again', async () => {
  const body = booking({ time: '15:00' });
  const r = await req('POST', '/api/bookings', { body });
  assert.equal(r.status, 201);
  const msg = await waitFor(() => tgFind('sendMessage').find((m) => /15:00/.test(m.body.text) && m.body.text.includes(body.name)));
  const decline = msg.body.reply_markup.inline_keyboard[0][1].callback_data;
  await postWebhook(telegramUpdate(decline));
  assert.equal((await req('GET', `/api/bookings/${r.body.token}`)).body.status, 'declined');
  const slots = (await req('GET', `/api/slots?date=${body.date}`)).body.slots;
  assert.equal(slots.find((s) => s.time === '15:00').state, 'free');
  const rebook = await req('POST', '/api/bookings', { body: booking({ time: '15:00' }) });
  assert.equal(rebook.status, 201);
});

test('Telegram webhook rejects wrong secret and foreign chats', async () => {
  const r = await req('POST', '/api/bookings', { body: booking({ time: '16:00' }) });
  const id = (await waitFor(() => tgFind('sendMessage').find((m) => /16:00/.test(m.body.text)))).body.reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal((await postWebhook(telegramUpdate(id), 'wrong-secret-wrong-secret-12345')).status, 404);
  const noHeader = await req('POST', `/telegram/webhook/${SECRET}`, { body: telegramUpdate(id) });
  assert.equal(noHeader.status, 404);
  await postWebhook(telegramUpdate(id, '999999'));
  assert.match(tgFind('answerCallbackQuery').at(-1).body.text, /autoris/);
  assert.equal((await req('GET', `/api/bookings/${r.body.token}`)).body.status, 'pending');
});

test('two people pressing Confirm at the same moment: exactly one wins', async () => {
  const date = algiersDate(3);
  const attempts = await Promise.all(
    Array.from({ length: 12 }, (_, i) => req('POST', '/api/bookings', { body: booking({ date, time: '17:30', name: `Racer ${i}` }) }))
  );
  const wins = attempts.filter((a) => a.status === 201);
  const losses = attempts.filter((a) => a.status === 409);
  assert.equal(wins.length, 1, 'one booking created');
  assert.equal(losses.length, 11);
  assert.ok(losses.every((l) => l.body.error === 'slot_taken'));
  const c = new Client({ connectionString: DB });
  await c.connect();
  const { rows } = await c.query(
    "SELECT count(*)::int n FROM bookings WHERE starts_at = (($1::date + '17:30'::time) AT TIME ZONE 'Africa/Algiers')",
    [date]
  );
  await c.end();
  assert.equal(rows[0].n, 1);
});

test('past times are blocked and stale pending requests expire', async () => {
  const today = algiersDate(0);
  if (algiersTime() >= '12:15') {
    const r = await req('POST', '/api/bookings', { body: booking({ date: today, time: '12:00' }) });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'slot_in_past');
    const slots = (await req('GET', `/api/slots?date=${today}`)).body.slots;
    assert.equal(slots[0].state, 'past');
  }
  // A pending request whose time has passed becomes "expired".
  const c = new Client({ connectionString: DB });
  await c.connect();
  const { rows: [cl] } = await c.query("INSERT INTO clients (phone, name) VALUES ('+213699999999', 'Old') RETURNING id");
  await c.query(
    `INSERT INTO bookings (token, client_id, name, instagram, phone, starts_at, telegram_message_id)
     VALUES ('expiredtokenexpiredtoken', $1, 'Old', 'old', '+213699999999', now() - interval '1 hour', 77)`,
    [cl.id]
  );
  await c.end();
  const s = await req('GET', '/api/bookings/expiredtokenexpiredtoken');
  assert.equal(s.body.status, 'expired');
  assert.ok(tgFind('editMessageText').some((e) => e.body.message_id === 77 && /Expirée/.test(e.body.text)));
});

test('one phone can hold at most 2 upcoming requests', async () => {
  const phone = newPhone();
  assert.equal((await req('POST', '/api/bookings', { body: booking({ phone, time: '18:00' }) })).status, 201);
  assert.equal((await req('POST', '/api/bookings', { body: booking({ phone, time: '18:30' }) })).status, 201);
  const third = await req('POST', '/api/bookings', { body: booking({ phone, time: '19:00' }) });
  assert.equal(third.status, 409);
  assert.equal(third.body.error, 'too_many_bookings');
});

test('booking form is rate limited per IP', async () => {
  const ip = '203.0.113.9';
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await req('POST', '/api/bookings', { ip, body: booking({ phone: 'bad' }) })).status);
  assert.deepEqual(codes.slice(0, 6), [400, 400, 400, 400, 400, 400]);
  assert.equal(codes[6], 429);
});

test('admin routes are protected', async () => {
  assert.equal((await req('GET', '/api/admin/bookings')).status, 401);
  assert.equal((await req('GET', '/api/admin/clients')).status, 401);
  assert.equal((await req('GET', '/api/admin/qr.png')).status, 401);
  assert.equal((await req('POST', '/api/admin/login', { body: { password: 'nope' } })).status, 401);
  const r = await req('POST', '/api/admin/login', { body: { password: PASSWORD } });
  assert.equal(r.status, 200);
  const set = r.res.headers.get('set-cookie');
  assert.match(set, /HttpOnly/i);
  assert.match(set, /SameSite=Strict/i);
  cookie = set.split(';')[0];
  assert.equal((await req('GET', '/api/admin/me', { admin: true })).body.authed, true);
  // Forged cookie
  assert.equal((await req('GET', '/api/admin/bookings', { headers: { Cookie: `${cookie.slice(0, -3)}abc` } })).status, 401);
  // Writes need the anti-CSRF header
  assert.equal((await req('POST', `/api/admin/bookings/${accepted.id}/decline`, { admin: true, csrf: false })).status, 403);
});

test('admin schedule: list, accept and decline', async () => {
  const list = await req('GET', '/api/admin/bookings', { admin: true });
  assert.equal(list.status, 200);
  const statuses = new Set(list.body.bookings.map((b) => b.status));
  assert.ok(statuses.has('pending') && statuses.has('accepted') && statuses.has('declined'));

  const pending = list.body.bookings.find((b) => b.status === 'pending');
  const edits = tgFind('editMessageText').length;
  const acc = await req('POST', `/api/admin/bookings/${pending.id}/accept`, { admin: true });
  assert.equal(acc.body.status, 'accepted');
  // The Telegram message is updated too.
  assert.ok(await waitFor(() => tgFind('editMessageText').length > edits));
  assert.equal((await req('POST', `/api/admin/bookings/${pending.id}/accept`, { admin: true })).status, 409);

  // Cancelling an accepted booking frees the slot.
  const cancel = await req('POST', `/api/admin/bookings/${pending.id}/decline`, { admin: true });
  assert.equal(cancel.body.status, 'declined');
  const slots = (await req('GET', `/api/slots?date=${pending.date}`)).body.slots;
  assert.equal(slots.find((s) => s.time === pending.time).state, 'free');
});

test('loyalty card: only admin adds, gift at the 10th, reset after gift', async () => {
  // Client card from the accepted booking
  const pub = await req('POST', '/api/loyalty', { body: { phone: accepted.phone } });
  assert.deepEqual(pub.body, { found: true, count: 0, goal: 10, giftDue: false, gifts: 0 });
  assert.equal((await req('POST', '/api/loyalty', { body: { phone: '0551000000' } })).body.found, false);
  assert.equal((await req('POST', '/api/loyalty', { body: { phone: 'x' } })).status, 400);

  // Clients cannot add haircuts: there is no public route, and admin routes need the cookie.
  assert.equal((await req('POST', `/api/admin/bookings/${accepted.id}/done`)).status, 401);

  // "Haircut done" from the schedule logs +1 once.
  const done = await req('POST', `/api/admin/bookings/${accepted.id}/done`, { admin: true });
  assert.equal(done.body.count, 1);
  assert.equal((await req('POST', `/api/admin/bookings/${accepted.id}/done`, { admin: true })).body.error, 'already_logged');

  // Search by phone and by name
  const byPhone = await req('GET', `/api/admin/clients?q=${accepted.phone.slice(-6)}`, { admin: true });
  assert.equal(byPhone.body.clients.length, 1);
  const client = byPhone.body.clients[0];
  assert.equal((await req('GET', '/api/admin/clients?q=yacine', { admin: true })).body.clients[0].id, client.id);

  // +1 up to 9 → gift flag
  let r;
  for (let i = 2; i <= 9; i++) r = await req('POST', `/api/admin/clients/${client.id}/haircut`, { admin: true });
  assert.deepEqual(r.body, { count: 9, goal: 10, giftDue: true });
  const flagged = (await req('GET', '/api/admin/clients', { admin: true })).body.clients[0];
  assert.equal(flagged.id, client.id, 'gift-due clients are listed first');
  assert.equal(flagged.gift_due, true);
  assert.deepEqual((await req('POST', '/api/loyalty', { body: { phone: accepted.phone } })).body, { found: true, count: 9, goal: 10, giftDue: true, gifts: 0 });

  // No 10th stamp: the gift must be given.
  assert.equal((await req('POST', `/api/admin/clients/${client.id}/haircut`, { admin: true })).body.error, 'gift_due');
  // Telegram shows the gift flag on a new booking from this client.
  await req('POST', '/api/bookings', { body: booking({ phone: accepted.phone, time: '20:00', date: algiersDate(4) }) });
  assert.match((await waitFor(() => tgFind('sendMessage').find((m) => /9 \/ 10/.test(m.body.text)))).body.text, /cadeau/);

  // Give the gift → reset to 0, saved in history.
  assert.equal((await req('POST', `/api/admin/clients/${client.id}/gift`, { admin: true, body: { gift: '' } })).status, 400);
  const g = await req('POST', `/api/admin/clients/${client.id}/gift`, { admin: true, body: { gift: 'Créatine' } });
  assert.deepEqual(g.body, { count: 0, goal: 10, giftDue: false });
  assert.equal((await req('POST', `/api/admin/clients/${client.id}/gift`, { admin: true, body: { gift: 'Again' } })).body.error, 'gift_not_due');
  const detail = await req('GET', `/api/admin/clients/${client.id}`, { admin: true });
  assert.equal(detail.body.client.haircut_count, 0);
  assert.equal(detail.body.history[0].type, 'gift');
  assert.equal(detail.body.history[0].gift, 'Créatine');
  assert.equal(detail.body.history.filter((e) => e.type === 'haircut').length, 9);
  assert.deepEqual((await req('POST', '/api/loyalty', { body: { phone: accepted.phone } })).body, { found: true, count: 0, goal: 10, giftDue: false, gifts: 1 });

  // Undo a mistaken +1
  await req('POST', `/api/admin/clients/${client.id}/haircut`, { admin: true });
  assert.equal((await req('POST', `/api/admin/clients/${client.id}/undo`, { admin: true })).body.count, 0);
  assert.equal((await req('POST', `/api/admin/clients/${client.id}/undo`, { admin: true })).body.error, 'nothing_to_undo');
});

test('walk-in clients can be added by phone', async () => {
  const r = await req('POST', '/api/admin/clients', { admin: true, body: { name: 'Walk', familyName: 'In', phone: '0770 11 22 33' } });
  assert.equal(r.status, 201);
  assert.equal((await req('POST', '/api/admin/clients', { admin: true, body: { name: 'Dup', phone: '+213770112233' } })).body.error, 'phone_exists');
});

test('admin edits hours, prices, products, socials, address', async () => {
  const day = new Date(`${algiersDate(5)}T12:00:00Z`).getUTCDay();
  const hours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, open: '12:00', close: '21:00', closed: d === day }));
  hours[(day + 1) % 7] = { day: (day + 1) % 7, open: '10:00', close: '13:00', closed: false };
  assert.equal((await req('PUT', '/api/admin/settings/hours', { admin: true, body: hours })).status, 200);
  assert.equal((await req('GET', `/api/slots?date=${algiersDate(5)}`)).body.closed, true);
  assert.equal((await req('POST', '/api/bookings', { body: booking({ date: algiersDate(5) }) })).body.error, 'slot_not_offered');
  assert.deepEqual((await req('GET', `/api/slots?date=${algiersDate(6)}`)).body.slots.map((s) => s.time), ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30']);
  // invalid hours
  const bad = hours.map((h) => ({ ...h, open: '22:00' }));
  assert.equal((await req('PUT', '/api/admin/settings/hours', { admin: true, body: bad })).status, 400);
  assert.equal((await req('PUT', '/api/admin/settings/hours', { admin: true, body: hours.slice(1) })).status, 400);
  // restore
  await req('PUT', '/api/admin/settings/hours', { admin: true, body: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, open: '12:00', close: '21:00', closed: false })) });

  const svc = await req('POST', '/api/admin/services', { admin: true, body: { name: { fr: 'Soin visage', en: 'Face care', ar: 'عناية بالوجه' }, price: 700 } });
  assert.equal(svc.status, 201);
  assert.ok((await req('GET', '/api/site')).body.services.some((s) => s.name.fr === 'Soin visage' && s.price === 700));
  await req('PUT', `/api/admin/services/${svc.body.id}`, { admin: true, body: { name: { fr: 'Soin visage' }, price: 750, active: false } });
  assert.ok(!(await req('GET', '/api/site')).body.services.some((s) => s.name.fr === 'Soin visage'));
  assert.equal((await req('POST', '/api/admin/services', { admin: true, body: { name: { fr: '' }, price: -1 } })).status, 400);
  await req('DELETE', `/api/admin/services/${svc.body.id}`, { admin: true });

  const prod = await req('POST', '/api/admin/products', { admin: true, body: { name: 'Pomade <b>', description: { fr: 'Brillance' } } });
  assert.equal(prod.status, 201);
  assert.equal(prod.body.name, 'Pomade b', 'angle brackets stripped');

  assert.equal((await req('PUT', '/api/admin/settings/socials', { admin: true, body: { instagram: 'javascript:alert(1)', tiktok: '', facebook: '', whatsapp: '' } })).status, 400);
  assert.equal((await req('PUT', '/api/admin/settings/socials', { admin: true, body: { instagram: 'https://instagram.com/zizu', tiktok: '', facebook: '', whatsapp: '213550000001' } })).status, 200);
  assert.equal((await req('GET', '/api/site')).body.socials.whatsapp, '213550000001');
  assert.equal((await req('PUT', '/api/admin/settings/address', { admin: true, body: { line: '5 Rue de la Révolution, Annaba', mapQuery: 'Cours de la Révolution Annaba' } })).status, 200);
  assert.equal((await req('GET', '/api/site')).body.address.line, '5 Rue de la Révolution, Annaba');

  // Image upload: real PNG accepted, fake rejected.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const upload = async (url, buf, type) => {
    const fd = new FormData();
    fd.append('image', new Blob([buf], { type }), 'x.png');
    const res = await fetch(BASE + url, { method: 'POST', headers: { Cookie: cookie, 'X-Requested-With': 'zizu', 'X-Forwarded-For': nextIp() }, body: fd });
    return { status: res.status, body: await res.json() };
  };
  assert.equal((await upload(`/api/admin/products/${prod.body.id}/image`, Buffer.from('<svg onload=alert(1)>hello world'), 'image/png')).body.error, 'invalid_image');
  const ok = await upload(`/api/admin/products/${prod.body.id}/image`, png, 'image/png');
  assert.equal(ok.status, 200);
  const img = await fetch(BASE + ok.body.image);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const logo = await upload('/api/admin/logo', png, 'image/png');
  assert.equal(logo.status, 200);
  assert.equal((await req('GET', '/api/site')).body.logo, logo.body.logo);
});

test('QR code downloads (PNG and SVG) point to the public site', async () => {
  const png = await fetch(`${BASE}/api/admin/qr.png?download=1`, { headers: { Cookie: cookie } });
  assert.equal(png.status, 200);
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.match(png.headers.get('content-disposition'), /zizou-hairstyle-qr\.png/);
  const buf = Buffer.from(await png.arrayBuffer());
  assert.equal(buf.subarray(1, 4).toString(), 'PNG');
  const svg = await fetch(`${BASE}/api/admin/qr.svg?download=1`, { headers: { Cookie: cookie } });
  assert.match(svg.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(await svg.text(), /^<svg/);
});

test('/id in Telegram replies with the chat ID (setup helper)', async () => {
  await postWebhook({ update_id: 1, message: { message_id: 5, text: '/id', chat: { id: 555 } } });
  const m = await waitFor(() => tgFind('sendMessage').find((x) => x.body.chat_id === 555));
  assert.match(m.body.text, /555/);
});

test('logout clears the session cookie', async () => {
  const r = await req('POST', '/api/admin/logout', { admin: true });
  assert.match(r.res.headers.get('set-cookie'), /zz_admin=;.*Expires=Thu, 01 Jan 1970/i);
});
