"use client";

import type { Booking, BookingRequest, BookingStatus, CustomerHistory, TakenSlot } from "./booking-rules";
import type { AllSettings, BranchSettings } from "./branch-settings";
import type { Report, ReportRange } from "./report";
import { getMiniApp, telegramInitData } from "./telegram-webapp";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Calls the app's own server. Inside Telegram it adds the signed Telegram identity. */
async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const initData = telegramInitData();
  if (initData) headers["x-telegram-init-data"] = initData;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), cache: "no-store" });
  } catch {
    throw new HttpError(0, "network");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new HttpError(response.status, data.error ?? "unknown");
  return data as T;
}

/** A customer's own booking, as the server shares it with them. */
export type MyBooking = Omit<Booking, "telegramUserId" | "telegramUsername">;

export interface CreatedBooking {
  code: string;
  status: BookingStatus;
  branch: string;
  fieldId: string;
  date: string;
  startMin: number;
  endMin: number;
  priceUsd: number;
}

export interface LookedUpBooking extends CreatedBooking {
  players: number;
}

export const client = {
  taken: (branch: string, date: string) => call<{ taken: TakenSlot[] }>(`/api/branches/${encodeURIComponent(branch)}/taken?date=${date}`).then((r) => r.taken),
  book: (body: BookingRequest) => call<{ booking: CreatedBooking }>("/api/bookings", { method: "POST", body }).then((r) => r.booking),
  settings: () => call<{ settings: AllSettings }>("/api/branches").then((r) => r.settings),
  lookup: {
    find: (code: string, phone: string) => call<{ booking: LookedUpBooking }>("/api/bookings/lookup", { method: "POST", body: { code, phone } }).then((r) => r.booking),
    cancel: (code: string, phone: string) => call<{ ok: true; booking: LookedUpBooking }>("/api/bookings/lookup", { method: "DELETE", body: { code, phone } }).then((r) => r.booking),
  },
  my: {
    list: () => call<{ bookings: MyBooking[] }>("/api/my/bookings").then((r) => r.bookings),
    cancel: (id: string) => call<{ ok: true }>(`/api/my/bookings/${id}`, { method: "DELETE" }),
  },
  admin: {
    me: () => call<{ ok: true; name: string }>("/api/admin/me"),
    day: (branch: string, date: string) => call<{ day: Booking[]; pending: Booking[]; history: Record<string, CustomerHistory> }>(`/api/admin/bookings?branch=${encodeURIComponent(branch)}&date=${date}`),
    create: (body: Omit<BookingRequest, "phone" | "players"> & { phone: string; players: number; repeatWeeks: number }) => call<{ booking: Booking; created: number; skipped: string[] }>("/api/admin/bookings", { method: "POST", body }),
    cancelSeries: (id: string) => call<{ booking: Booking; cancelled: number }>(`/api/admin/bookings/${id}`, { method: "PATCH", body: { status: "cancelled", series: true } }),
    saveSettings: (slug: string, settings: BranchSettings) => call<{ settings: BranchSettings }>(`/api/admin/settings/${encodeURIComponent(slug)}`, { method: "PUT", body: settings }).then((r) => r.settings),
    report: (range: ReportRange, branch: string) => call<Report>(`/api/admin/report?range=${range}&branch=${encodeURIComponent(branch)}`),
    /** Sends the CSV to the staff member's Telegram chat inside the Mini App, or downloads it in a browser. */
    reportCsv: async (range: ReportRange, branch: string): Promise<"telegram" | "download"> => {
      if (getMiniApp() || telegramInitData()) {
        await call<{ ok: true; filename: string }>("/api/admin/report", { method: "POST", body: { range, branch } });
        return "telegram";
      }
      const initData = telegramInitData();
      const response = await fetch(`/api/admin/report?range=${range}&branch=${encodeURIComponent(branch)}&format=csv`, { headers: initData ? { "x-telegram-init-data": initData } : {}, cache: "no-store" }).catch(() => null);
      if (!response?.ok) throw new HttpError(response?.status ?? 0, "unavailable");
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "pitchkh-report.csv";
      const url = URL.createObjectURL(await response.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: name, style: "display:none" });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return "download";
    },
    setNoShow: (id: string, noShow: boolean) => call<{ booking: Booking }>(`/api/admin/bookings/${id}`, { method: "PATCH", body: { noShow } }).then((r) => r.booking),
    setStatus: (id: string, status: BookingStatus) => call<{ booking: Booking }>(`/api/admin/bookings/${id}`, { method: "PATCH", body: { status } }).then((r) => r.booking),
  },
};
