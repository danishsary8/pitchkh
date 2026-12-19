import { afterEach, describe, expect, it, vi } from "vitest";
import type { Booking } from "@/lib/booking-rules";
import { newBookingKeyboards, notifyNewBooking } from "./notify";

const booking: Booking = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "PK-TEST2",
  branch: "sen-sok",
  fieldId: "sen-sok-f2",
  date: "2026-11-28",
  startMin: 1080,
  endMin: 1140,
  status: "pending",
  name: "Sok <Dara>",
  phone: "012345678",
  players: 10,
  note: "",
  priceUsd: 26,
  source: "customer",
  telegramUserId: "42",
  telegramUsername: null,
  createdAt: "2026-11-27T00:00:00.000Z",
  noShow: false,
  seriesId: null,
};

type Sent = { chat_id: string; text: string; reply_markup?: { inline_keyboard: { text: string; url?: string }[][] } };

afterEach(() => vi.unstubAllGlobals());

describe("newBookingKeyboards", () => {
  it("offers 1-tap Confirm/Decline, each chat option with Open bookings, then Open bookings alone", () => {
    const keyboards = newBookingKeyboards(booking);
    expect(keyboards[0]?.[0]?.map((b) => b.callback_data)).toEqual([`confirm:${booking.id}`, `cancel:${booking.id}`]);
    expect(keyboards.map((k) => k[1]?.[0]?.text)).toEqual(["💬 Chat with customer", "💬 Chat (by phone number)", "📋 Open bookings"]);
    expect(keyboards[0]?.[1]?.[0]?.url).toBe("tg://user?id=42");
    expect(keyboards[0]?.[2]?.[0]?.web_app?.url).toContain("/en/admin?date=2026-11-28&branch=sen-sok");
  });
});

describe("notifyNewBooking", () => {
  it("falls back to the next button when Telegram refuses one, and escapes names", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
    process.env.ADMIN_TELEGRAM_IDS = "111";
    const sent: Sent[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body) as Sent;
        sent.push(body);
        // Telegram rejects the account link when the customer's privacy settings forbid it.
        const blocked = body.reply_markup?.inline_keyboard[1]?.[0]?.url?.startsWith("tg://");
        return new Response(blocked ? '{"ok":false,"description":"Bad Request: BUTTON_USER_PRIVACY_RESTRICTED"}' : '{"ok":true}', { status: blocked ? 400 : 200 });
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await notifyNewBooking(booking);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.reply_markup?.inline_keyboard[1]?.[0]?.url).toBe("https://t.me/+85512345678");
    expect(sent[1]?.text).toContain("Sok &lt;Dara&gt;");
  });
});

describe("receipt", () => {
  it("lines up the details in a monospaced block and escapes names", async () => {
    const { receiptText, receiptButtons } = await import("./notify");
    const text = receiptText({ ...booking, status: "confirmed" });
    expect(text).toContain("<pre>");
    expect(text).toContain("PK-TEST2");
    expect(text).toContain("18:00–19:00 (1h)");
    expect(text).toContain("Sok &lt;Dara&gt;");
    expect(text).not.toContain("<Dara>");
    expect(receiptButtons(booking).at(-1)?.[0]?.web_app?.url).toContain("/en/branch/sen-sok");
  });

  it("is sent to the customer on confirm, and only to Telegram customers", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_: string, init: { body: string }) => (sent.push(JSON.parse(init.body)), new Response("{}"))));
    const { notifyCustomer } = await import("./notify");
    await notifyCustomer({ ...booking, status: "confirmed" });
    await notifyCustomer({ ...booking, status: "confirmed", source: "admin" });
    await notifyCustomer({ ...booking, status: "confirmed", telegramUserId: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.chat_id).toBe("42");
    expect(sent[0]?.text).toContain("Booking confirmed");
  });
});

describe("notifyReminder", () => {
  it("sends one reminder with the game time to the customer", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_: string, init: { body: string }) => (sent.push(JSON.parse(init.body)), new Response("{}"))));
    const { notifyReminder } = await import("./notify");
    expect(await notifyReminder({ ...booking, status: "confirmed" })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toContain("Game today at 18:00");
  });
});

describe("notifyRequestReceived", () => {
  it("acknowledges a new booking request only for Telegram customers", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_: string, init: { body: string }) => (sent.push(JSON.parse(init.body)), new Response("{}"))));
    const { notifyRequestReceived } = await import("./notify");
    await notifyRequestReceived(booking);
    await notifyRequestReceived({ ...booking, source: "admin" });
    await notifyRequestReceived({ ...booking, telegramUserId: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.chat_id).toBe("42");
    expect(sent[0]?.text).toContain("Booking request sent");
  });
});
