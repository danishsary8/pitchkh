-- PitchKH database schema. The app also runs this automatically on start-up
-- (every statement is IF NOT EXISTS), so you never have to run it by hand.
-- Kept in sync with SCHEMA in src/server/store.ts.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS bookings (
    id uuid PRIMARY KEY,
    code text NOT NULL UNIQUE,
    branch text NOT NULL,
    field_id text NOT NULL,
    date date NOT NULL,
    start_min int NOT NULL CHECK (start_min >= 0 AND start_min < 1440),
    end_min int NOT NULL CHECK (end_min > start_min AND end_min <= 1440),
    status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    name text NOT NULL,
    phone text NOT NULL,
    players int NOT NULL CHECK (players BETWEEN 1 AND 40),
    note text NOT NULL DEFAULT '',
    price_usd numeric(8, 2) NOT NULL,
    source text NOT NULL CHECK (source IN ('customer', 'admin')),
    telegram_user_id text,
    telegram_username text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
      field_id WITH =, date WITH =, int4range(start_min, end_min) WITH &&
    ) WHERE (status <> 'cancelled')
  );

CREATE INDEX IF NOT EXISTS bookings_branch_date ON bookings (branch, date);
CREATE INDEX IF NOT EXISTS bookings_date ON bookings (date);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS no_show boolean NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS series_id uuid;
CREATE INDEX IF NOT EXISTS bookings_series ON bookings (series_id) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bookings_customer ON bookings (telegram_user_id, date) WHERE telegram_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS bookings_pending ON bookings (date) WHERE status = 'pending';

-- The owner's changes from the Settings screen: hours, prices, pitches open or closed.
-- One row per branch. Anything not in it comes from apps/web/src/lib/branches.ts.
CREATE TABLE IF NOT EXISTS branch_settings (
  slug text PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Shared fixed-window rate limits across serverless instances. Buckets store hashed keys, never raw IPs.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket text PRIMARY KEY,
  count int NOT NULL,
  reset_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limits_reset ON rate_limits (reset_at);
