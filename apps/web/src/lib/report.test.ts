import { describe, expect, it } from "vitest";
import type { Booking } from "./booking-rules";
import { buildReport, change, rangeWindow, reportCsv } from "./report";

const b = (over: Partial<Booking>): Booking => ({
  id: "x", code: "PK-1", branch: "sen-sok", fieldId: "sen-sok-f1", date: "2026-12-01", startMin: 1080, endMin: 1170,
  status: "confirmed", name: "Dara", phone: "012", players: 10, note: "", priceUsd: 30, source: "customer",
  telegramUserId: null, telegramUsername: null, createdAt: "2026-11-30T00:00:00.000Z", noShow: false, seriesId: null, ...over,
});

describe("rangeWindow", () => {
  it("compares each range with the same length before it", () => {
    expect(rangeWindow("week", "2026-12-01")).toMatchObject({ from: "2026-11-25", to: "2026-12-01", prevFrom: "2026-11-18", prevTo: "2026-11-24" });
    expect(rangeWindow("6m", "2026-12-01")).toMatchObject({ from: "2026-07-01", prevFrom: "2026-01-01", prevTo: "2026-06-30", unit: "month" });
    expect(rangeWindow("year", "2026-03-15")).toMatchObject({ from: "2025-04-01", prevFrom: "2024-04-01" });
  });
});

describe("buildReport", () => {
  const rows = [
    b({}),
    b({ date: "2026-11-30", priceUsd: 20, source: "admin", startMin: 1140, endMin: 1200 }),
    b({ status: "pending" }),
    b({ status: "cancelled" }),
    b({ branch: "toul-kork", fieldId: "tk-f1", priceUsd: 50 }),
    b({ date: "2026-11-20", priceUsd: 40 }), // previous week
  ];

  it("counts only confirmed revenue and fills empty days", () => {
    const r = buildReport("week", "all", "2026-12-01", rows);
    expect(r.totals).toMatchObject({ revenueUsd: 100, bookings: 3, pending: 1, cancelled: 1, hours: 4 });
    expect(r.previous.revenueUsd).toBe(40);
    expect(r.buckets).toHaveLength(7);
    expect(r.buckets.at(-1)).toEqual({ key: "2026-12-01", revenueUsd: 80, bookings: 2 });
    expect(r.byBranch).toContainEqual({ branch: "toul-kork", revenueUsd: 50, bookings: 1 });
    expect(r.bySource).toEqual({ customer: 2, admin: 1 });
    expect(r.busiestHours[0]).toEqual({ hour: 18, bookings: 2 });
  });

  it("filters by branch and buckets a day by hour", () => {
    const r = buildReport("day", "sen-sok", "2026-12-01", rows);
    expect(r.totals.revenueUsd).toBe(30);
    expect(r.buckets).toHaveLength(24);
    expect(r.buckets[18]?.bookings).toBe(1);
  });

  it("buckets a year by month", () => {
    const r = buildReport("year", "all", "2026-12-01", rows);
    expect(r.buckets.map((x) => x.key)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(r.buckets.at(-2)?.revenueUsd).toBe(60);
  });
});

describe("change / csv", () => {
  it("has no percent when there is nothing before", () => {
    expect(change(10, 0)).toBeNull();
    expect(change(150, 100)).toBe(50);
  });
  it("quotes commas, includes no_show, and guards formulas", () => {
    const csv = reportCsv([b({ name: "=HYPERLINK(1)", note: "", phone: "012, 345", noShow: true })]);
    expect(csv).toContain("status,no_show,source");
    expect(csv).toContain("confirmed,yes,customer");
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain('"012, 345"');
  });
});

describe("no-shows", () => {
  it("earn nothing and are counted on their own", () => {
    const r = buildReport("week", "all", "2026-12-01", [b({}), b({ noShow: true, fieldId: "x2" })]);
    expect(r.totals).toMatchObject({ revenueUsd: 30, bookings: 1, noShows: 1 });
  });
});
