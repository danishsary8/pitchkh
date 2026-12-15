import { timingSafeEqual } from "node:crypto";
import { replyTo } from "@/server/bot";
import { fail, json, log, readJson } from "@/server/http";
import { getStore } from "@/server/store";
import { sendMessage } from "@/server/telegram";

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
}

/**
 * POST /api/telegram/webhook: Telegram delivers chat messages here.
 * Telegram signs each call with TELEGRAM_WEBHOOK_SECRET. Always answers 200,
 * or Telegram retries the same message over and over.
 */
export async function POST(request: Request) {
  if (!fromTelegram(request)) return fail(401, "unauthorized");
  const update = (await readJson(request, 32_000)) as Update | null;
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
