import { dateInPP } from "@pitchkh/shared";
import { timingSafeEqual } from "node:crypto";
import { fail, json, log } from "@/server/http";
import { notifyReminder } from "@/server/notify";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";

/** How far ahead a reminder goes out. Runs every 15 minutes, so each game gets one between 2h and 2h15 ahead. */
export const REMIND_AHEAD_MIN = 135;

const authorized = (request: Request): boolean => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
};

/**
 * GET /api/cron/reminders (Authorization: Bearer $CRON_SECRET)
 * Sends a Telegram reminder for each confirmed game starting in the next ~2 hours.
 * Safe to call as often as you like: each booking is reminded once.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return fail(401, "unauthorized");
  const now = new Date();
  const today = dateInPP(now);
  const pp = new Date(now.getTime() + 7 * 3600_000);
  const nowMin = pp.getUTCHours() * 60 + pp.getUTCMinutes();
  try {
    const store = getStore();
    // Games after midnight are left for the next day's runs; nobody needs a 2am reminder at midnight.
    const due = await store.dueReminders(today, nowMin, nowMin + REMIND_AHEAD_MIN);
    let sent = 0;
    const BATCH = 5;
    for (let i = 0; i < due.length; i += BATCH) {
      const results = await Promise.all(
        due.slice(i, i + BATCH).map(async (b) => {
          if (!b.telegramUserId || b.source !== "customer") return false;
          if (!(await store.claimReminder(b.id))) return false;
          const ok = await notifyReminder(b);
          if (!ok) await store.unclaimReminder(b.id);
          return ok;
        }),
      );
      sent += results.filter(Boolean).length;
    }
    log("info", "reminders_run", { due: due.length, sent });
    return json({ due: due.length, sent });
  } catch (error) {
    log("error", "reminders_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
