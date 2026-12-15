import { dateInPP } from "@pitchkh/shared";
import { z } from "zod";
import { findBranch } from "@/lib/branches";
import { buildReport, REPORT_RANGES, rangeWindow, reportCsv, type ReportRange } from "@/lib/report";
import { fail, json, log, readJson } from "@/server/http";
import { getStore } from "@/server/store";
import { checkAdmin, sendDocument } from "@/server/telegram";

export const dynamic = "force-dynamic";

const SendCsvBody = z.object({
  range: z.enum(REPORT_RANGES).default("week"),
  branch: z.string().default("all"),
});

/**
 * GET /api/admin/report?range=day|week|month|6m|year&branch=all|<slug>[&format=csv]
 * → totals, a chart series and breakdowns, compared with the period before.
 * With format=csv, the bookings of the period as a spreadsheet instead.
 */
export async function GET(request: Request) {
  const check = checkAdmin(request);
  if (!check.ok) return fail(check.reason === "not_admin" ? 403 : 401, check.reason);
  const url = new URL(request.url);
  const range = url.searchParams.get("range") ?? "week";
  const branch = url.searchParams.get("branch") ?? "all";
  if (!(REPORT_RANGES as readonly string[]).includes(range)) return fail(400, "invalid");
  if (branch !== "all" && !findBranch(branch)) return fail(400, "invalid");
  const today = dateInPP(new Date());
  const w = rangeWindow(range as ReportRange, today);
  try {
    const store = getStore();
    if (url.searchParams.get("format") === "csv") {
      const rows = (await store.listRange(w.from, w.to)).filter((b) => branch === "all" || b.branch === branch);
      return new Response(reportCsv(rows), {
        headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="pitchkh-${branch}-${w.from}_${w.to}.csv"`, "cache-control": "no-store" },
      });
    }
    const rows = await store.listRange(w.prevFrom, w.to);
    return json(buildReport(range as ReportRange, branch, today, rows));
  } catch (error) {
    log("error", "admin_report_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}

/**
 * POST /api/admin/report { range, branch }
 * Sends the period's CSV straight to the staff member's Telegram chat so CSV
 * export works reliably inside Telegram iOS/Android WebViews.
 */
export async function POST(request: Request) {
  const check = checkAdmin(request);
  if (!check.ok) return fail(check.reason === "not_admin" ? 403 : 401, check.reason);
  if (!check.user?.id) return fail(400, "not_in_telegram");
  const parsed = SendCsvBody.safeParse((await readJson(request)) ?? {});
  if (!parsed.success) return fail(400, "invalid");
  const { range, branch } = parsed.data;
  if (branch !== "all" && !findBranch(branch)) return fail(400, "invalid");
  const today = dateInPP(new Date());
  const w = rangeWindow(range, today);
  try {
    const store = getStore();
    const rows = (await store.listRange(w.from, w.to)).filter((b) => branch === "all" || b.branch === branch);
    const filename = `pitchkh-${branch}-${w.from}_${w.to}.csv`;
    const ok = await sendDocument(check.user.id, filename, reportCsv(rows), `PitchKH report (${w.from} → ${w.to})`);
    if (!ok) return fail(503, "unavailable");
    log("info", "admin_report_csv_sent", { range, branch, rows: rows.length, by: check.user.id });
    return json({ ok: true, filename });
  } catch (error) {
    log("error", "admin_report_csv_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
