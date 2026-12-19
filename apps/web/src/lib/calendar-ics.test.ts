import { describe, expect, it } from "vitest";
import { buildBookingIcs } from "./calendar-ics";

describe("buildBookingIcs", () => {
  it("builds a valid RFC 5545 calendar event converted from Phnom Penh time to UTC", () => {
    const ics = buildBookingIcs({
      code: "PK-7F3K2",
      branchName: "PitchKH Sen Sok",
      fieldName: "Field A",
      address: "St 1003, Phnom Penh",
      mapsUrl: "https://maps.google.com/?q=11.599,104.879",
      date: "2026-12-20",
      startMin: 18 * 60,
      endMin: 19 * 60 + 30,
      priceUsd: 82.5,
      status: "confirmed",
    });

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("BEGIN:VEVENT\r\n");
    expect(ics).toContain("UID:PK-7F3K2@pitchkh\r\n");
    // 18:00 PP (UTC+7) = 11:00Z; 19:30 PP = 12:30Z
    expect(ics).toContain("DTSTART:20261220T110000Z\r\n");
    expect(ics).toContain("DTEND:20261220T123000Z\r\n");
    expect(ics).toContain("STATUS:CONFIRMED\r\n");
    expect(ics).toContain("SUMMARY:PitchKH Sen Sok - Field A (PK-7F3K2)\r\n");
    expect(ics).toContain("LOCATION:St 1003\\, Phnom Penh\r\n");
    expect(ics).toContain("END:VEVENT\r\nEND:VCALENDAR\r\n");
  });

  it("handles early-morning UTC rollover and 24:00 end time cleanly", () => {
    const morning = buildBookingIcs({
      code: "PK-22222",
      branchName: "PitchKH; BKK",
      fieldName: "Court\\1",
      address: "St 322\nLine 2",
      date: "2026-12-20",
      startMin: 6 * 60,
      endMin: 7 * 60,
      priceUsd: 10,
      status: "pending",
    });
    // 06:00 PP on Dec 20 = 23:00Z on Dec 19
    expect(morning).toContain("DTSTART:20261219T230000Z\r\n");
    expect(morning).toContain("DTEND:20261220T000000Z\r\n");
    expect(morning).toContain("STATUS:TENTATIVE\r\n");
    expect(morning).toContain("SUMMARY:PitchKH\\; BKK - Court\\\\1 (PK-22222)\r\n");
    expect(morning).toContain("LOCATION:St 322\\nLine 2\r\n");

    const midnight = buildBookingIcs({
      code: "PK-33333",
      branchName: "PitchKH Toul Kork",
      fieldName: "Field B",
      date: "2026-12-20",
      startMin: 23 * 60,
      endMin: 24 * 60,
      priceUsd: 26,
      status: "cancelled",
    });
    expect(midnight).toContain("DTSTART:20261220T160000Z\r\n");
    expect(midnight).toContain("DTEND:20261220T170000Z\r\n");
    expect(midnight).toContain("STATUS:CANCELLED\r\n");
  });
});
