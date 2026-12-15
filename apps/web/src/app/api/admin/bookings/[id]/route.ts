import { after } from "next/server";
import { z } from "zod";
import { BOOKING_STATUSES, isPast } from "@/lib/booking-rules";
import { findField } from "@/lib/branches";
import { liveBranch } from "@/server/branches";
import { fail, json, log, readJson } from "@/server/http";
import { notifyCustomer } from "@/server/notify";
import { getStore, isUuid, SlotTakenError } from "@/server/store";
import { checkAdmin } from "@/server/telegram";

export const dynamic = "force-dynamic";

const Body = z.union([z.object({ status: z.enum(BOOKING_STATUSES), series: z.boolean().optional() }), z.object({ noShow: z.boolean() })]);

/** PATCH /api/admin/bookings/:id { status } → confirm, cancel, or put a cancelled booking back. { noShow } → mark or unmark a no-show. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const check = checkAdmin(request);
  if (!check.ok) return fail(check.reason === "not_admin" ? 403 : 401, check.reason);
  const { id } = await params;
  if (!isUuid(id)) return fail(404, "not_found");
  const parsed = Body.safeParse(await readJson(request));
  if (!parsed.success) return fail(400, "invalid");
  try {
    const store = getStore();
    const before = await store.get(id);
    if (!before) return fail(404, "not_found");
    if ("noShow" in parsed.data) {
      // Only a confirmed game that has started can be a no-show.
      if (parsed.data.noShow && (before.status !== "confirmed" || !isPast(before.date, before.startMin))) return fail(409, "not_started");
      const marked = await store.setNoShow(id, parsed.data.noShow);
      if (!marked) return fail(409, "not_started");
      log("info", "booking_no_show", { id, noShow: marked.noShow, by: check.user?.id ?? "local" });
      return json({ booking: marked });
    }
    if (parsed.data.series && parsed.data.status === "cancelled" && before.seriesId) {
      // This game and every later one in the weekly series.
      const cancelled = await store.cancelSeries(before.seriesId, before.date);
      log("info", "series_cancelled", { series: before.seriesId, count: cancelled.length, by: check.user?.id ?? "local" });
      return json({ booking: { ...before, status: "cancelled", noShow: false }, cancelled: cancelled.length });
    }
    if (before.status === parsed.data.status) return json({ booking: before });
    if (before.status === "confirmed" && parsed.data.status === "pending") return fail(409, "invalid_transition");
    if (before.status === "cancelled" && parsed.data.status !== "cancelled") {
      if (isPast(before.date, before.startMin)) return fail(409, "past");
      const branch = await liveBranch(before.branch);
      const field = branch ? findField(branch, before.fieldId) : undefined;
      if (!field || field.status !== "active") return fail(409, "unknown_field");
    }
    const booking = await store.setStatus(id, parsed.data.status, before.status);
    if (!booking) {
      // Another request changed the status concurrently; idempotent only if it reached the requested status.
      const latest = await store.get(id);
      if (!latest) return fail(404, "not_found");
      if (latest.status === parsed.data.status) return json({ booking: latest });
      return fail(409, "conflict", { booking: latest });
    }
    log("info", "booking_status", { id, from: before.status, to: booking.status, by: check.user?.id ?? "local" });
    after(() => notifyCustomer(booking));
    return json({ booking });
  } catch (error) {
    if (error instanceof SlotTakenError) return fail(409, "slot_taken");
    log("error", "booking_status_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
