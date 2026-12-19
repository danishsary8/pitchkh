import { after } from "next/server";
import { isPast } from "@/lib/booking-rules";
import { fail, json, log, rateLimitedDurable } from "@/server/http";
import { notifyCustomerCancelled } from "@/server/notify";
import { getStore, isUuid } from "@/server/store";
import { customerFromRequest } from "@/server/telegram";

export const dynamic = "force-dynamic";

/** DELETE /api/my/bookings/:id → the customer cancels their own booking before it starts. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const store = getStore();
  if (await rateLimitedDurable(store, request, "my-cancel", 20, 10 * 60_000)) return fail(429, "too_many");
  const me = customerFromRequest(request);
  if (!me) return fail(401, "not_in_telegram");
  const { id } = await params;
  if (!isUuid(id)) return fail(404, "not_found");
  try {
    const booking = await store.get(id);
    // Someone else's booking looks the same as a missing one.
    if (!booking || booking.telegramUserId !== me.id) return fail(404, "not_found");
    if (booking.status === "cancelled") return json({ ok: true });
    if (isPast(booking.date, booking.startMin)) return fail(409, "started");
    let done = await store.setStatus(id, "cancelled", booking.status);
    if (!done) {
      // Status may have changed concurrently (e.g. staff confirmed pending -> confirmed); re-check before giving up.
      const latest = await store.get(id);
      if (!latest || latest.telegramUserId !== me.id) return fail(404, "not_found");
      if (latest.status === "cancelled") return json({ ok: true });
      done = await store.setStatus(id, "cancelled", latest.status);
      if (!done) return json({ ok: true });
    }
    log("info", "customer_cancelled", { id, code: done.code });
    after(() => notifyCustomerCancelled(done));
    return json({ ok: true });
  } catch (error) {
    log("error", "my_cancel_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
