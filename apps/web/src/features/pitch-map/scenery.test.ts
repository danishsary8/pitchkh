import { describe, expect, it } from "vitest";
import { wobble } from "./scenery";

describe("wobble", () => {
  it("is deterministic, small, and has at most two decimals", () => {
    const values = Array.from({ length: 500 }, (_, i) => wobble(i));
    expect(values).toEqual(Array.from({ length: 500 }, (_, i) => wobble(i)));
    for (const v of values) {
      expect(Math.abs(v)).toBeLessThanOrEqual(1.4);
      expect(Math.round(v * 100) / 100).toBe(v);
    }
    expect(new Set(values).size).toBeGreaterThan(100);
  });
});
