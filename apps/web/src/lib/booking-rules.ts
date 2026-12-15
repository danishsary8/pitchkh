import { addDays, APP, dateInPP, minutesOf, rateAt, round2, timeInPP, timeOf } from "@pitchkh/shared";
import { z } from "zod";
import type { Branch } from "./branches";
import type { Field } from "@pitchkh/shared";

/**
 * Booking rules shared by the customer screens (for instant feedback) and the
 * server (which is the one that decides). Keep both sides calling these.
 */

export const BOOKING_STATUSES = ["pending", "confirmed", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Lengths a customer can book, in minutes. */
export const DURATIONS = [60, 90, 120, 180] as const;
/** How many days ahead customers can book. */
export const BOOKING_DAYS = 14;

/** What the public availability endpoint returns: when a pitch is taken, nothing personal. */
export interface TakenSlot {
  fieldId: string;
  startMin: number;
  endMin: number;
}

export interface Booking {
  id: string;
  code: string;
  branch: string;
  fieldId: string;
  date: string;
  startMin: number;
  endMin: number;
  status: BookingStatus;
  name: string;
  phone: string;
  players: number;
  note: string;
  priceUsd: number;
  /** "customer" = from the app; "admin" = entered by staff (walk-in, phone call). */
  source: "customer" | "admin";
  telegramUserId: string | null;
  telegramUsername: string | null;
  createdAt: string;
  /** Staff marked that nobody came. Only on confirmed bookings that have started. */
  noShow: boolean;
  /** Shared by every game of a weekly repeat booking; null for a one-off. */
  seriesId: string | null;
}

/** One phone number however it was typed: "+855 12 345 678", "+855 (0)12 345 678", "00855 12 345 678" and "012345678" match. */
export const phoneKey = (phone: string): string => {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("8550")) return `0${digits.slice(4)}`;
  if (digits.startsWith("855")) return `0${digits.slice(3)}`;
  if (!hasPlus && !digits.startsWith("0") && (digits.length === 8 || digits.length === 9)) return `0${digits}`;
  return digits;
};

/** A customer's record with the business, matched by phone number. */
export interface CustomerHistory {
  /** Confirmed games that have been played (no-shows not included). */
  visits: number;
  noShows: number;
}

/** 1110 -> "18:30" */
export const hhmm = timeOf;

export const overlaps = (a: { startMin: number; endMin: number }, b: { startMin: number; endMin: number }): boolean => a.startMin < b.endMin && b.startMin < a.endMin;

/** Price for a booking, honouring the evening peak rate per half hour. */
export function priceFor(field: Pick<Field, "pricePerHourUsd" | "peakPricePerHourUsd">, startMin: number, endMin: number): number {
  let total = 0;
  for (let m = startMin; m < endMin; m += APP.slotMinutes) total += (rateAt(field, m) * APP.slotMinutes) / 60;
  return round2(total);
}

/** Bookable dates, starting today in Phnom Penh. */
export function bookableDates(now: Date = new Date()): string[] {
  const today = dateInPP(now);
  return Array.from({ length: BOOKING_DAYS }, (_, i) => addDays(today, i));
}

/** Half-hour start times inside opening hours that still leave room for `duration`. */
export function startTimes(branch: Pick<Branch, "open" | "close">, duration: number): number[] {
  const open = minutesOf(branch.open);
  const close = minutesOf(branch.close);
  const times: number[] = [];
  for (let m = open; m + duration <= close; m += APP.slotMinutes) times.push(m);
  return times;
}

/**
 * What customers pick from: back-to-back blocks of the chosen length from
 * opening time (2h: 06:00–08:00, 08:00–10:00, ...). Fixed blocks keep the
 * schedule free of awkward gaps between games.
 */
export function blockStarts(branch: Pick<Branch, "open" | "close">, duration: number): number[] {
  const open = minutesOf(branch.open);
  return startTimes(branch, duration).filter((m) => (m - open) % duration === 0);
}

/**
 * True if this start is already in the past (Phnom Penh time). `graceMin` lets
 * staff still enter a game that started a little while ago (a walk-in).
 */
export function isPast(date: string, startMin: number, now: Date = new Date(), graceMin = 0): boolean {
  const today = dateInPP(now);
  const nowMin = minutesOf(timeInPP(now));
  if (date > today) return false;
  if (date === today) return startMin + graceMin <= nowMin;
  // Yesterday can still be within graceMin just after midnight (e.g. 23:00 start at 00:15 with 120m grace).
  if (graceMin > 0 && date === addDays(today, -1)) return startMin + graceMin <= nowMin + 24 * 60;
  return true;
}

/** How long after a start staff may still record a walk-in. */
export const STAFF_GRACE_MIN = 120;

export function isFieldFree(taken: readonly TakenSlot[], fieldId: string, startMin: number, endMin: number): boolean {
  return !taken.some((t) => t.fieldId === fieldId && overlaps(t, { startMin, endMin }));
}

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s().-]/g, ""))
  .refine((v) => /^\+?\d{8,15}$/.test(v), { message: "phone" });

/** What a customer sends. The server re-checks everything against the branch. */
export const BookingRequest = z.object({
  branch: z.string().min(1).max(40),
  fieldId: z.string().min(1).max(60),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startMin: z.number().int().min(0).max(24 * 60),
  duration: z.number().int().refine((d) => (DURATIONS as readonly number[]).includes(d)),
  name: z.string().trim().min(1).max(60),
  phone,
  players: z.number().int().min(1).max(40),
  note: z.string().trim().max(300).default(""),
});
export type BookingRequest = z.infer<typeof BookingRequest>;

/** What staff send for a walk-in or phone booking. Phone is optional for them. */
export const AdminBookingRequest = BookingRequest.extend({
  phone: z.string().trim().pipe(z.union([z.literal(""), phone])).default(""),
  players: z.number().int().min(1).max(40).default(1),
  /** 1 = just this date; 4 = this date and the same time for the next 3 weeks. */
  repeatWeeks: z.number().int().refine((n) => (REPEAT_WEEKS as readonly number[]).includes(n)).default(1),
});

/** The weekly repeat lengths staff can choose. */
export const REPEAT_WEEKS = [1, 4, 8, 12] as const;

export type RuleError = "unknown_field" | "bad_date" | "past" | "outside_hours" | "not_aligned" | "too_many_players";

/** Checks a request against the branch's calendar rules (not against other bookings). */
export function checkRules(
  branch: Branch,
  req: Pick<BookingRequest, "fieldId" | "date" | "startMin" | "duration"> & { players?: number },
  now: Date = new Date(),
  graceMin = 0,
): RuleError | null {
  const field = branch.fields.find((f) => f.id === req.fieldId && f.status === "active");
  if (!field) return "unknown_field";
  const dates = bookableDates(now);
  const allowedDate = dates.includes(req.date) || (graceMin > 0 && req.date === addDays(dates[0]!, -1));
  if (!allowedDate) return "bad_date";
  if (req.startMin % APP.slotMinutes !== 0) return "not_aligned";
  if (req.startMin < minutesOf(branch.open) || req.startMin + req.duration > minutesOf(branch.close)) return "outside_hours";
  if (isPast(req.date, req.startMin, now, graceMin)) return "past";
  if (typeof req.players === "number" && req.players > field.maxPlayers) return "too_many_players";
  return null;
}

/** Short code customers can quote on Telegram, e.g. "PK-7F3K2". No 0/O/1/I to avoid mix-ups. */
export function bookingCode(random: () => number = Math.random): string {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let out = "";
  for (let i = 0; i < 5; i++) out += chars[Math.floor(random() * chars.length)];
  return `PK-${out}`;
}

export type OpenState = { open: true; until: string } | { open: false; opensAt: string };

/** Whether a branch is open right now (Phnom Penh time), and until or from when. */
export function openState(branch: Pick<Branch, "open" | "close">, now: Date = new Date()): OpenState {
  const minute = minutesOf(timeInPP(now));
  return minute >= minutesOf(branch.open) && minute < minutesOf(branch.close) ? { open: true, until: branch.close } : { open: false, opensAt: branch.open };
}
