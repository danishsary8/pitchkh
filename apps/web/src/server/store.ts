import "server-only";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import type { AllSettings, BranchSettings } from "@/lib/branch-settings";
import { bookingCode, type CustomerHistory, isPast, overlaps, phoneKey, type Booking, type BookingStatus, type TakenSlot } from "@/lib/booking-rules";

/**
 * Where bookings live. With DATABASE_URL set (production) they are stored in
 * Postgres; without it (local development) in memory, which resets on restart.
 *
 * Double bookings are impossible in Postgres: an exclusion constraint rejects
 * any two live bookings on the same pitch whose times overlap, even if two
 * customers press "Send" at the same instant.
 */

export class SlotTakenError extends Error {
  constructor() {
    super("slot_taken");
  }
}

export type NewBooking = Omit<Booking, "id" | "code" | "createdAt" | "noShow" | "seriesId"> & { seriesId?: string | null };

export interface BookingStore {
  taken(branch: string, date: string): Promise<TakenSlot[]>;
  create(input: NewBooking): Promise<Booking>;
  listDay(branch: string, date: string): Promise<Booking[]>;
  listPending(fromDate: string): Promise<Booking[]>;
  /** Every booking played from `from` to `to` (inclusive), all branches. For reports. */
  listRange(from: string, to: string): Promise<Booking[]>;
  /** A Telegram customer's bookings played on or after `fromDate`, soonest first. */
  listByCustomer(telegramUserId: string, fromDate: string): Promise<Booking[]>;
  /** Confirmed bookings on `date` starting in [fromMin, toMin) that have not had a reminder. */
  dueReminders(date: string, fromMin: number, toMin: number): Promise<Booking[]>;
  /** Marks a reminder sent. False if another run already claimed it. */
  claimReminder(id: string): Promise<boolean>;
  /** Releases a claimed reminder when sending fails so the next cron run retries. */
  unclaimReminder(id: string): Promise<void>;
  get(id: string): Promise<Booking | null>;
  findByCode(code: string): Promise<Booking | null>;
  setStatus(id: string, status: BookingStatus, expectedStatus?: BookingStatus): Promise<Booking | null>;
  setNoShow(id: string, noShow: boolean): Promise<Booking | null>;
  /** Cancels the games of a weekly series played on or after `fromDate`. Returns the ones it cancelled. */
  cancelSeries(seriesId: string, fromDate: string): Promise<Booking[]>;
  /** Clears seriesId from a booking (used when all repeat weeks were skipped). */
  clearSeries(id: string): Promise<void>;
  /** Past record per phoneKey, for the phone numbers given. Missing keys have no history. */
  history(phones: string[], now?: Date): Promise<Record<string, CustomerHistory>>;
  /** The owner's saved branch settings (see lib/branch-settings.ts). */
  getSettings(): Promise<AllSettings>;
  saveSettings(slug: string, settings: BranchSettings): Promise<void>;
  /** Increments a fixed-window rate-limit bucket; true when the caller is over `max`. */
  hitRateLimit(bucket: string, max: number, windowMs: number): Promise<boolean>;
  ping(): Promise<void>;
}

// ---------------------------------------------------------------- memory

function memoryStore(): BookingStore {
  const g = globalThis as unknown as { __pitchkhBookings?: Map<string, Booking> };
  const rows = (g.__pitchkhBookings ??= new Map());
  const reminded = new Set<string>();
  const gs = globalThis as unknown as { __pitchkhSettings?: AllSettings };
  const settings = (gs.__pitchkhSettings ??= {});
  const gr = globalThis as unknown as { __pitchkhRateLimits?: Map<string, { count: number; resetAt: number }> };
  const limits = (gr.__pitchkhRateLimits ??= new Map());
  const live = (b: Booking): boolean => b.status !== "cancelled";
  const sort = (list: Booking[]): Booking[] => list.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  return {
    async taken(branch, date) {
      return [...rows.values()].filter((b) => b.branch === branch && b.date === date && live(b)).map(({ fieldId, startMin, endMin }) => ({ fieldId, startMin, endMin }));
    },
    async create(input) {
      const clash = [...rows.values()].some((b) => live(b) && b.fieldId === input.fieldId && b.date === input.date && overlaps(b, input));
      if (clash) throw new SlotTakenError();
      const booking: Booking = { ...input, id: randomUUID(), code: bookingCode(), createdAt: new Date().toISOString(), noShow: false, seriesId: input.seriesId ?? null };
      rows.set(booking.id, booking);
      return booking;
    },
    async listDay(branch, date) {
      return sort([...rows.values()].filter((b) => b.branch === branch && b.date === date));
    },
    async listPending(fromDate) {
      return sort([...rows.values()].filter((b) => b.status === "pending" && b.date >= fromDate));
    },
    async listRange(from, to) {
      return sort([...rows.values()].filter((b) => b.date >= from && b.date <= to));
    },
    async listByCustomer(telegramUserId, fromDate) {
      return sort([...rows.values()].filter((b) => b.telegramUserId === telegramUserId && b.date >= fromDate));
    },
    async dueReminders(date, fromMin, toMin) {
      return sort(
        [...rows.values()].filter(
          (b) => b.status === "confirmed" && b.source === "customer" && b.telegramUserId !== null && b.date === date && b.startMin >= fromMin && b.startMin < toMin && !reminded.has(b.id),
        ),
      );
    },
    async claimReminder(id) {
      if (reminded.has(id)) return false;
      reminded.add(id);
      return true;
    },
    async unclaimReminder(id) {
      reminded.delete(id);
    },
    async get(id) {
      return rows.get(id) ?? null;
    },
    async findByCode(code) {
      const target = code.trim().toUpperCase();
      if (!target) return null;
      return [...rows.values()].find((b) => b.code.toUpperCase() === target) ?? null;
    },
    async setStatus(id, status, expectedStatus) {
      const booking = rows.get(id);
      if (!booking) return null;
      if (expectedStatus && booking.status !== expectedStatus) return null;
      if (status !== "cancelled" && booking.status === "cancelled") {
        const clash = [...rows.values()].some((b) => b.id !== id && live(b) && b.fieldId === booking.fieldId && b.date === booking.date && overlaps(b, booking));
        if (clash) throw new SlotTakenError();
      }
      const next = { ...booking, status, noShow: status === "confirmed" ? booking.noShow : false };
      rows.set(id, next);
      return next;
    },
    async setNoShow(id, noShow) {
      const booking = rows.get(id);
      if (!booking || (noShow && booking.status !== "confirmed")) return null;
      const next = { ...booking, noShow };
      rows.set(id, next);
      return next;
    },
    async cancelSeries(seriesId, fromDate) {
      const hit = [...rows.values()].filter((b) => b.seriesId === seriesId && b.date >= fromDate && b.status !== "cancelled");
      for (const b of hit) rows.set(b.id, { ...b, status: "cancelled", noShow: false });
      return sort(hit.map((b) => ({ ...b, status: "cancelled" as const, noShow: false })));
    },
    async clearSeries(id) {
      const b = rows.get(id);
      if (b) rows.set(id, { ...b, seriesId: null });
    },
    async history(phones, now = new Date()) {
      const want = new Set(phones.map(phoneKey).filter(Boolean));
      const out: Record<string, CustomerHistory> = {};
      for (const b of rows.values()) {
        const key = phoneKey(b.phone);
        if (!want.has(key) || b.status !== "confirmed" || !isPast(b.date, b.startMin, now)) continue;
        const h = (out[key] ??= { visits: 0, noShows: 0 });
        if (b.noShow) h.noShows++;
        else h.visits++;
      }
      return out;
    },
    async getSettings() {
      return structuredClone(settings);
    },
    async saveSettings(slug, value) {
      settings[slug] = structuredClone(value);
    },
    async hitRateLimit(bucket, max, windowMs) {
      const now = Date.now();
      const entry = limits.get(bucket);
      if (!entry || entry.resetAt <= now) {
        limits.set(bucket, { count: 1, resetAt: now + windowMs });
        if (limits.size > 5000) {
          for (const [k, v] of limits) if (v.resetAt <= now) limits.delete(k);
        }
        return 1 > max;
      }
      if (entry.count >= max) return true;
      entry.count += 1;
      return false;
    },
    async ping() {},
  };
}

// ---------------------------------------------------------------- postgres

/** Kept in sync with db/schema.sql. Safe to run on every cold start. */
export const SCHEMA = [
  `CREATE EXTENSION IF NOT EXISTS btree_gist`,
  `CREATE TABLE IF NOT EXISTS bookings (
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
  )`,
  `CREATE INDEX IF NOT EXISTS bookings_branch_date ON bookings (branch, date)`,
  `CREATE INDEX IF NOT EXISTS bookings_date ON bookings (date)`,
  `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminded_at timestamptz`,
  `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS no_show boolean NOT NULL DEFAULT false`,
  `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS series_id uuid`,
  `CREATE INDEX IF NOT EXISTS bookings_series ON bookings (series_id) WHERE series_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS bookings_customer ON bookings (telegram_user_id, date) WHERE telegram_user_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS bookings_pending ON bookings (date) WHERE status = 'pending'`,
  `CREATE TABLE IF NOT EXISTS branch_settings (
    slug text PRIMARY KEY,
    data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    bucket text PRIMARY KEY,
    count int NOT NULL,
    reset_at timestamptz NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS rate_limits_reset ON rate_limits (reset_at)`,
];

type Row = Record<string, unknown>;

const toBooking = (r: Row): Booking => ({
  id: String(r.id),
  code: String(r.code),
  branch: String(r.branch),
  fieldId: String(r.field_id),
  // `date` is selected as text, so no timezone shifts.
  date: String(r.date),
  startMin: Number(r.start_min),
  endMin: Number(r.end_min),
  status: r.status as BookingStatus,
  name: String(r.name),
  phone: String(r.phone),
  players: Number(r.players),
  note: String(r.note ?? ""),
  priceUsd: Number(r.price_usd),
  source: r.source as Booking["source"],
  telegramUserId: r.telegram_user_id ? String(r.telegram_user_id) : null,
  telegramUsername: r.telegram_username ? String(r.telegram_username) : null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  noShow: r.no_show === true,
  seriesId: r.series_id ? String(r.series_id) : null,
});

const COLUMNS = `id, code, branch, field_id, date::text AS date, start_min, end_min, status, name, phone, players, note, price_usd, source, telegram_user_id, telegram_username, created_at, no_show, series_id`;

const isOverlap = (error: unknown): boolean => (error as { code?: string })?.code === "23P01";
const isDuplicateCode = (error: unknown): boolean => (error as { code?: string; constraint?: string })?.code === "23505";

function postgresStore(url: string): BookingStore {
  const sql = neon(url);
  let ready: Promise<void> | null = null;
  const ensure = (): Promise<void> =>
    (ready ??= (async () => {
      // Fast read-only probe scoped to current_schema() so cold starts don't acquire ACCESS EXCLUSIVE locks once initialized.
      const check = (await sql.query(
        `SELECT (to_regclass('branch_settings') IS NOT NULL
          AND to_regclass('rate_limits') IS NOT NULL
          AND to_regclass('bookings') IS NOT NULL
          AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('bookings') AND attname = 'series_id' AND NOT attisdropped)) AS ok`,
      )) as Row[];
      if (check[0]?.ok === true) return;
      for (const statement of SCHEMA) await sql.query(statement);
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    }));
  const q = async (text: string, params: unknown[] = []): Promise<Row[]> => {
    await ensure();
    return (await sql.query(text, params)) as Row[];
  };

  return {
    async taken(branch, date) {
      const rows = await q(`SELECT field_id, start_min, end_min FROM bookings WHERE branch = $1 AND date = $2 AND status <> 'cancelled'`, [branch, date]);
      return rows.map((r) => ({ fieldId: String(r.field_id), startMin: Number(r.start_min), endMin: Number(r.end_min) }));
    },
    async create(input) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const rows = await q(
            `INSERT INTO bookings (id, code, branch, field_id, date, start_min, end_min, status, name, phone, players, note, price_usd, source, telegram_user_id, telegram_username, series_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING ${COLUMNS}`,
            [randomUUID(), bookingCode(), input.branch, input.fieldId, input.date, input.startMin, input.endMin, input.status, input.name, input.phone, input.players, input.note, input.priceUsd, input.source, input.telegramUserId, input.telegramUsername, input.seriesId ?? null],
          );
          return toBooking(rows[0] as Row);
        } catch (error) {
          if (isOverlap(error)) throw new SlotTakenError();
          // A booking code collision is astronomically rare; just draw another.
          if (isDuplicateCode(error) && attempt < 2) continue;
          throw error;
        }
      }
      throw new Error("unreachable");
    },
    async listDay(branch, date) {
      return (await q(`SELECT ${COLUMNS} FROM bookings WHERE branch = $1 AND date = $2 ORDER BY start_min, field_id`, [branch, date])).map(toBooking);
    },
    async listPending(fromDate) {
      return (await q(`SELECT ${COLUMNS} FROM bookings WHERE status = 'pending' AND date >= $1 ORDER BY date, start_min LIMIT 200`, [fromDate])).map(toBooking);
    },
    async listRange(from, to) {
      return (await q(`SELECT ${COLUMNS} FROM bookings WHERE date BETWEEN $1 AND $2 ORDER BY date, start_min`, [from, to])).map(toBooking);
    },
    async listByCustomer(telegramUserId, fromDate) {
      // Prioritize active bookings inside the cap so cancelled rows never hide upcoming games, then sort chronologically.
      return (
        await q(
          `SELECT * FROM (
             SELECT ${COLUMNS} FROM bookings WHERE telegram_user_id = $1 AND date >= $2
             ORDER BY (status = 'cancelled'), date, start_min LIMIT 100
           ) t ORDER BY date, start_min`,
          [telegramUserId, fromDate],
        )
      ).map(toBooking);
    },
    async dueReminders(date, fromMin, toMin) {
      return (
        await q(
          `SELECT ${COLUMNS} FROM bookings WHERE status = 'confirmed' AND source = 'customer' AND telegram_user_id IS NOT NULL AND date = $1 AND start_min >= $2 AND start_min < $3 AND reminded_at IS NULL`,
          [date, fromMin, toMin],
        )
      ).map(toBooking);
    },
    async claimReminder(id) {
      // The WHERE makes this atomic: two overlapping runs can't both send.
      return (await q(`UPDATE bookings SET reminded_at = now() WHERE id = $1 AND reminded_at IS NULL RETURNING id`, [id])).length > 0;
    },
    async unclaimReminder(id) {
      await q(`UPDATE bookings SET reminded_at = NULL WHERE id = $1`, [id]);
    },
    async get(id) {
      const rows = await q(`SELECT ${COLUMNS} FROM bookings WHERE id = $1`, [id]);
      return rows[0] ? toBooking(rows[0]) : null;
    },
    async findByCode(code) {
      const target = code.trim().toUpperCase();
      if (!target) return null;
      const rows = await q(`SELECT ${COLUMNS} FROM bookings WHERE upper(code) = $1 LIMIT 1`, [target]);
      return rows[0] ? toBooking(rows[0]) : null;
    },
    async setStatus(id, status, expectedStatus) {
      try {
        const rows = expectedStatus
          ? await q(
              `UPDATE bookings SET status = $2, no_show = CASE WHEN $2 = 'confirmed' THEN no_show ELSE false END, updated_at = now() WHERE id = $1 AND status = $3 RETURNING ${COLUMNS}`,
              [id, status, expectedStatus],
            )
          : await q(
              `UPDATE bookings SET status = $2, no_show = CASE WHEN $2 = 'confirmed' THEN no_show ELSE false END, updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
              [id, status],
            );
        return rows[0] ? toBooking(rows[0]) : null;
      } catch (error) {
        if (isOverlap(error)) throw new SlotTakenError();
        throw error;
      }
    },
    async setNoShow(id, noShow) {
      const rows = await q(
        `UPDATE bookings SET no_show = $2, updated_at = now() WHERE id = $1 AND ($2 = false OR status = 'confirmed') RETURNING ${COLUMNS}`,
        [id, noShow],
      );
      return rows[0] ? toBooking(rows[0]) : null;
    },
    async cancelSeries(seriesId, fromDate) {
      const rows = await q(`UPDATE bookings SET status = 'cancelled', no_show = false, updated_at = now() WHERE series_id = $1 AND date >= $2 AND status <> 'cancelled' RETURNING ${COLUMNS}`, [seriesId, fromDate]);
      return rows.map(toBooking).sort((a, b) => a.date.localeCompare(b.date));
    },
    async clearSeries(id) {
      await q(`UPDATE bookings SET series_id = NULL, updated_at = now() WHERE id = $1`, [id]);
    },
    async history(phones, now = new Date()) {
      const keys = [...new Set(phones.map(phoneKey).filter(Boolean))];
      if (!keys.length) return {};
      // Same normalisation as phoneKey(), in SQL. Only games that have started count.
      const rows = await q(
        `SELECT k AS key, count(*) FILTER (WHERE NOT no_show) AS visits, count(*) FILTER (WHERE no_show) AS no_shows
         FROM (
           SELECT
             CASE
               WHEN left(btrim(phone), 1) <> '+' AND left(n, 1) <> '0' AND length(n) IN (8, 9) THEN '0' || n
               ELSE n
             END AS k,
             no_show, date, start_min
           FROM (
             SELECT phone, regexp_replace(regexp_replace(regexp_replace(phone, '\\D', '', 'g'), '^00', ''), '^8550?', '0') AS n, no_show, date, start_min
             FROM bookings WHERE status = 'confirmed'
           ) s
         ) t
         WHERE k = ANY($1) AND (date + make_interval(mins => start_min)) <= ($2::timestamptz AT TIME ZONE 'Asia/Phnom_Penh')
         GROUP BY k`,
        [keys, now.toISOString()],
      );
      return Object.fromEntries(rows.map((r) => [String(r.key), { visits: Number(r.visits), noShows: Number(r.no_shows) }]));
    },
    async getSettings() {
      const rows = await q(`SELECT slug, data FROM branch_settings`);
      return Object.fromEntries(rows.map((r) => [String(r.slug), r.data as BranchSettings]));
    },
    async saveSettings(slug, value) {
      await q(`INSERT INTO branch_settings (slug, data) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [slug, JSON.stringify(value)]);
    },
    async hitRateLimit(bucket, max, windowMs) {
      const rows = await q(
        `INSERT INTO rate_limits (bucket, count, reset_at)
         VALUES ($1, 1, now() + ($2::bigint * interval '1 millisecond'))
         ON CONFLICT (bucket) DO UPDATE SET
           count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
           reset_at = CASE WHEN rate_limits.reset_at <= now() THEN now() + ($2::bigint * interval '1 millisecond') ELSE rate_limits.reset_at END
         RETURNING count`,
        [bucket, Math.max(1000, Math.round(windowMs))],
      );
      if (Math.random() < 0.02) void q(`DELETE FROM rate_limits WHERE reset_at <= now()`).catch(() => undefined);
      return Number(rows[0]?.count ?? 0) > max;
    },
    async ping() {
      await q(`SELECT 1`);
    },
  };
}

let store: BookingStore | null = null;

export function getStore(): BookingStore {
  if (store) return store;
  const url = process.env.DATABASE_URL;
  if (!url && process.env.VERCEL_ENV === "production") {
    // Never silently lose real bookings in memory.
    throw new Error("DATABASE_URL is not set");
  }
  store = url ? postgresStore(url) : memoryStore();
  return store;
}

export const isUuid = (id: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
