# Zizou Hairstyle: booking site for a barber in Annaba

Clients scan the QR code in the shop (or tap the link in Instagram), pick a day and a 30-minute slot, and send a request. Zizu gets it on Telegram with **Accept** and **Decline** buttons, and the client follows the answer on a status page. The site also has a 10-haircut loyalty card tied to the phone number, plus an admin side where Zizu runs everything.

- **Stack:** Node.js 22 + Express, PostgreSQL, Telegram Bot API. The frontend is plain HTML/CSS/JS with no build step.
- **Languages:** French (default), Arabic (right to left), English.
- **Time zone:** every slot is in `Africa/Algiers`.

---

## Contents

1. [What's inside](#whats-inside)
2. [Change the name, colours and defaults](#change-the-name-colours-and-defaults)
3. [Create the Telegram bot (BotFather)](#create-the-telegram-bot-botfather)
4. [Get Zizu's chat ID](#get-zizus-chat-id)
5. [Run it locally](#run-it-locally)
6. [Deploy on Render](#deploy-on-render)
7. [Before going live](#before-going-live)
8. [Environment variables](#environment-variables)
9. [How the booking rules are enforced](#how-the-booking-rules-are-enforced)
10. [Tests](#tests)

---

## What's inside

| Page | URL | What it does |
|---|---|---|
| Public site | `/` | Hero, social links, opening hours, prices, booking, loyalty card lookup, products, map |
| Booking status | `/b/<token>` | Pending / confirmed / declined / expired. Updates itself; the link stays valid |
| Admin | `/admin` | Password login. Tabs: **Planning**, **Clients**, **Site**, **QR code** |

**Admin side (Zizu only)**
- **Planning:** today and the next 14 days. Accept or decline pending requests, cancel a confirmed booking (the slot becomes free again), and tap **Haircut done · +1** after the cut.
- **Clients:** search by first name, family name or phone, see each card (x / 10) and history, add a walk-in client, use **+1 haircut** or undo the last +1. Clients with 9 haircuts are flagged **Gift due** and listed first. Zizu then picks the gift (free haircut, protein, creatine, or anything typed in), taps **Give the gift**, and the card goes back to 0. The gift stays in the client's history.
- **Site:** opening hours per day, price list (in 3 languages), products (photo, name, description), social links, address and map, and the logo.
- **QR code:** preview, plus PNG (1200 px) and SVG downloads. The code points to `PUBLIC_URL/?src=qr`.

**Folder structure**

```
config/brand.js          ← name, tagline, colours, rules, first-run defaults
src/
  server.js              ← starts everything (migrations + seed run automatically)
  app.js                 ← Express app, security headers, pages
  config.js              ← environment variables
  db/                    ← pool, migrate, seed, migrations/*.sql
  lib/                   ← time zone, phone numbers, validation, auth, Telegram, images
  services/              ← bookings, loyalty, settings
  routes/                ← public API, admin API, Telegram webhook
public/                  ← index.html, booking.html, admin.html, css/, js/ (i18n.js = translations)
test/e2e.test.js         ← end-to-end tests (real Postgres + fake Telegram)
render.yaml              ← Render Blueprint
```

**Database tables:** `settings`, `services`, `products`, `images`, `clients`, `bookings`, `loyalty_events`, `schema_migrations`.

---

## Change the name, colours and defaults

Everything about the brand lives in **`config/brand.js`**:

- `name`, `barberName`, `city`, `tagline` (fr/en/ar)
- `colors`: background, cards, brass accent, text
- `bookingDaysAhead` (14), `minLeadMinutes` (10), `maxActiveBookingsPerPhone` (2)
- `loyaltyGoal` (10) and `giftSuggestions`
- `defaults`: hours, prices, products, socials and address, copied into the database **on first run only**

After the first run, change hours, prices, products, socials, address and logo from **`/admin` → Site**. Translations live in `public/js/i18n.js`.

---

## Create the Telegram bot (BotFather)

1. In Telegram, open **@BotFather** (it has the blue check mark).
2. Send `/newbot`.
3. Give it a display name, e.g. `Zizou Hairstyle Réservations`.
4. Give it a username ending in `bot`, e.g. `zizucuts_booking_bot`.
5. BotFather replies with a **token** like `7123456789:AAH...`. That is `TELEGRAM_BOT_TOKEN`. Keep it secret: anyone with it controls the bot.
6. Optional: `/setuserpic` (logo) and `/setdescription`.

## Get Zizu's chat ID

Zizu must first open the bot from **his own Telegram account** and tap **Start**, because a bot can't message someone who never started it.

**Option A: ask the bot (easiest).** Set `TELEGRAM_BOT_TOKEN` and start the site (locally, or on Render with the chat ID left empty for now). From Zizu's account, send **`/id`** to the bot. It replies `Chat ID: 123456789`. Put that number in `TELEGRAM_CHAT_ID` and restart.

**Option B: getUpdates.** With the site **not** running, send any message to the bot from Zizu's account, then open in a browser:
```
https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates
```
Find `"chat":{"id":123456789,...}`. That number is the chat ID.

> Only that chat can press Accept / Decline. Presses from any other chat are refused.

---

## Run it locally

You need **Node.js 22.9+** and **PostgreSQL 14+**.

```bash
# 1. Install
npm install

# 2. Create a database
createdb zizu            # or: psql -c "CREATE DATABASE zizu;"

# 3. Configure
cp .env.example .env     # then edit DATABASE_URL, ADMIN_PASSWORD, TELEGRAM_*

# 4. Start (tables are created and filled with defaults automatically)
npm run dev              # restarts on file changes
# or: node --env-file=.env src/server.js
```

Open http://localhost:3000 and http://localhost:3000/admin.

Locally, Telegram runs in **polling** mode by default, so no public URL is needed: book a slot on the site and the Accept / Decline message arrives on Zizu's phone straight away.

> A bot can either poll or use a webhook, not both. If the bot is already deployed on Render (webhook), starting it locally in polling mode removes the webhook. Restart the Render service afterwards to set it again, or use a second test bot for local work.

To try the site on your phone over Wi-Fi, open `http://<your-computer-ip>:3000`.

---

## Deploy on Render

1. Put the project in a GitHub repository (the `.env` file is git-ignored, so keep it that way).
2. On https://dashboard.render.com go to **New → Blueprint** and select the repository. Render reads `render.yaml` and creates:
   - **zizu-cuts**: Node web service (`npm ci` then `npm start`, health check `/healthz`)
   - **zizu-cuts-db**: PostgreSQL. `DATABASE_URL` is wired in automatically.
3. Render asks for the secret values:
   - `ADMIN_PASSWORD`: Zizu's admin password (long, at least 12 characters)
   - `TELEGRAM_BOT_TOKEN`: from BotFather
   - `TELEGRAM_CHAT_ID`: leave it empty if you don't have it yet, see [Option A](#get-zizus-chat-id)
   
   `SESSION_SECRET` is generated by Render.
4. Click **Apply**. On first start the app creates the tables, fills in the defaults and registers the Telegram webhook at `https://<your-service>.onrender.com/telegram/webhook/<secret>`.
5. If you skipped the chat ID: send `/id` to the bot from Zizu's account, put the number in **Environment → TELEGRAM_CHAT_ID**, and save (Render redeploys).
6. Open `https://<your-service>.onrender.com/admin`, log in, and set the real address, hours, prices, products, socials and logo.
7. Go to **QR code**, download the PNG (or SVG for a print shop) and put it in the shop. Put the same link in the Instagram bio.

**Own domain (optional).** Add it under **Settings → Custom Domains**, then set `PUBLIC_URL=https://your-domain` so the QR code and the Telegram webhook use it. Download the QR code again after the change.

---

## Before going live

- **Plans.** `render.yaml` uses the free plans so you can try it at no cost. For real clients, switch both:
  - Web service → **Starter**. Free services sleep after 15 minutes without visits, so the first visitor waits about a minute, and so do Telegram button presses.
  - Postgres → **Basic-256mb** or higher. Free Render databases **expire after 30 days**, and the bookings and loyalty cards go with them.
  
  Check Render's pricing page for current prices.
- Replace every placeholder: address and map search, social links, WhatsApp number, products and photos, logo.
- Use a strong `ADMIN_PASSWORD`. Changing it later logs every device out.
- Make a test booking, then press Accept on Zizu's phone.

---

## Environment variables

| Name | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (set by Render) |
| `ADMIN_PASSWORD` | yes in production | Password for `/admin` |
| `SESSION_SECRET` | recommended | Signs the admin cookie (Render generates it). Without it, sessions end on every restart |
| `TELEGRAM_BOT_TOKEN` | for notifications | From @BotFather |
| `TELEGRAM_CHAT_ID` | for notifications | Zizu's chat ID |
| `TELEGRAM_MODE` | no | `webhook` (default in production), `polling` (default locally), `off` |
| `TELEGRAM_WEBHOOK_SECRET` | no | Letters, digits, `_` and `-` only. Derived from the other secrets if unset |
| `PUBLIC_URL` | no | Public address. Defaults to Render's `RENDER_EXTERNAL_URL` |
| `DATABASE_SSL` | no | `true` only when connecting through an external URL that needs SSL |
| `TRUST_PROXY` | no | Number of proxies in front of the app (default `1`, correct for Render). Rate limiting uses it to find the client IP |
| `PORT` | no | Set by Render |

---

## How the booking rules are enforced

- **18 slots a day.** Opening hours 12:00 to 21:00 in 30-minute steps; the last slot starts at 20:30. Change the hours in the admin and the slots follow.
- **Pending holds the slot.** A request is saved as `pending`, and pending or accepted slots show as taken for everyone.
- **No double booking, even at the same instant.** A partial unique index in Postgres, `UNIQUE (starts_at) WHERE status IN ('pending','accepted')`, means two simultaneous Confirm taps cannot both succeed. One wins and the other gets "someone just took that time". The tests fire 12 requests at once to check this.
- **Accept** sets `accepted`; the Telegram message is edited and the buttons removed. **Decline** sets `declined` and the slot is free again.
- **Past times are blocked.** Slots that start within 10 minutes, or already started, can't be booked; this is checked in the database against Algiers time. Pending requests whose time passes become `expired`.
- **Abuse limits.** At most 2 upcoming requests per phone number, 6 booking attempts per 15 minutes per IP, a hidden honeypot field, and every input validated on the server.
- **Admin security.** One password, compared in constant time and rate limited (10 failed tries per 15 minutes). The session cookie is signed, `HttpOnly`, `SameSite=Strict` and `Secure` in production. Admin writes also need a custom header (CSRF guard). The Telegram webhook checks a secret in its URL and Telegram's secret-token header.
- **Loyalty.** Only the admin API changes a card. Clients can only look up their count by phone number, which returns the count and nothing else. At 9 the next visit is the gift: +1 is blocked until Zizu gives it, then the card resets to 0 and the gift is logged.
- **Images** are checked by their real file type (PNG, JPG or WebP, 2 MB max) and stored in Postgres, so they survive Render deploys.

---

## Tests

```bash
createdb zizu_test
TEST_DATABASE_URL=postgres://USER:PASS@localhost:5432/zizu_test npm test
```

The tests **wipe that database**, start the real server, and replace the Telegram API with a local fake that records every call. They cover the booking flow (pending → Telegram Accept/Decline → status page), simultaneous bookings, validation, past slots, expiry, rate limiting, admin auth and CSRF, loyalty (+1 → gift due → gift → reset → history → undo), hours, prices and products editing, image upload checks, QR downloads and the `/id` helper.
