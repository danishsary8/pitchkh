import { addDays } from "@pitchkh/shared";
import type { Booking } from "./booking-rules";

/**
 * Staff report maths. Pure, so the same code runs on the server and in tests.
 * Revenue counts confirmed bookings by the day they are played, Phnom Penh time.
 * No-shows earn nothing (customers pay at the venue) and are counted on their own.
 */

export const REPORT_RANGES = ["day", "week", "month", "6m", "year"] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];

export interface ReportBucket {
  /** "2026-12-01" for a day, "2026-12" for a month, "18" for an hour. */
  key: string;
  revenueUsd: number;
  bookings: number;
}

export interface ReportTotals {
  revenueUsd: number;
  bookings: number;
  hours: number;
  pending: number;
  cancelled: number;
  avgUsd: number;
  noShows: number;
}

export interface Report {
  range: ReportRange;
  branch: string;
  from: string;
  to: string;
  unit: "hour" | "day" | "month";
  totals: ReportTotals;
  previous: ReportTotals;
  buckets: ReportBucket[];
  byBranch: { branch: string; revenueUsd: number; bookings: number }[];
  byField: { fieldId: string; revenueUsd: number; bookings: number }[];
  bySource: { customer: number; admin: number };
  busiestHours: { hour: number; bookings: number }[];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const monthKey = (date: string): string => date.slice(0, 7);

function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** The first and last day (inclusive) of a range ending today, and of the period before it. */
export function rangeWindow(range: ReportRange, today: string): { from: string; to: string; prevFrom: string; prevTo: string; unit: Report["unit"] } {
  if (range === "day") return { from: today, to: today, prevFrom: addDays(today, -1), prevTo: addDays(today, -1), unit: "hour" };
  if (range === "week" || range === "month") {
    const days = range === "week" ? 7 : 30;
    const from = addDays(today, -(days - 1));
    return { from, to: today, prevFrom: addDays(from, -days), prevTo: addDays(from, -1), unit: "day" };
  }
  const months = range === "6m" ? 6 : 12;
  const from = `${addMonths(monthKey(today), -(months - 1))}-01`;
  const prevFrom = `${addMonths(monthKey(today), -(2 * months - 1))}-01`;
  return { from, to: today, prevFrom, prevTo: addDays(from, -1), unit: "month" };
}

/** Confirmed and not marked as a no-show: the games that earn money. */
const played = (b: Booking): boolean => b.status === "confirmed" && !b.noShow;

function totals(rows: readonly Booking[]): ReportTotals {
  const done = rows.filter(played);
  const revenueUsd = round2(done.reduce((s, b) => s + b.priceUsd, 0));
  return {
    revenueUsd,
    bookings: done.length,
    hours: round2(done.reduce((s, b) => s + (b.endMin - b.startMin) / 60, 0)),
    pending: rows.filter((b) => b.status === "pending").length,
    cancelled: rows.filter((b) => b.status === "cancelled").length,
    avgUsd: done.length ? round2(revenueUsd / done.length) : 0,
    noShows: rows.filter((b) => b.status === "confirmed" && b.noShow).length,
  };
}

function bucketKeys(unit: Report["unit"], from: string, to: string): string[] {
  if (unit === "hour") return Array.from({ length: 24 }, (_, h) => String(h));
  if (unit === "day") {
    const keys: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
    return keys;
  }
  const keys: string[] = [];
  for (let m = monthKey(from); m <= monthKey(to); m = addMonths(m, 1)) keys.push(m);
  return keys;
}

/** Builds the report from every booking played between prevFrom and to. */
export function buildReport(range: ReportRange, branch: string, today: string, rows: readonly Booking[]): Report {
  const w = rangeWindow(range, today);
  const inBranch = rows.filter((b) => branch === "all" || b.branch === branch);
  const current = inBranch.filter((b) => b.date >= w.from && b.date <= w.to);
  const prev = inBranch.filter((b) => b.date >= w.prevFrom && b.date <= w.prevTo);
  const done = current.filter(played);

  const keyOf = (b: Booking): string => (w.unit === "hour" ? String(Math.floor(b.startMin / 60)) : w.unit === "day" ? b.date : monthKey(b.date));
  const buckets = new Map(bucketKeys(w.unit, w.from, w.to).map((key) => [key, { key, revenueUsd: 0, bookings: 0 }]));
  const group = <K extends string>(key: (b: Booking) => K) => {
    const map = new Map<K, { revenueUsd: number; bookings: number }>();
    for (const b of done) {
      const row = map.get(key(b)) ?? { revenueUsd: 0, bookings: 0 };
      row.revenueUsd = round2(row.revenueUsd + b.priceUsd);
      row.bookings++;
      map.set(key(b), row);
    }
    return [...map].sort((a, b) => b[1].revenueUsd - a[1].revenueUsd);
  };
  for (const b of done) {
    const bucket = buckets.get(keyOf(b));
    if (!bucket) continue;
    bucket.revenueUsd = round2(bucket.revenueUsd + b.priceUsd);
    bucket.bookings++;
  }
  const hours = new Map<number, number>();
  for (const b of done) hours.set(Math.floor(b.startMin / 60), (hours.get(Math.floor(b.startMin / 60)) ?? 0) + 1);

  return {
    range,
    branch,
    from: w.from,
    to: w.to,
    unit: w.unit,
    totals: totals(current),
    previous: totals(prev),
    buckets: [...buckets.values()],
    byBranch: group((b) => b.branch).map(([branch, v]) => ({ branch, ...v })),
    byField: group((b) => b.fieldId).map(([fieldId, v]) => ({ fieldId, ...v })),
    bySource: { customer: done.filter((b) => b.source === "customer").length, admin: done.filter((b) => b.source === "admin").length },
    busiestHours: [...hours].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([hour, bookings]) => ({ hour, bookings })),
  };
}

/** Percent change, or null when there is nothing to compare with. */
export const change = (now: number, before: number): number | null => (before === 0 ? null : Math.round(((now - before) / before) * 100));

/** RFC 4180 CSV of the bookings behind a report, with formula-injection guarded. */
export function reportCsv(rows: readonly Booking[]): string {
  const cell = (v: string | number): string => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["code", "date", "start", "end", "branch", "pitch", "status", "no_show", "source", "name", "phone", "players", "price_usd"];
  const hm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const body = rows.map((b) => [b.code, b.date, hm(b.startMin), hm(b.endMin), b.branch, b.fieldId, b.status, b.noShow ? "yes" : "no", b.source, b.name, b.phone, b.players, b.priceUsd.toFixed(2)].map(cell).join(","));
  return [head.join(","), ...body].join("\r\n") + "\r\n";
}
