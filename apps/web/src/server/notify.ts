import "server-only";
import { formatKhr, formatUsd, usdToKhr } from "@pitchkh/shared";
import { findBranch } from "@/lib/branches";
import { hhmm, type Booking } from "@/lib/booking-rules";
import { chatLinks } from "@/lib/customer-contact";
import { siteUrl } from "@/lib/site";
import { adminIds, escapeHtml, type InlineButton, sendMessage } from "./telegram";

const describe = (b: Booking): { branch: string; field: string; when: string } => {
  const branch = findBranch(b.branch);
  const field = branch?.fields.find((f) => f.id === b.fieldId);
  return { branch: branch?.name ?? b.branch, field: field ? `${field.name} (${field.format})` : b.fieldId, when: `${b.date} · ${hhmm(b.startMin)}–${hhmm(b.endMin)}` };
};

/**
 * Buttons under a new-request message: 1-tap Confirm/Decline, chat with the
 * customer, then open the admin screen. One message per chat option, best first,
 * so a customer whose privacy settings block one link still leaves a working message.
 */
export function newBookingKeyboards(b: Booking): InlineButton[][][] {
  const actions: InlineButton[] = [
    { text: "✅ Confirm", callback_data: `confirm:${b.id}` },
    { text: "❌ Decline", callback_data: `cancel:${b.id}` },
  ];
  const open: InlineButton[] = [{ text: "📋 Open bookings", web_app: { url: `${siteUrl}/en/admin?date=${b.date}&branch=${b.branch}` } }];
  const chats = chatLinks(b).map((link) => [actions, [{ text: link.via === "phone" ? "💬 Chat (by phone number)" : "💬 Chat with customer", url: link.url }], open]);
  return [...chats, [actions, open]];
}

/** Formats the staff alert body for a booking, optionally with a decision line once handled. */
export function bookingAlertText(b: Booking, statusLine?: string): string {
  const d = describe(b);
  const contact = b.telegramUsername ? `@${escapeHtml(b.telegramUsername)}` : b.telegramUserId ? "Telegram, no username" : "no Telegram";
  return [
    `🆕 <b>New booking request</b> ${b.code}`,
    `${escapeHtml(d.branch)} · ${escapeHtml(d.field)}`,
    `🗓 ${d.when}`,
    `👤 ${escapeHtml(b.name)} · ${escapeHtml(b.phone)} · ${contact}`,
    `👥 ${b.players} players · ${formatUsd(b.priceUsd)}`,
    b.note ? `📝 ${escapeHtml(b.note)}` : "",
    statusLine ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Tells every staff member about a new request, with buttons to confirm/decline, chat, and open the admin screen. */
export async function notifyNewBooking(b: Booking): Promise<void> {
  const text = bookingAlertText(b);
  const keyboards = newBookingKeyboards(b);
  await Promise.all(
    [...adminIds()].map(async (id) => {
      for (const keyboard of keyboards) if (await sendMessage(id, text, keyboard)) return;
    }),
  );
}

const duration = (min: number): string => (min % 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : `${min / 60}h`);

/**
 * The receipt sent to the customer when staff confirm. A monospaced block so
 * the labels and amounts line up in every Telegram client.
 */
export function receiptText(b: Booking): string {
  const branch = findBranch(b.branch);
  const field = branch?.fields.find((f) => f.id === b.fieldId);
  const row = (label: string, value: string): string => `${label.padEnd(8)}${value}`;
  const rule = "─".repeat(28);
  const lines = [
    row("Code", b.code),
    row("Date", b.date),
    row("Time", `${hhmm(b.startMin)}–${hhmm(b.endMin)} (${duration(b.endMin - b.startMin)})`),
    row("Venue", branch?.name ?? b.branch),
    row("Pitch", field ? `${field.name} · ${field.format}` : b.fieldId),
    row("Name", b.name),
    row("Players", String(b.players)),
    rule,
    row("TOTAL", `${formatUsd(b.priceUsd)}  ≈ ${formatKhr(usdToKhr(b.priceUsd))}`),
    row("Payment", "at the venue"),
  ];
  return [
    `✅ <b>Booking confirmed</b>`,
    `See you on the pitch, ${escapeHtml(b.name)}!`,
    "",
    `<pre>${escapeHtml(lines.join("\n"))}</pre>`,
    branch?.address ? `📍 ${escapeHtml(branch.address)}` : "",
    "Please arrive 10 minutes early. A pitch is released if nobody shows up within 30 minutes.",
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n");
}

/** Buttons under the receipt: directions, and back to the app. */
export function receiptButtons(b: Booking): InlineButton[][] {
  const branch = findBranch(b.branch);
  const rows: InlineButton[][] = [];
  if (branch?.mapsUrl) rows.push([{ text: "🗺 Directions", url: branch.mapsUrl }]);
  rows.push([{ text: "⚽ Book again", web_app: { url: `${siteUrl}/en/branch/${b.branch}` } }]);
  return rows;
}

/** Tells the customer (if they booked from Telegram) that staff confirmed (with a receipt) or cancelled. */
export async function notifyCustomer(b: Booking): Promise<void> {
  if (!b.telegramUserId || b.source !== "customer") return;
  if (b.status === "confirmed") {
    // Retry without buttons: a malformed maps link must never cost the customer their receipt.
    if (!(await sendMessage(b.telegramUserId, receiptText(b), receiptButtons(b)))) await sendMessage(b.telegramUserId, receiptText(b));
    return;
  }
  if (b.status !== "cancelled") return;
  const d = describe(b);
  await sendMessage(b.telegramUserId, [`❌ <b>Booking cancelled</b> ${b.code}`, `${escapeHtml(d.branch)} · ${escapeHtml(d.field)}`, `🗓 ${d.when}`, "Sorry! Tap below to pick another time."].join("\n"), [[{ text: "⚽ Book again", web_app: { url: `${siteUrl}/en/branch/${b.branch}` } }]]);
}

/** Tells the customer (if they booked from Telegram) that the request reached staff and is waiting for confirmation. */
export async function notifyRequestReceived(b: Booking): Promise<void> {
  if (!b.telegramUserId || b.source !== "customer") return;
  const d = describe(b);
  const text = [
    `📨 <b>Booking request sent</b> ${b.code}`,
    `${escapeHtml(d.branch)} · ${escapeHtml(d.field)}`,
    `🗓 ${d.when}`,
    `💵 ${formatUsd(b.priceUsd)}, pay at the venue`,
    "",
    "Our staff got your request. We'll message you here as soon as it's confirmed.",
  ].join("\n");
  const buttons: InlineButton[][] = [[{ text: "🎟 My bookings", web_app: { url: `${siteUrl}/en/my` } }]];
  if (!(await sendMessage(b.telegramUserId, text, buttons))) await sendMessage(b.telegramUserId, text);
}

/** The game-day reminder, sent once about two hours before kick-off. */
export async function notifyReminder(b: Booking): Promise<boolean> {
  if (!b.telegramUserId) return false;
  const d = describe(b);
  const branch = findBranch(b.branch);
  const text = [`⏰ <b>Game today at ${hhmm(b.startMin)}</b> ${b.code}`, `${escapeHtml(d.branch)} · ${escapeHtml(d.field)}`, `🗓 ${d.when}`, `💵 ${formatUsd(b.priceUsd)}, pay at the venue`, "Can't make it? Cancel in My bookings so another team can play."].join("\n");
  const buttons: InlineButton[][] = [];
  if (branch?.mapsUrl) buttons.push([{ text: "🗺 Directions", url: branch.mapsUrl }]);
  buttons.push([{ text: "🎟 My bookings", web_app: { url: `${siteUrl}/en/my` } }]);
  return (await sendMessage(b.telegramUserId, text, buttons)) || sendMessage(b.telegramUserId, text);
}

/** Tells staff that a customer cancelled from My bookings, so the slot is free again. */
export async function notifyCustomerCancelled(b: Booking): Promise<void> {
  const d = describe(b);
  const text = [`↩️ <b>Customer cancelled</b> ${b.code}`, `${escapeHtml(d.branch)} · ${escapeHtml(d.field)}`, `🗓 ${d.when}`, `👤 ${escapeHtml(b.name)} · ${escapeHtml(b.phone)}`, "The pitch is free again."].join("\n");
  await Promise.all([...adminIds()].map((id) => sendMessage(id, text)));
}
