import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isPast, phoneKey, type Booking } from "@/lib/booking-rules";
import { fail, json, log, rateLimitedDurable, readJson } from "@/server/http";
import { notifyCustomerCancelled } from "@/server/notify";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";

const LookupBody = z.object({
  code: z.string().trim().min(4).max(20),
  phone: z.string().trim().min(6).max(24),
});

function phonesMatch(stored: string, given: string): boolean {
  const a = phoneKey(stored);
  const b = phoneKey(given);
  if (!a || !b) return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Only ticket fields needed to view/add-to-calendar/cancel; no name, phone, note or Telegram ID. */
const toPublicTicket = (b: Booking) => ({
  code: b.code,
  status: b.status,
  branch: b.branch,
  fieldId: b.fieldId,
  date: b.date,
  startMin: b.startMin,
  endMin: b.endMin,
  players: b.players,
  priceUsd: b.priceUsd,
});

/** POST /api/bookings/lookup: web customers look up a booking by code + phone number. */
export async function POST(request: Request) {
  const store = getStore();
  if (await rateLimitedDurable(store, request, "lookup", 15, 10 * 60_000)) return fail(429, "too_many");
  const parsed = LookupBody.safeParse(await readJson(request));
  if (!parsed.success) return fail(400, "invalid");
  try {
    const booking = await store.findByCode(parsed.data.code);
    // Wrong phone and missing code return the exact same 404 so codes can't be enumerated.
    if (!booking || !phonesMatch(booking.phone, parsed.data.phone)) return fail(404, "not_found");
    return json({ booking: toPublicTicket(booking) });
  } catch (error) {
    log("error", "booking_lookup_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}

/** DELETE /api/bookings/lookup: web customers cancel their own booking using code + phone before kick-off. */
export async function DELETE(request: Request) {
  const store = getStore();
  if (await rateLimitedDurable(store, request, "lookup-cancel", 15, 10 * 60_000)) return fail(429, "too_many");
  const parsed = LookupBody.safeParse(await readJson(request));
  if (!parsed.success) return fail(400, "invalid");
  try {
    const booking = await store.findByCode(parsed.data.code);
    if (!booking || !phonesMatch(booking.phone, parsed.data.phone)) return fail(404, "not_found");
    if (booking.status === "cancelled") return json({ ok: true, booking: toPublicTicket(booking) });
    if (isPast(booking.date, booking.startMin)) return fail(409, "started");
    let done = await store.setStatus(booking.id, "cancelled", booking.status);
    if (!done) {
      const latest = await store.get(booking.id);
      if (!latest || !phonesMatch(latest.phone, parsed.data.phone)) return fail(404, "not_found");
      if (latest.status === "cancelled") return json({ ok: true, booking: toPublicTicket(latest) });
      done = await store.setStatus(latest.id, "cancelled", latest.status);
      if (!done) return json({ ok: true, booking: toPublicTicket(latest) });
    }
    log("info", "web_customer_cancelled", { id: done.id, code: done.code });
    after(() => notifyCustomerCancelled(done));
    return json({ ok: true, booking: toPublicTicket(done) });
  } catch (error) {
    log("error", "web_cancel_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
