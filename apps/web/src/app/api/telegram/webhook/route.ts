import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { siteUrl } from "@/lib/site";
import { handleCallback, replyTo } from "@/server/bot";
import { fail, json, log, readJson } from "@/server/http";
import { bookingAlertText, notifyCustomer } from "@/server/notify";
import { getStore } from "@/server/store";
import { answerCallbackQuery, editMessageText, sendMessage } from "@/server/telegram";

export const dynamic = "force-dynamic";

const fromTelegram = (request: Request): boolean => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
};

interface Update {
  message?: { text?: unknown; chat?: { id?: number; type?: string }; from?: { id?: number } };
  callback_query?: {
    id?: string;
    data?: unknown;
    from?: { id?: number };
    message?: { message_id?: number; chat?: { id?: number; type?: string } };
  };
}

/**
 * POST /api/telegram/webhook: Telegram delivers chat messages and inline button
 * taps here. Telegram signs each call with TELEGRAM_WEBHOOK_SECRET. Always
 * answers 200, or Telegram retries the same update over and over.
 */
export async function POST(request: Request) {
  if (!fromTelegram(request)) return fail(401, "unauthorized");
  const update = (await readJson(request, 32_000)) as Update | null;

  // 1-tap Confirm / Decline from staff new-booking alerts (private chats only).
  const cb = update?.callback_query;
  if (cb?.id && typeof cb.data === "string" && cb.from?.id && cb.message?.chat?.type === "private") {
    try {
      const result = await handleCallback(cb.data, String(cb.from.id), getStore());
      await answerCallbackQuery(cb.id, result.answer);
      const chatId = cb.message.chat.id;
      const messageId = cb.message.message_id;
      if (result.booking && result.booking.status !== "pending" && chatId && messageId) {
        const statusLine =
          result.booking.status === "confirmed"
            ? "✅ <b>Confirmed</b>"
            : result.changed
              ? "❌ <b>Declined</b>"
              : "❌ <b>Cancelled</b>";
        await editMessageText(String(chatId), messageId, bookingAlertText(result.booking, statusLine), [
          [{ text: "📋 Open bookings", web_app: { url: `${siteUrl}/en/admin?date=${result.booking.date}&branch=${result.booking.branch}` } }],
        ]);
      }
      if (result.changed && result.booking) {
        const booking = result.booking;
        log("info", "booking_status", { id: booking.id, from: "pending", to: booking.status, by: String(cb.from.id), via: "telegram_callback" });
        after(() => notifyCustomer(booking));
      }
    } catch (error) {
      log("error", "bot_callback_failed", { error: String(error) });
      await answerCallbackQuery(cb.id, "Something went wrong. Please open the app.");
    }
    return json({ ok: true });
  }

  const message = update?.message;
  // Private chats only: in a group, "/today" must not show bookings to everyone.
  if (typeof message?.text !== "string" || !message.text || !message.chat?.id || !message.from?.id || message.chat.type !== "private") return json({ ok: true });
  try {
    const reply = await replyTo(message.text, String(message.from.id), getStore());
    if (reply) await sendMessage(String(message.chat.id), reply.text, reply.buttons);
  } catch (error) {
    log("error", "bot_reply_failed", { error: String(error) });
    await sendMessage(String(message.chat.id), "Sorry, something went wrong. Please try again in a minute.");
  }
  return json({ ok: true });
}
