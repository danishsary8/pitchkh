import { z } from "zod";
import { BRANCHES, type Branch } from "./branches";

/**
 * What the owner can change from the Settings screen without a deploy:
 * opening hours, each pitch's prices, and whether a pitch is open.
 * Names, photos and the pitch list itself still live in branches.ts.
 * Stored as overrides: anything not set falls back to branches.ts.
 */

const time = z.string().regex(/^([01]\d|2[0-3]):[03]0$|^24:00$/);
const usd = z.number().min(0).max(1000).multipleOf(0.5);

export const FieldSettings = z.object({ price: usd, peak: usd, active: z.boolean() });
export type FieldSettings = z.infer<typeof FieldSettings>;

export const BranchSettings = z
  .object({ open: time, close: time, fields: z.record(z.string(), FieldSettings) })
  .refine((s) => minutes(s.close) - minutes(s.open) >= 60, { message: "hours", path: ["close"] })
  .refine((s) => Object.values(s.fields).every((f) => f.peak >= f.price), { message: "peak", path: ["fields"] });
export type BranchSettings = z.infer<typeof BranchSettings>;

/** Saved overrides, by branch slug. */
export type AllSettings = Record<string, BranchSettings>;

const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** A branch's current settings: the saved ones, or branches.ts for anything unsaved. */
export function settingsOf(branch: Branch, saved: BranchSettings | undefined): BranchSettings {
  return {
    open: saved?.open ?? branch.open,
    close: saved?.close ?? branch.close,
    fields: Object.fromEntries(
      branch.fields.map((f) => {
        const s = saved?.fields[f.id];
        return [f.id, { price: s?.price ?? f.pricePerHourUsd, peak: s?.peak ?? f.peakPricePerHourUsd, active: s?.active ?? f.status === "active" }];
      }),
    ),
  };
}

/** The branch with its saved settings applied. Unknown pitch ids in the saved data are ignored. */
export function applySettings(branch: Branch, saved: BranchSettings | undefined): Branch {
  if (!saved) return branch;
  const s = settingsOf(branch, saved);
  return {
    ...branch,
    open: s.open,
    close: s.close,
    fields: branch.fields.map((f) => {
      const fs = s.fields[f.id] as FieldSettings;
      return { ...f, pricePerHourUsd: fs.price, peakPricePerHourUsd: fs.peak, status: fs.active ? "active" : "maintenance" };
    }),
  };
}

export const liveBranches = (saved: AllSettings): Branch[] => BRANCHES.map((b) => applySettings(b, saved[b.slug]));
