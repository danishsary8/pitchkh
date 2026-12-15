import { addDays, dateInPP } from "@pitchkh/shared";
import { randomUUID } from "node:crypto";
import { AdminBookingRequest, checkRules, priceFor, STAFF_GRACE_MIN } from "@/lib/booking-rules";
import { BRANCHES, findBranch, findField } from "@/lib/branches";
import { liveBranch } from "@/server/branches";
import { fail, json, log, readJson } from "@/server/http";
import { getStore, SlotTakenError } from "@/server/store";
import { checkAdmin } from "@/server/telegram";

export const dynamic = "force-dynamic";

const isValidIsoDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
};

/** GET /api/admin/bookings?branch=&date= → that day's bookings, every upcoming request still waiting, and each customer's past record by phoneKey. */
export async function GET(request: Request) {
  const check = checkAdmin(request);
  if (!check.ok) return fail(check.reason === "not_admin" ? 403 : 401, check.reason);
  const url = new URL(request.url);
  const branchParam = url.searchParams.get("branch");
  const branch = branchParam ? findBranch(branchParam) : BRANCHES[0];
  const date = url.searchParams.get("date") ?? "";
  if (!branch || !isValidIsoDate(date)) return fail(400, "invalid");
  try {
    const store = getStore();
    const [day, pending] = await Promise.all([store.listDay(branch.slug, date), store.listPending(dateInPP(new Date()))]);
    const history = await store.history([...day, ...pending].map((b) => b.phone));
    return json({ branch: branch.slug, date, day, pending, history });
  } catch (error) {
    log("error", "admin_list_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}

/**
 * POST /api/admin/bookings: staff enter a walk-in or phone booking. It is confirmed straight away.
 * With repeatWeeks > 1 the same pitch and time is booked every week; weeks already taken are skipped.
 */
export async function POST(request: Request) {
  const check = checkAdmin(request);
  if (!check.ok) return fail(check.reason === "not_admin" ? 403 : 401, check.reason);
  const parsed = AdminBookingRequest.safeParse(await readJson(request));
  if (!parsed.success) return fail(400, "invalid", { fields: parsed.error.issues.map((i) => i.path.join(".")) });
  const req = parsed.data;
  let branch;
  try {
    branch = await liveBranch(req.branch);
  } catch (error) {
    log("error", "settings_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
  const field = branch ? findField(branch, req.fieldId) : undefined;
  if (!branch || !field) return fail(400, "unknown_field");
  const ruleError = checkRules(branch, req, new Date(), STAFF_GRACE_MIN);
  if (ruleError) return fail(400, ruleError);
  const endMin = req.startMin + req.duration;
  const store = getStore();
  const seriesId = req.repeatWeeks > 1 ? randomUUID() : null;
  const make = (date: string) =>
    store.create({
      branch: branch.slug, fieldId: field.id, date, startMin: req.startMin, endMin, status: "confirmed",
      name: req.name, phone: req.phone, players: req.players, note: req.note, priceUsd: priceFor(field, req.startMin, endMin),
      source: "admin", telegramUserId: null, telegramUsername: null, seriesId,
    });
  try {
    // The first date must be free, as before. Later weeks that are taken are skipped and reported.
    const booking = await make(req.date);
    const skipped: string[] = [];
    let created = 1;
    for (let week = 1; week < req.repeatWeeks; week++) {
      const date = addDays(req.date, 7 * week);
      try {
        await make(date);
        created++;
      } catch (error) {
        if (!(error instanceof SlotTakenError)) {
          // Roll back already-created weeks so a transient DB error doesn't leave a half-created series.
          if (seriesId) await store.cancelSeries(seriesId, req.date).catch(() => undefined);
          throw error;
        }
        skipped.push(date);
      }
    }
    if (seriesId && created === 1) {
      // Every follow-up week was taken; keep this as a standalone booking instead of a 1-game series.
      try {
        await store.clearSeries(booking.id);
        booking.seriesId = null;
      } catch (error) {
        log("warn", "clear_series_failed", { id: booking.id, error: String(error) });
      }
    }
    log("info", "admin_booking_created", { id: booking.id, weeks: req.repeatWeeks, created, skipped: skipped.length, by: check.user?.id ?? "local" });
    return json({ booking, created, skipped }, 201);
  } catch (error) {
    if (error instanceof SlotTakenError) return fail(409, "slot_taken");
    log("error", "admin_booking_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
