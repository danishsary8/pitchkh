import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCHEMA } from "./store";

const squash = (sql: string): string => sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();

describe("database schema", () => {
  it("db/schema.sql documents exactly what the app creates on start-up", () => {
    const file = readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8");
    const statements = file.split(";").map(squash).filter(Boolean);
    expect(statements).toEqual(SCHEMA.map(squash));
  });

  it("keeps overlapping live bookings out at the database level", () => {
    const table = SCHEMA.find((s) => s.includes("CREATE TABLE")) ?? "";
    expect(table).toMatch(/EXCLUDE USING gist \(\s*field_id WITH =, date WITH =, int4range\(start_min, end_min\) WITH &&\s*\) WHERE \(status <> 'cancelled'\)/);
  });
});

describe("reminders (memory store)", () => {
  it("finds confirmed games in the window and claims each once", async () => {
    const { getStore } = await import("./store");
    const store = getStore();
    const base = { branch: "sen-sok", date: "2030-01-01", name: "A", phone: "1", players: 10, note: "", priceUsd: 10, source: "customer" as const, telegramUserId: "7", telegramUsername: null };
    const a = await store.create({ ...base, fieldId: "r1", startMin: 600, endMin: 660, status: "confirmed" });
    await store.create({ ...base, fieldId: "r2", startMin: 600, endMin: 660, status: "pending" });
    await store.create({ ...base, fieldId: "r3", startMin: 900, endMin: 960, status: "confirmed" });
    expect((await store.dueReminders("2030-01-01", 500, 635)).map((b) => b.id)).toEqual([a.id]);
    expect(await store.claimReminder(a.id)).toBe(true);
    expect(await store.claimReminder(a.id)).toBe(false);
    expect(await store.dueReminders("2030-01-01", 500, 635)).toEqual([]);
    expect((await store.listByCustomer("7", "2030-01-01")).length).toBe(3);
  });
});

describe("customer history (memory store)", () => {
  it("counts played games and no-shows per phone, however it was typed", async () => {
    const { getStore } = await import("./store");
    const store = getStore();
    const base = { branch: "sen-sok", name: "B", players: 10, note: "", priceUsd: 10, source: "customer" as const, telegramUserId: null, telegramUsername: null, startMin: 600, endMin: 660 };
    await store.create({ ...base, fieldId: "h1", date: "2020-01-01", phone: "+855 12 999 111", status: "confirmed" });
    const ns = await store.create({ ...base, fieldId: "h2", date: "2020-01-02", phone: "012999111", status: "confirmed" });
    await store.setNoShow(ns.id, true);
    await store.create({ ...base, fieldId: "h3", date: "2020-01-03", phone: "012 999 111", status: "cancelled" });
    await store.create({ ...base, fieldId: "h4", date: "2099-01-01", phone: "012999111", status: "confirmed" });
    expect(await store.history(["012-999-111", ""])).toEqual({ "012999111": { visits: 1, noShows: 1 } });
  });
});

describe("durable rate limiting and code lookup (memory store)", () => {
  it("enforces max hits per bucket and resets when the window expires", async () => {
    const { getStore } = await import("./store");
    const store = getStore();
    expect(await store.hitRateLimit("test-bucket", 2, 1000)).toBe(false);
    expect(await store.hitRateLimit("test-bucket", 2, 1000)).toBe(false);
    expect(await store.hitRateLimit("test-bucket", 2, 1000)).toBe(true);
    // Different bucket is unaffected.
    expect(await store.hitRateLimit("other-bucket", 2, 1000)).toBe(false);
    // Window reset.
    expect(await store.hitRateLimit("exp-bucket", 1, -1)).toBe(false);
    expect(await store.hitRateLimit("exp-bucket", 1, 1000)).toBe(false);
  });

  it("finds a booking by code regardless of case", async () => {
    const { getStore } = await import("./store");
    const store = getStore();
    const created = await store.create({
      branch: "sen-sok", fieldId: "code-f1", date: "2030-05-01", startMin: 600, endMin: 660,
      status: "pending", name: "Lookup", phone: "012 345 678", players: 8, note: "", priceUsd: 20,
      source: "customer", telegramUserId: null, telegramUsername: null,
    });
    expect((await store.findByCode(created.code.toLowerCase()))?.id).toBe(created.id);
    expect(await store.findByCode("PK-ZZZZZ")).toBeNull();
  });
});
