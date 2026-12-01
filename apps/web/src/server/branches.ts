import "server-only";
import { applySettings, liveBranches } from "@/lib/branch-settings";
import { type Branch, BRANCHES, findBranch } from "@/lib/branches";
import { log } from "./http";
import { getStore } from "./store";

/** A branch as the owner has set it up now: hours, prices and open pitches. Use for every rule and price. */
export async function liveBranch(slug: string): Promise<Branch | undefined> {
  const branch = findBranch(slug);
  if (!branch) return undefined;
  return applySettings(branch, (await getStore().getSettings())[slug]);
}

/** Every branch as set up now, for pages. Falls back to branches.ts if the database is unreachable. */
export async function liveBranchList(): Promise<readonly Branch[]> {
  try {
    return liveBranches(await getStore().getSettings());
  } catch (error) {
    log("error", "settings_read_failed", { error: String(error) });
    return BRANCHES;
  }
}
