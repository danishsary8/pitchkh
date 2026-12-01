import { BRANCHES } from "@/lib/branches";
import { settingsOf } from "@/lib/branch-settings";
import { fail, json, log } from "@/server/http";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";

/** GET /api/branches → each branch's current hours, prices and open pitches, by slug. Public. */
export async function GET() {
  try {
    const saved = await getStore().getSettings();
    return json({ settings: Object.fromEntries(BRANCHES.map((b) => [b.slug, settingsOf(b, saved[b.slug])])) });
  } catch (error) {
    log("error", "settings_list_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
