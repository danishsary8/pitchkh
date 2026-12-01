import { revalidatePath } from "next/cache";
import { findBranch } from "@/lib/branches";
import { BranchSettings, settingsOf } from "@/lib/branch-settings";
import { fail, json, log, readJson } from "@/server/http";
import { getStore } from "@/server/store";
import { checkAdmin } from "@/server/telegram";

export const dynamic = "force-dynamic";

/**
 * PUT /api/admin/settings/:slug { open, close, fields: { [fieldId]: { price, peak, active } } }
 * Saves a branch's hours, prices and open pitches. Takes effect at once, no deploy.
 * Existing bookings keep the price they were made at.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const check = checkAdmin(request);
  if (!check.ok) return fail(check.reason === "not_admin" ? 403 : 401, check.reason);
  const { slug } = await params;
  const branch = findBranch(slug);
  if (!branch) return fail(404, "not_found");
  const parsed = BranchSettings.safeParse(await readJson(request, 16_000));
  if (!parsed.success) return fail(400, "invalid", { fields: parsed.error.issues.map((i) => i.message === "hours" || i.message === "peak" ? i.message : i.path.join(".")) });
  const known = new Set(branch.fields.map((f) => f.id));
  if (Object.keys(parsed.data.fields).some((id) => !known.has(id))) return fail(400, "unknown_field");
  try {
    // Fill in any pitch the request left out, so the row is always complete.
    const settings = settingsOf(branch, parsed.data);
    await getStore().saveSettings(slug, settings);
    // The home page shows hours and "from" prices; rebuild it now rather than within the minute.
    revalidatePath("/[locale]", "page");
    log("info", "settings_saved", { slug, by: check.user?.id ?? "local" });
    return json({ settings });
  } catch (error) {
    log("error", "settings_save_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
