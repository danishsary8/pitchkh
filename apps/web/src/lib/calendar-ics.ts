import { APP, formatUsd } from "@pitchkh/shared";
import type { BookingStatus } from "./booking-rules";

export interface CalendarEventInput {
  code: string;
  branchName: string;
  fieldName: string;
  address?: string;
  mapsUrl?: string;
  date: string;
  startMin: number;
  endMin: number;
  priceUsd: number;
  status: BookingStatus;
}

const escapeIcs = (value: string): string =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");

/** Converts Phnom Penh calendar date + minute offset (0..1440) into an RFC 5545 UTC timestamp. */
function toUtcIcs(date: string, minute: number): string {
  const baseMs = Date.parse(`${date}T00:00:00${APP.utcOffset}`);
  const d = new Date(baseMs + minute * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

const ICS_STATUS: Record<BookingStatus, string> = {
  confirmed: "CONFIRMED",
  pending: "TENTATIVE",
  cancelled: "CANCELLED",
};

/** Builds an RFC 5545 .ics calendar file for a booking, pinned to UTC so every calendar app agrees on the time. */
export function buildBookingIcs(event: CalendarEventInput, stamp: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const dtStamp = `${stamp.getUTCFullYear()}${pad(stamp.getUTCMonth() + 1)}${pad(stamp.getUTCDate())}T${pad(stamp.getUTCHours())}${pad(stamp.getUTCMinutes())}${pad(stamp.getUTCSeconds())}Z`;
  const summary = event.fieldName ? `${event.branchName} - ${event.fieldName} (${event.code})` : `${event.branchName} (${event.code})`;
  const description = [
    `Booking code: ${event.code}`,
    `Total: ${formatUsd(event.priceUsd)} (pay at the venue)`,
    event.mapsUrl ? `Directions: ${event.mapsUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PitchKH//Booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.code}@pitchkh`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${toUtcIcs(event.date, event.startMin)}`,
    `DTEND:${toUtcIcs(event.date, event.endMin)}`,
    `STATUS:${ICS_STATUS[event.status]}`,
    `SUMMARY:${escapeIcs(summary)}`,
    event.address ? `LOCATION:${escapeIcs(event.address)}` : "",
    `DESCRIPTION:${escapeIcs(description)}`,
    event.mapsUrl ? `URL:${event.mapsUrl}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);

  return lines.join("\r\n") + "\r\n";
}

/** Triggers a browser download of the booking's .ics file. */
export function downloadBookingIcs(event: CalendarEventInput): void {
  const content = buildBookingIcs(event);
  const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
  const safeCode = event.code.replace(/[^A-Za-z0-9_-]/g, "");
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: `pitchkh-${safeCode || "booking"}.ics`,
    style: "display:none",
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
