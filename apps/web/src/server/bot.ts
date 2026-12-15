import "server-only";
import { addDays, dateInPP, formatUsd } from "@pitchkh/shared";
import { type Booking, hhmm } from "@/lib/booking-rules";
import { BRANCHES, findBranch } from "@/lib/branches";
import { buildReport, rangeWindow } from "@/lib/report";
import { siteUrl } from "@/lib/site";
import { type BookingStore, isUuid, SlotTakenError } from "./store";
import { adminIds, escapeHtml, type InlineButton } from "./telegram";

/**
 * Chat commands for the bot. Pure apart from the store, so they are easy to test:
 * each returns the reply, and the webhook sends it.
 */

export interface BotReply {
  text: string;
  buttons?: InlineButton[][];
}

/** What shows in Telegram's "/" menu. Staff see both lists. */
export const CUSTOMER_COMMANDS = [
  { command: "book", description: "Book a pitch" },
  { command: "mybookings", description: "Your upcoming bookings" },
  { command: "help", description: "What this bot can do" },
] as const;
export const STAFF_COMMANDS = [
  { command: "today", description: "Today's bookings, every branch" },
  { command: "tomorrow", description: "Tomorrow's bookings" },
  { command: "pending", description: "Requests waiting for you" },
  { command: "report", description: "Revenue today, 7 and 30 days" },
  ...CUSTOMER_COMMANDS,
] as const;

const STATUS_ICON: Record<Booking["status"], string> = { pending: "🟡", confirmed: "🟢", cancelled: "⚪️" };
const MAX_LINES = 40;
/** Telegram rejects messages over 4,096 chars; leave comfortable headroom for footer & notice. */
const MAX_CHARS = 3_700;

const app = (path: string): InlineButton => ({ text: "", web_app: { url: `${siteUrl}/en${path}` } });
const bookButton = (): InlineButton[] => [{ ...app("/"), text: "⚽ Book a pitch" }];
const pitch = (b: Booking): string => findBranch(b.branch)?.fields.find((f) => f.id === b.fieldId)?.name ?? b.fieldId;

/** "/today@PitchKHBot extra" → "today". */
export function parseCommand(text: string): string | null {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s|$)/i.exec(text.trim());
  return m ? (m[1] as string).toLowerCase() : null;
}

function dayText(title: string, date: string, rows: Booking[]): string {
  const live = rows.filter((b) => b.status !== "cancelled");
  if (!live.length) return `📅 <b>${title}</b> · ${date}\nNo bookings yet.`;
  const lines = [`📅 <b>${title}</b> · ${date} · ${live.length} booking${live.length === 1 ? "" : "s"}`];
  for (const branch of BRANCHES) {
    const here = live.filter((b) => b.branch === branch.slug);
    if (!here.length) continue;
    lines.push("", `<b>${escapeHtml(branch.name)}</b>`);
    for (const b of here) lines.push(`${STATUS_ICON[b.status]} ${hhmm(b.startMin)}–${hhmm(b.endMin)} ${escapeHtml(pitch(b))} · ${escapeHtml(b.name)}${b.seriesId ? " 🔁" : ""}`);
  }
  const money = live.filter((b) => b.status === "confirmed" && !b.noShow).reduce((s, b) => s + b.priceUsd, 0);
  return cap(lines, ["", `💵 Confirmed: ${formatUsd(money)}`]);
}

function cap(lines: string[], footer: string[] = []): string {
  const out: string[] = [];
  let chars = 0;
  let i = 0;
  for (; i < lines.length && i < MAX_LINES; i++) {
    const line = lines[i]!;
    if (out.length > 0 && chars + line.length + 1 > MAX_CHARS) break;
    out.push(line);
    chars += line.length + 1;
  }
  if (i < lines.length) out.push(`… and ${lines.length - i} more. Open the app for the full list.`);
  return [...out, ...footer].join("\n");
}

async function day(store: BookingStore, date: string, title: string): Promise<BotReply> {
  const rows = (await Promise.all(BRANCHES.map((b) => store.listDay(b.slug, date)))).flat();
  return { text: dayText(title, date, rows), buttons: [[{ ...app(`/admin?date=${date}`), text: "📋 Open bookings" }]] };
}

/** Works out the reply to one message. `now` is injectable for tests. */
export async function replyTo(text: string, fromId: string, store: BookingStore, now: Date = new Date()): Promise<BotReply | null> {
  const command = parseCommand(text);
  if (!command) return null;
  const staff = adminIds().has(fromId);
  const today = dateInPP(now);

  switch (command) {
    case "start":
    case "help": {
      const lines = [
        "👋 <b>PitchKH</b>: book a football, volleyball or tennis pitch in Phnom Penh in about a minute.",
        "",
        "/book: pick a branch, a time and a pitch",
        "/mybookings: your upcoming bookings",
      ];
      if (staff) lines.push("", "<b>Staff</b>", "/today · /tomorrow: the day's bookings", "/pending: requests waiting for you", "/report: revenue today, 7 and 30 days");
      return { text: lines.join("\n"), buttons: [bookButton()] };
    }
    case "book":
      return { text: "Tap below to choose a branch, a time and a pitch.", buttons: [bookButton()] };
    case "mybookings": {
      const mine = (await store.listByCustomer(fromId, today)).filter((b) => b.status !== "cancelled");
      const buttons = [[{ ...app("/my"), text: "🎟 My bookings" }], bookButton()];
      if (!mine.length) return { text: "You have no upcoming bookings.", buttons: [bookButton()] };
      const lines = ["🎟 <b>Your upcoming bookings</b>", ""];
      for (const b of mine.slice(0, 10)) {
        lines.push(`${STATUS_ICON[b.status]} <b>${b.date === today ? "Today" : b.date}</b> ${hhmm(b.startMin)}–${hhmm(b.endMin)}`, `   ${escapeHtml(findBranch(b.branch)?.name ?? b.branch)} · ${escapeHtml(pitch(b))} · ${b.code}`);
      }
      lines.push("", "🟡 waiting for the owner · 🟢 confirmed");
      return { text: lines.join("\n"), buttons };
    }
  }

  if (!["today", "tomorrow", "pending", "report"].includes(command)) return { text: "Sorry, I don't know that command. Try /help." };
  if (!staff) return { text: "That command is for staff only. Try /mybookings or /book." };

  switch (command) {
    case "today":
      return day(store, today, "Today");
    case "tomorrow":
      return day(store, addDays(today, 1), "Tomorrow");
    case "pending": {
      const rows = await store.listPending(today);
      if (!rows.length) return { text: "✅ No requests waiting." };
      const lines = [`🟡 <b>${rows.length} waiting</b>`, ""];
      for (const b of rows) lines.push(`<b>${b.date === today ? "Today" : b.date}</b> ${hhmm(b.startMin)} · ${escapeHtml(findBranch(b.branch)?.name ?? b.branch)} · ${escapeHtml(pitch(b))}`, `   ${escapeHtml(b.name)} · ${escapeHtml(b.phone)} · ${b.code}`);
      return { text: cap(lines), buttons: [[{ ...app("/admin"), text: "📋 Confirm in the app" }]] };
    }
    default: {
      const rows = await store.listRange(rangeWindow("month", today).prevFrom, today);
      const lines = ["📊 <b>Revenue</b> (confirmed games)", ""];
      for (const [range, label] of [["day", "Today"], ["week", "7 days"], ["month", "30 days"]] as const) {
        const r = buildReport(range, "all", today, rows);
        lines.push(`<b>${label}</b>: ${formatUsd(r.totals.revenueUsd)} · ${r.totals.bookings} games${r.totals.noShows ? ` · ${r.totals.noShows} no-show` : ""}`);
      }
      return { text: lines.join("\n"), buttons: [[{ ...app("/admin/report"), text: "📊 Full report" }]] };
    }
  }
}

export interface CallbackResult {
  answer: string;
  changed: boolean;
  booking?: Booking;
}

/** Handles 1-tap Confirm/Decline inline buttons on staff new-booking alerts. */
export async function handleCallback(data: string, fromId: string, store: BookingStore): Promise<CallbackResult> {
  if (!adminIds().has(fromId)) return { answer: "Staff only.", changed: false };
  const match = /^(confirm|cancel):(.+)$/.exec(data.trim());
  if (!match || !isUuid(match[2] ?? "")) return { answer: "Unknown action.", changed: false };
  const action = match[1] as "confirm" | "cancel";
  const id = match[2] as string;
  const before = await store.get(id);
  if (!before) return { answer: "Booking not found.", changed: false };
  if (before.status !== "pending") return { answer: `Booking ${before.code} is already ${before.status}.`, changed: false, booking: before };
  const next = action === "confirm" ? "confirmed" : "cancelled";
  try {
    const updated = await store.setStatus(id, next, "pending");
    if (!updated) {
      const latest = await store.get(id);
      return { answer: latest ? `Booking ${latest.code} is already ${latest.status}.` : "Booking not found.", changed: false, booking: latest ?? undefined };
    }
    return { answer: next === "confirmed" ? `Confirmed ${updated.code}` : `Declined ${updated.code}`, changed: true, booking: updated };
  } catch (error) {
    if (error instanceof SlotTakenError) return { answer: "That slot was already taken.", changed: false, booking: before };
    throw error;
  }
}
