import { APP } from "../config";
import type { Booking, MatchRequest, Sport } from "../types";
import { MATCH_SPORTS } from "../enums";
import { addDays, dateInPP, isoInPP } from "./time";

/** A booking is "upcoming" until its end time passes, unless cancelled, rejected, completed, or an expired unpaid hold. */
export function isUpcoming(b: Pick<Booking, "endAt" | "status"> & { paymentDueAt?: string | null }, now: Date): boolean {
  if (b.status === "awaiting_payment" && b.paymentDueAt && Date.parse(b.paymentDueAt) <= now.getTime()) return false;
  return Date.parse(b.endAt) > now.getTime() && b.status !== "cancelled" && b.status !== "rejected" && b.status !== "completed";
}

/** Free cancellation is allowed until APP.freeCancelHours before kick-off. */
export function canCancel(b: Pick<Booking, "startAt" | "status">, now: Date): boolean {
  if (b.status === "awaiting_payment") return true; // nothing paid yet: always free to drop
  if (b.status !== "pending" && b.status !== "confirmed") return false;
  return Date.parse(b.startAt) - now.getTime() >= APP.freeCancelHours * 3_600_000;
}

/** Rescheduling is only allowed for pending/confirmed bookings before the free-cancel cutoff (not unpaid holds). */
export function canReschedule(b: Pick<Booking, "startAt" | "status">, now: Date): boolean {
  if (b.status !== "pending" && b.status !== "confirmed") return false;
  return Date.parse(b.startAt) - now.getTime() >= APP.freeCancelHours * 3_600_000;
}

/** Paid bookings are refunded on cancellation; cash bookings were never charged. */
export function refundStatus(b: Pick<Booking, "paymentStatus">): Booking["paymentStatus"] {
  return b.paymentStatus === "paid" ? "refunded" : b.paymentStatus;
}

/**
 * Cash bookings wait for the venue owner. Online payments hold the slot for
 * APP.paymentHoldMinutes until the provider confirms the payment.
 */
export function initialBookingState(paymentMethod: Booking["paymentMethod"], now: Date): Pick<Booking, "status" | "paymentStatus" | "paymentDueAt"> {
  if (paymentMethod === "cash") return { status: "pending", paymentStatus: "unpaid", paymentDueAt: null };
  return { status: "awaiting_payment", paymentStatus: "unpaid", paymentDueAt: isoInPP(new Date(now.getTime() + APP.paymentHoldMinutes * 60_000)) };
}

export function isWithinBookingWindow(date: string, now: Date): boolean {
  const today = dateInPP(now);
  return date >= today && date <= addDays(today, APP.bookingWindowDays);
}

/** Opponent matching is offered for football and volleyball only. */
export function supportsMatching(sport: Sport): boolean {
  return (MATCH_SPORTS as readonly string[]).includes(sport);
}

export function isMatchJoinable(m: Pick<MatchRequest, "status" | "startAt">, now: Date): boolean {
  return m.status === "open" && Date.parse(m.startAt) > now.getTime();
}

/** Sensible default players-per-side for a field format like "7v7". */
export function defaultTeamSize(format: string, sport: Sport): number {
  const match = /^(\d+)v\d+$/.exec(format);
  if (match?.[1]) return Number(match[1]);
  return sport === "tennis" ? 2 : sport === "volleyball" ? 6 : 5;
}
