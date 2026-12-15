import { timingSafeEqual } from "node:crypto";
import { siteUrl } from "@/lib/site";
import { CUSTOMER_COMMANDS, STAFF_COMMANDS } from "@/server/bot";
import { fail, json, log } from "@/server/http";
import { adminIds, botToken } from "@/server/telegram";

export const dynamic = "force-dynamic";

const authorized = (request: Request): boolean => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
};

async function call(method: string, body: unknown): Promise<{ ok: boolean; description?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken()}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; description?: string };
  } catch (error) {
    return { ok: false, description: String(error) };
  }
}

/**
 * POST /api/telegram/setup (Authorization: Bearer $CRON_SECRET)
 * Points the bot at /api/telegram/webhook and fills its "/" menu: customer
 * commands for everyone, staff commands for each ID in ADMIN_TELEGRAM_IDS.
 * Run once after deploying, and again after changing the staff list.
 */
export async function POST(request: Request) {
  if (!authorized(request)) return fail(401, "unauthorized");
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!botToken() || !secret) return fail(400, "not_configured");
  const results: Record<string, boolean | string> = {};
  const record = (name: string, r: { ok: boolean; description?: string }) => (results[name] = r.ok || (r.description ?? false));
  record("webhook", await call("setWebhook", { url: `${siteUrl}/api/telegram/webhook`, secret_token: secret, allowed_updates: ["message", "callback_query"], drop_pending_updates: true }));
  record("commands", await call("setMyCommands", { commands: CUSTOMER_COMMANDS }));
  for (const id of adminIds()) record(`staff:${id}`, await call("setMyCommands", { commands: STAFF_COMMANDS, scope: { type: "chat", chat_id: Number(id) } }));
  log("info", "bot_setup", results);
  return json(results);
}
