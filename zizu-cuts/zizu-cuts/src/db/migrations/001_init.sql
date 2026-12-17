-- Settings edited from the admin side (hours, socials, address, logo …)
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Uploaded images (logo, product photos). Stored in Postgres because the
-- Render web-service disk is wiped on every deploy.
CREATE TABLE images (
  id         SERIAL PRIMARY KEY,
  mime       TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  data       BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Price list
CREATE TABLE services (
  id         SERIAL PRIMARY KEY,
  name       JSONB NOT NULL,            -- {"fr": "...", "en": "...", "ar": "..."}
  price      INTEGER NOT NULL CHECK (price >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE
);

-- Products Zizu uses
CREATE TABLE products (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  description JSONB NOT NULL,           -- {"fr": "...", "en": "...", "ar": "..."}
  image_id    INTEGER REFERENCES images(id) ON DELETE SET NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

-- One row per phone number = one loyalty card
CREATE TABLE clients (
  id             SERIAL PRIMARY KEY,
  phone          TEXT NOT NULL UNIQUE,  -- normalised, e.g. +213550123456
  name           TEXT NOT NULL,
  instagram      TEXT,
  haircut_count  INTEGER NOT NULL DEFAULT 0 CHECK (haircut_count >= 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX clients_name_idx ON clients (lower(name));

CREATE TYPE booking_status AS ENUM ('pending', 'accepted', 'declined', 'expired');

CREATE TABLE bookings (
  id                   SERIAL PRIMARY KEY,
  token                TEXT NOT NULL UNIQUE,   -- unguessable id for the status page
  client_id            INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name                 TEXT NOT NULL,
  instagram            TEXT NOT NULL,
  phone                TEXT NOT NULL,
  starts_at            TIMESTAMPTZ NOT NULL,
  status               booking_status NOT NULL DEFAULT 'pending',
  haircut_logged       BOOLEAN NOT NULL DEFAULT FALSE,
  telegram_message_id  BIGINT,
  decided_at           TIMESTAMPTZ,
  decided_via          TEXT,                   -- 'telegram' | 'admin' | 'system'
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The double-booking guard: at most one *live* booking per start time.
-- Two simultaneous "Confirm" taps race on this index; Postgres lets exactly one win.
CREATE UNIQUE INDEX bookings_one_live_per_slot
  ON bookings (starts_at)
  WHERE status IN ('pending', 'accepted');

CREATE INDEX bookings_starts_at_idx ON bookings (starts_at);
CREATE INDEX bookings_phone_idx ON bookings (phone);

-- Loyalty history
CREATE TABLE loyalty_events (
  id          SERIAL PRIMARY KEY,
  client_id   INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('haircut', 'undo', 'gift')),
  gift        TEXT,                    -- what was given, for type = 'gift'
  booking_id  INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  count_after INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX loyalty_events_client_idx ON loyalty_events (client_id, created_at DESC);
