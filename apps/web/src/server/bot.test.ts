import { beforeEach, describe, expect, it } from "vitest";
import { handleCallback, parseCommand, replyTo } from "./bot";
import { getStore } from "./store";

process.env.ADMIN_TELEGRAM_IDS = "111";
const NOW = new Date("2026-12-01T05:00:00Z"); // 12:00 in Phnom Penh
const base = { branch: "sen-sok", fieldId: "sen-sok-f1", name: "Sok <Dara>", phone: "012345678", players: 10, note: "", priceUsd: 25, source: "customer" as const, telegramUsername: null };

beforeEach(() => (globalThis as { __pitchkhBookings?: Map<string, unknown> }).__pitchkhBookings?.clear());

describe("parseCommand", () => {
  it("reads commands, with or without the bot's name", () => {
    expect(parseCommand("/today")).toBe("today");
    expect(parseCommand("/Today@PitchKHBot please")).toBe("today");
    expect(parseCommand("hello")).toBeNull();
    expect(parseCommand("/today2")).toBeNull();
  });
});

describe("replyTo", () => {
  it("keeps staff commands for staff", async () => {
    expect((await replyTo("/today", "222", getStore(), NOW))?.text).toContain("staff only");
    expect((await replyTo("/help", "222", getStore(), NOW))?.text).not.toContain("/pending");
    expect((await replyTo("/help", "111", getStore(), NOW))?.text).toContain("/pending");
    expect(await replyTo("just chatting", "111", getStore(), NOW)).toBeNull();
  });

  it("/today lists every branch's live bookings, escaped, with the confirmed total (excluding no-shows)", async () => {
    const store = getStore();
    await store.create({ ...base, date: "2026-12-01", startMin: 1080, endMin: 1140, status: "confirmed", telegramUserId: null });
    const ns = await store.create({ ...base, fieldId: "sen-sok-f3", date: "2026-12-01", startMin: 1080, endMin: 1140, status: "confirmed", telegramUserId: null });
    await store.setNoShow(ns.id, true);
    await store.create({ ...base, fieldId: "sen-sok-f2", date: "2026-12-01", startMin: 1080, endMin: 1140, status: "cancelled", telegramUserId: null });
    const reply = await replyTo("/today", "111", store, NOW);
    expect(reply?.text).toContain("2 bookings");
    expect(reply?.text).toContain("18:00–19:00");
    expect(reply?.text).toContain("Sok &lt;Dara&gt;");
    expect(reply?.text).toContain("Confirmed: $25");
    expect(reply?.buttons?.[0]?.[0]?.web_app?.url).toContain("/en/admin?date=2026-12-01");
  });

  it("/mybookings shows only the sender's upcoming bookings", async () => {
    const store = getStore();
    await store.create({ ...base, date: "2026-12-02", startMin: 600, endMin: 660, status: "pending", telegramUserId: "42" });
    await store.create({ ...base, fieldId: "sen-sok-f2", date: "2026-12-02", startMin: 600, endMin: 660, status: "confirmed", telegramUserId: "43" });
    const mine = await replyTo("/mybookings", "42", store, NOW);
    expect(mine?.text).toContain("2026-12-02");
    expect(mine?.text.match(/PK-/g)).toHaveLength(1);
    expect((await replyTo("/mybookings", "99", store, NOW))?.text).toContain("no upcoming");
  });

  it("/pending and /report answer staff", async () => {
    const store = getStore();
    await store.create({ ...base, date: "2026-12-03", startMin: 600, endMin: 660, status: "pending", telegramUserId: null });
    await store.create({ ...base, fieldId: "sen-sok-f2", date: "2026-12-01", startMin: 600, endMin: 660, status: "confirmed", telegramUserId: null });
    expect((await replyTo("/pending", "111", store, NOW))?.text).toContain("1 waiting");
    expect((await replyTo("/report", "111", store, NOW))?.text).toMatch(/Today<\/b>: \$25/);
  });
});

describe("handleCallback", () => {
  it("confirms and declines pending bookings for staff only", async () => {
    const store = getStore();
    const pending = await store.create({ ...base, date: "2026-12-02", startMin: 600, endMin: 660, status: "pending", telegramUserId: "42" });

    // Non-staff rejected.
    expect((await handleCallback(`confirm:${pending.id}`, "222", store)).changed).toBe(false);
    expect((await store.get(pending.id))?.status).toBe("pending");

    // Staff confirms.
    const confirmed = await handleCallback(`confirm:${pending.id}`, "111", store);
    expect(confirmed.changed).toBe(true);
    expect(confirmed.booking?.status).toBe("confirmed");
    expect((await store.get(pending.id))?.status).toBe("confirmed");

    // Second tap on already-confirmed booking is a safe no-op.
    const repeat = await handleCallback(`cancel:${pending.id}`, "111", store);
    expect(repeat.changed).toBe(false);
    expect(repeat.answer).toContain("already confirmed");
    expect((await store.get(pending.id))?.status).toBe("confirmed");
  });
});
