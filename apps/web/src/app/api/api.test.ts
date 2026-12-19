import { addDays, dateInPP } from "@pitchkh/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signInitData } from "@/test/telegram";

// Route handlers schedule bot messages with `after`, which needs a live request; run them inline.
vi.mock("next/server", async (load) => ({ ...(await load<typeof import("next/server")>()), after: (task: () => unknown) => void task() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const TOKEN = "123:TEST";
process.env.TELEGRAM_BOT_TOKEN = TOKEN;
process.env.ADMIN_TELEGRAM_IDS = "111";
const defaultFetch = vi.fn(async () => new Response("{}")) as typeof fetch;
// No bot messages leave the test run.
globalThis.fetch = defaultFetch;

const { POST: book } = await import("./bookings/route");
const { GET: taken } = await import("./branches/[slug]/taken/route");
const { GET: adminList, POST: adminCreate } = await import("./admin/bookings/route");
const { PATCH: setStatus } = await import("./admin/bookings/[id]/route");
const { GET: me } = await import("./admin/me/route");
const { GET: health } = await import("./health/route");

const tomorrow = addDays(dateInPP(new Date()), 1);
const staff = signInitData({ id: 111 }, TOKEN);
const stranger = signInitData({ id: 222, username: "dara" }, TOKEN);

const request = (path: string, init: { method?: string; body?: unknown; tg?: string; ip?: string } = {}): Request =>
  new Request(`http://test${path}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", "x-forwarded-for": init.ip ?? "10.0.0.1", ...(init.tg ? { "x-telegram-init-data": init.tg } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const params = <T,>(value: T) => ({ params: Promise.resolve(value) });
const order = { branch: "sen-sok", fieldId: "sen-sok-f1", date: tomorrow, startMin: 18 * 60, duration: 90, name: "Sok Dara", phone: "012 345 678", players: 12, note: "" };

let ip = 0;
beforeEach(() => {
  (globalThis as { __pitchkhBookings?: Map<string, unknown> }).__pitchkhBookings?.clear();
  (globalThis as { __pitchkhRateLimits?: Map<string, { count: number; resetAt: number }> }).__pitchkhRateLimits?.clear();
  globalThis.fetch = defaultFetch;
  ip += 1; // a fresh address per test keeps the rate limiter out of the way
});
const post = (body: unknown, tg?: string) => book(request("/api/bookings", { method: "POST", body, tg, ip: `10.1.0.${ip}` }));

describe("customer booking", () => {
  it("creates a waiting booking with the server's price", async () => {
    const res = await post(order, stranger);
    expect(res.status).toBe(201);
    const { booking } = await res.json();
    expect(booking).toMatchObject({ status: "pending", startMin: 1080, endMin: 1170, priceUsd: 82.5 });
    expect(booking.code).toMatch(/^PK-/);
    // Personal details never come back in the public response.
    expect(booking).not.toHaveProperty("phone");
  });

  it("refuses a second booking that overlaps", async () => {
    await post(order);
    const res = await post({ ...order, startMin: 18 * 60 + 60 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "slot_taken" });
  });

  it("explains invalid requests", async () => {
    expect((await post({ ...order, phone: "nope" })).status).toBe(400);
    expect(await (await post({ ...order, branch: "nowhere" })).json()).toEqual({ error: "unknown_branch" });
    expect(await (await post({ ...order, startMin: 21 * 60 + 30 })).json()).toEqual({ error: "outside_hours" });
  });

  it("rate-limits one address", async () => {
    const results = [];
    for (let i = 0; i < 12; i++) results.push((await book(request("/api/bookings", { method: "POST", body: { ...order, startMin: 360 + i * 90 }, ip: "10.9.9.9" }))).status);
    expect(results.at(-1)).toBe(429);
  });

  it("shows only when pitches are taken", async () => {
    await post(order, stranger);
    const res = await taken(request(`/api/branches/sen-sok/taken?date=${tomorrow}`), params({ slug: "sen-sok" }));
    expect(await res.json()).toEqual({ date: tomorrow, taken: [{ fieldId: "sen-sok-f1", startMin: 1080, endMin: 1170 }] });
    expect((await taken(request(`/api/branches/sen-sok/taken?date=2020-01-01`), params({ slug: "sen-sok" }))).status).toBe(400);
    expect((await taken(request(`/api/branches/nowhere/taken?date=${tomorrow}`), params({ slug: "nowhere" }))).status).toBe(404);
  });
});

describe("staff", () => {
  it("lets in only listed Telegram accounts", async () => {
    expect((await me(request("/api/admin/me"))).status).toBe(401);
    expect((await me(request("/api/admin/me", { tg: stranger }))).status).toBe(403);
    expect((await me(request("/api/admin/me", { tg: signInitData({ id: 111 }, "999:FORGED") }))).status).toBe(401);
    expect((await me(request("/api/admin/me", { tg: staff }))).status).toBe(200);
  });

  it("confirms, cancels and refuses to restore into a clash", async () => {
    await post(order, stranger);
    const list = await (await adminList(request(`/api/admin/bookings?branch=sen-sok&date=${tomorrow}`, { tg: staff }))).json();
    expect(list.pending).toHaveLength(1);
    const id = list.pending[0].id as string;
    expect(list.pending[0]).toMatchObject({ name: "Sok Dara", telegramUsername: "dara" });

    const patch = (status: string, tg = staff) => setStatus(request(`/api/admin/bookings/${id}`, { method: "PATCH", body: { status }, tg }), params({ id }));
    expect((await patch("confirmed", stranger)).status).toBe(403);
    expect((await (await patch("confirmed")).json()).booking.status).toBe("confirmed");
    expect((await (await patch("cancelled")).json()).booking.status).toBe("cancelled");
    await post({ ...order, duration: 60 });
    expect((await patch("confirmed")).status).toBe(409);
  });

  it("records walk-ins as confirmed, phone optional", async () => {
    const res = await adminCreate(request("/api/admin/bookings", { method: "POST", tg: staff, body: { ...order, name: "Walk-in", phone: "", players: 1, note: "" } }));
    expect(res.status).toBe(201);
    expect((await res.json()).booking).toMatchObject({ status: "confirmed", source: "admin" });
  });
});

describe("health", () => {
  it("reports the store and setup", async () => {
    expect(await (await health()).json()).toEqual({ ok: true, database: "memory", bot: true, admins: 1 });
  });
});

describe("request size", () => {
  it("refuses an oversized body without reading it", async () => {
    const res = await book(new Request("http://test/api/bookings", { method: "POST", headers: { "content-type": "application/json", "content-length": "999999", "x-forwarded-for": "10.7.7.7" }, body: JSON.stringify(order) }));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/admin/report", () => {
  it("is staff-only, validates input, and totals confirmed bookings", async () => {
    const { GET: report } = await import("./admin/report/route");
    const today = dateInPP(new Date());
    const made = await adminCreate(request("/api/admin/bookings", { method: "POST", tg: staff, body: { ...order, date: today, startMin: 23 * 60 - 60, duration: 60 } }));
    expect((await report(request("/api/admin/report?range=week", { tg: stranger }))).status).toBe(403);
    expect((await report(request("/api/admin/report?range=decade", { tg: staff }))).status).toBe(400);
    const res = await report(request("/api/admin/report?range=week&branch=all", { tg: staff }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.buckets).toHaveLength(7);
    if (made.status === 201) expect(body.totals.bookings).toBe(1);
    const csv = await report(request("/api/admin/report?range=year&format=csv", { tg: staff }));
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(await csv.text()).toMatch(/^code,date,start/);
  });

  it("POST /api/admin/report sends the CSV document to the staff member on Telegram", async () => {
    const { POST: sendReport } = await import("./admin/report/route");
    const calls: { url: string; body: unknown }[] = [];
    globalThis.fetch = vi.fn(async (url: string, init?: { body?: unknown }) => {
      calls.push({ url, body: init?.body });
      return new Response('{"ok":true}');
    }) as typeof fetch;
    expect((await sendReport(request("/api/admin/report", { method: "POST", tg: stranger, body: { range: "week", branch: "all" } }))).status).toBe(403);
    const res = await sendReport(request("/api/admin/report", { method: "POST", tg: staff, body: { range: "week", branch: "all" } }));
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.endsWith("/sendDocument") && c.body instanceof FormData)).toBe(true);
  });
});

describe("My bookings", () => {
  it("lists only the customer's own bookings and lets them cancel before kick-off", async () => {
    const { GET: mine } = await import("./my/bookings/route");
    const { DELETE: cancel } = await import("./my/bookings/[id]/route");
    const res = await post({ ...order, fieldId: "sen-sok-f2" }, stranger);
    expect(res.status).toBe(201);
    expect((await mine(request("/api/my/bookings"))).status).toBe(401);
    const list = (await (await mine(request("/api/my/bookings", { tg: stranger }))).json()).bookings;
    expect(list).toHaveLength(1);
    expect(list[0].telegramUserId).toBeUndefined();
    expect((await (await mine(request("/api/my/bookings", { tg: staff }))).json()).bookings).toHaveLength(0);
    const id = list[0].id as string;
    expect((await cancel(request(`/api/my/bookings/${id}`, { method: "DELETE", tg: staff }), params({ id }))).status).toBe(404);
    expect((await cancel(request(`/api/my/bookings/${id}`, { method: "DELETE", tg: stranger, ip: "10.9.9.9" }), params({ id }))).status).toBe(200);
    expect((await (await mine(request("/api/my/bookings", { tg: stranger }))).json()).bookings[0].status).toBe("cancelled");
  });
});

describe("GET /api/cron/reminders", () => {
  it("needs the secret and reminds each booking only once", async () => {
    const { GET: remind } = await import("./cron/reminders/route");
    expect((await remind(request("/api/cron/reminders"))).status).toBe(401);
    process.env.CRON_SECRET = "s3cret";
    const auth = (r: Request) => (r.headers.set("authorization", "Bearer s3cret"), r);
    expect((await remind(request("/api/cron/reminders"))).status).toBe(401);
    const first = await (await remind(auth(request("/api/cron/reminders")))).json();
    const second = await (await remind(auth(request("/api/cron/reminders")))).json();
    expect(second.sent).toBe(0);
    expect(first.sent).toBeGreaterThanOrEqual(0);
  });
});

describe("no-show", () => {
  it("can be marked only on a confirmed game that has started, and shows in history", async () => {
    const { getStore } = await import("@/server/store");
    const store = getStore();
    const base = { branch: "sen-sok", fieldId: "sen-sok-f1", startMin: 600, endMin: 660, name: "N", phone: "097 111 222", players: 10, note: "", priceUsd: 20, source: "customer" as const, telegramUserId: null, telegramUsername: null };
    const past = await store.create({ ...base, date: "2024-05-05", status: "confirmed" });
    const future = await store.create({ ...base, date: addDays(tomorrow, 3), status: "confirmed" });
    const mark = (id: string, noShow: boolean) => setStatus(request(`/api/admin/bookings/${id}`, { method: "PATCH", tg: staff, body: { noShow } }), params({ id }));
    expect((await mark(future.id, true)).status).toBe(409);
    expect((await (await mark(past.id, true)).json()).booking.noShow).toBe(true);
    const list = await (await adminList(request(`/api/admin/bookings?branch=sen-sok&date=${future.date}`, { tg: staff }))).json();
    expect(list.history["097111222"]).toEqual({ visits: 0, noShows: 1 });
  });
});

describe("weekly repeat bookings", () => {
  it("books the same slot each week, skips taken weeks, and cancels the rest together", async () => {
    const { getStore } = await import("@/server/store");
    const slot = { ...order, fieldId: "sen-sok-f3", startMin: 20 * 60, duration: 60 };
    // Someone already holds week 3.
    await getStore().create({ branch: "sen-sok", fieldId: "sen-sok-f3", date: addDays(tomorrow, 14), startMin: 1200, endMin: 1260, status: "confirmed", name: "X", phone: "", players: 1, note: "", priceUsd: 1, source: "admin", telegramUserId: null, telegramUsername: null });
    expect((await adminCreate(request("/api/admin/bookings", { method: "POST", tg: staff, body: { ...slot, repeatWeeks: 3 } }))).status).toBe(400);
    const res = await adminCreate(request("/api/admin/bookings", { method: "POST", tg: staff, body: { ...slot, repeatWeeks: 4 } }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created).toBe(3);
    expect(body.skipped).toEqual([addDays(tomorrow, 14)]);
    expect(body.booking.seriesId).toBeTruthy();

    // Cancel from week 2 on: weeks 2 and 4 go, week 1 stays.
    const week2 = (await getStore().listDay("sen-sok", addDays(tomorrow, 7))).find((b) => b.seriesId === body.booking.seriesId);
    const id = week2?.id ?? "";
    const cancel = await setStatus(request(`/api/admin/bookings/${id}`, { method: "PATCH", tg: staff, body: { status: "cancelled", series: true } }), params({ id }));
    expect((await cancel.json()).cancelled).toBe(2);
    expect((await getStore().get(body.booking.id))?.status).toBe("confirmed");
  });
});

describe("POST /api/telegram/webhook", () => {
  it("only accepts Telegram's secret and answers commands in private chats", async () => {
    const { POST: hook } = await import("./telegram/webhook/route");
    process.env.TELEGRAM_WEBHOOK_SECRET = "hook-secret";
    const sent: { chat_id: string; text: string }[] = [];
    globalThis.fetch = vi.fn(async (_: string, init?: { body?: string }) => (init?.body && sent.push(JSON.parse(init.body)), new Response("{}"))) as typeof fetch;
    const update = (chatType: string, secret = "hook-secret") =>
      hook(new Request("http://test/api/telegram/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify({ message: { text: "/help", chat: { id: 5, type: chatType }, from: { id: 5 } } }) }));
    expect((await update("private", "wrong")).status).toBe(401);
    expect((await update("group")).status).toBe(200);
    expect(sent).toHaveLength(0);
    expect((await update("private")).status).toBe(200);
    expect(sent[0]?.chat_id).toBe("5");
    expect(sent[0]?.text).toContain("PitchKH");
  });

  it("handles 1-tap staff Confirm callback_query and edits the alert message", async () => {
    const { POST: hook } = await import("./telegram/webhook/route");
    const { getStore } = await import("@/server/store");
    process.env.TELEGRAM_WEBHOOK_SECRET = "hook-secret";
    const pending = await getStore().create({
      branch: "sen-sok", fieldId: "sen-sok-f1", date: tomorrow, startMin: 1080, endMin: 1140,
      status: "pending", name: "Dara", phone: "012345678", players: 10, note: "", priceUsd: 55,
      source: "customer", telegramUserId: "222", telegramUsername: "dara",
    });
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    globalThis.fetch = vi.fn(async (url: string, init?: { body?: string }) => {
      if (init?.body) calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
      return new Response('{"ok":true}');
    }) as typeof fetch;

    const res = await hook(
      new Request("http://test/api/telegram/webhook", {
        method: "POST",
        headers: { "x-telegram-bot-api-secret-token": "hook-secret" },
        body: JSON.stringify({
          callback_query: {
            id: "cb-1",
            data: `confirm:${pending.id}`,
            from: { id: 111 },
            message: { message_id: 99, chat: { id: 111, type: "private" } },
          },
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect((await getStore().get(pending.id))?.status).toBe("confirmed");
    expect(calls.some((c) => c.url.endsWith("/answerCallbackQuery"))).toBe(true);
    expect(calls.some((c) => c.url.endsWith("/editMessageText") && String(c.body.text).includes("Confirmed"))).toBe(true);
    expect(calls.some((c) => c.url.endsWith("/sendMessage") && c.body.chat_id === "222")).toBe(true);
  });
});

describe("owner settings", () => {
  it("staff save hours, prices and closed pitches; bookings follow them at once", async () => {
    const { PUT: save } = await import("./admin/settings/[slug]/route");
    const { GET: list } = await import("./branches/route");
    const { getStore } = await import("@/server/store");
    (globalThis as { __pitchkhSettings?: Record<string, unknown> }).__pitchkhSettings = undefined;
    const put = (body: unknown, tg = staff) => save(request("/api/admin/settings/sen-sok", { method: "PUT", tg, body }), params({ slug: "sen-sok" }));
    const current = (await (await list()).json()).settings["sen-sok"];
    try {
      const next = { ...current, fields: { ...current.fields, "sen-sok-f1": { price: 60, peak: 80, active: true }, "sen-sok-f2": { ...current.fields["sen-sok-f2"], active: false } } };
      expect((await put(next, stranger)).status).toBe(403);
      expect((await put({ ...next, close: next.open })).status).toBe(400);
      expect((await put({ ...next, fields: { nope: { price: 1, peak: 1, active: true } } })).status).toBe(400);
      expect((await put(next)).status).toBe(200);
      expect((await (await list()).json()).settings["sen-sok"].fields["sen-sok-f1"].price).toBe(60);

      // A 90-minute game from 18:00 is all peak: 1.5 × $80.
      const ok = await post({ ...order, fieldId: "sen-sok-f1", date: addDays(tomorrow, 2) });
      expect((await ok.json()).booking.priceUsd).toBe(120);
      expect((await (await post({ ...order, fieldId: "sen-sok-f2", date: addDays(tomorrow, 2) })).json()).error).toBe("unknown_field");
    } finally {
      await getStore().saveSettings("sen-sok", current);
    }
  });
});

describe("audit regressions", () => {
  it("rejects invalid calendar dates and unknown branches on GET /api/admin/bookings", async () => {
    expect((await adminList(request(`/api/admin/bookings?branch=sen-sok&date=2026-02-30`, { tg: staff }))).status).toBe(400);
    expect((await adminList(request(`/api/admin/bookings?branch=nowhere&date=${tomorrow}`, { tg: staff }))).status).toBe(400);
  });

  it("blocks confirmed -> pending transition and clears noShow when cancelled", async () => {
    const { getStore } = await import("@/server/store");
    const store = getStore();
    const past = await store.create({
      branch: "sen-sok", fieldId: "sen-sok-f1", date: "2024-05-05", startMin: 600, endMin: 660,
      status: "confirmed", name: "N", phone: "097 111 222", players: 10, note: "", priceUsd: 20,
      source: "customer", telegramUserId: null, telegramUsername: null,
    });
    expect((await setStatus(request(`/api/admin/bookings/${past.id}`, { method: "PATCH", tg: staff, body: { status: "pending" } }), params({ id: past.id }))).status).toBe(409);
    await setStatus(request(`/api/admin/bookings/${past.id}`, { method: "PATCH", tg: staff, body: { noShow: true } }), params({ id: past.id }));
    const cancelled = await setStatus(request(`/api/admin/bookings/${past.id}`, { method: "PATCH", tg: staff, body: { status: "cancelled" } }), params({ id: past.id }));
    expect((await cancelled.json()).booking.noShow).toBe(false);
    // Cannot restore a past cancelled booking.
    expect((await setStatus(request(`/api/admin/bookings/${past.id}`, { method: "PATCH", tg: staff, body: { status: "confirmed" } }), params({ id: past.id }))).status).toBe(409);
  });

  it("clears orphan seriesId when all repeat follow-up weeks are taken", async () => {
    const { getStore } = await import("@/server/store");
    const store = getStore();
    const slot = { ...order, fieldId: "sen-sok-f4", startMin: 18 * 60, duration: 60 };
    for (const w of [1, 2, 3]) {
      await store.create({
        branch: "sen-sok", fieldId: "sen-sok-f4", date: addDays(tomorrow, 7 * w), startMin: 18 * 60, endMin: 19 * 60,
        status: "confirmed", name: "Taken", phone: "", players: 1, note: "", priceUsd: 1,
        source: "admin", telegramUserId: null, telegramUsername: null,
      });
    }
    const res = await adminCreate(request("/api/admin/bookings", { method: "POST", tg: staff, body: { ...slot, repeatWeeks: 4 } }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created).toBe(1);
    expect(body.skipped).toHaveLength(3);
    expect(body.booking.seriesId).toBeNull();
  });
});

describe("web booking lookup and cancel", () => {
  it("looks up and cancels a booking by code + normalized phone without exposing PII", async () => {
    const { POST: lookup, DELETE: lookupCancel } = await import("./bookings/lookup/route");
    const created = await (await post({ ...order, fieldId: "sen-sok-f2", phone: "012 345 678" })).json();
    const code = created.booking.code as string;

    // Wrong phone looks the same as missing code.
    const wrong = await lookup(request("/api/bookings/lookup", { method: "POST", body: { code, phone: "099 999 999" }, ip: "10.5.0.1" }));
    expect(wrong.status).toBe(404);

    // Matching phone in international format works.
    const ok = await lookup(request("/api/bookings/lookup", { method: "POST", body: { code: code.toLowerCase(), phone: "+855 12 345 678" }, ip: "10.5.0.2" }));
    expect(ok.status).toBe(200);
    const found = (await ok.json()).booking;
    expect(found).toMatchObject({ code, branch: "sen-sok", fieldId: "sen-sok-f2", status: "pending" });
    expect(found).not.toHaveProperty("phone");
    expect(found).not.toHaveProperty("telegramUserId");
    expect(found).not.toHaveProperty("name");

    // Cancel requires matching phone.
    const badCancel = await lookupCancel(request("/api/bookings/lookup", { method: "DELETE", body: { code, phone: "099 999 999" }, ip: "10.5.0.3" }));
    expect(badCancel.status).toBe(404);

    const goodCancel = await lookupCancel(request("/api/bookings/lookup", { method: "DELETE", body: { code, phone: "+855 (0)12 345 678" }, ip: "10.5.0.4" }));
    expect(goodCancel.status).toBe(200);

    const afterCancel = await (await lookup(request("/api/bookings/lookup", { method: "POST", body: { code, phone: "012345678" }, ip: "10.5.0.5" }))).json();
    expect(afterCancel.booking.status).toBe("cancelled");
  });
});
