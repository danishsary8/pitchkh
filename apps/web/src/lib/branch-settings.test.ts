import { describe, expect, it } from "vitest";
import { pitchesFor } from "./availability";
import { applySettings, BranchSettings, settingsOf } from "./branch-settings";
import { BRANCHES } from "./branches";

const branch = BRANCHES[0]!;

describe("branch settings", () => {
  it("falls back to branches.ts for anything not saved", () => {
    const s = settingsOf(branch, undefined);
    expect(s.open).toBe(branch.open);
    expect(s.fields[branch.fields[0]!.id]).toEqual({ price: branch.fields[0]!.pricePerHourUsd, peak: branch.fields[0]!.peakPricePerHourUsd, active: true });
    expect(applySettings(branch, undefined)).toBe(branch);
  });

  it("applies hours, prices and closed pitches", () => {
    const id = branch.fields[0]!.id;
    const live = applySettings(branch, { open: "07:00", close: "24:00", fields: { [id]: { price: 50, peak: 70, active: false } } });
    expect(live).toMatchObject({ open: "07:00", close: "24:00" });
    expect(live.fields[0]).toMatchObject({ pricePerHourUsd: 50, peakPricePerHourUsd: 70, status: "maintenance" });
    expect(live.fields[1]).toEqual(branch.fields[1]);
    expect(pitchesFor(live, null).map((f) => f.id)).not.toContain(id);
  });

  it("rejects short days, a peak below normal, and odd times", () => {
    const fields = { a: { price: 10, peak: 12, active: true } };
    expect(BranchSettings.safeParse({ open: "06:00", close: "22:00", fields }).success).toBe(true);
    expect(BranchSettings.safeParse({ open: "06:00", close: "06:30", fields }).success).toBe(false);
    expect(BranchSettings.safeParse({ open: "06:15", close: "22:00", fields }).success).toBe(false);
    expect(BranchSettings.safeParse({ open: "06:00", close: "22:00", fields: { a: { price: 10, peak: 8, active: true } } }).success).toBe(false);
    expect(BranchSettings.safeParse({ open: "06:00", close: "22:00", fields: { a: { price: 10.25, peak: 12, active: true } } }).success).toBe(false);
  });
});
