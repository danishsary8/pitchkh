"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, TrendingDown, TrendingUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { hhmm } from "@/lib/booking-rules";
import { BRANCHES, branchName, findBranch } from "@/lib/branches";
import { client } from "@/lib/client";
import { useDates, useMoney } from "@/lib/format";
import { qk } from "@/lib/query";
import { change, REPORT_RANGES, type Report, type ReportBucket, type ReportRange } from "@/lib/report";
import { cn } from "@/lib/utils";
import { StaffGate } from "./admin-page";

export function ReportPage() {
  return (
    <StaffGate>
      <ReportBoard />
    </StaffGate>
  );
}

const tabClass = (active: boolean): string =>
  cn("shrink-0 rounded-lg px-3 py-2 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring", active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground");

function ReportBoard() {
  const t = useTranslations("staff.report");
  const locale = useLocale();
  const [range, setRange] = useState<ReportRange>("week");
  const [branch, setBranch] = useState("all");
  const [saving, setSaving] = useState(false);
  const data = useQuery({ queryKey: qk.report(range, branch), queryFn: () => client.admin.report(range, branch), placeholderData: (prev) => prev });

  const download = async () => {
    setSaving(true);
    try {
      const how = await client.admin.reportCsv(range, branch);
      if (how === "telegram") toast.success(t("csvSent"));
    } catch {
      toast.error(t("csvFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-4 pb-10 lg:px-6 lg:pt-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="font-display text-3xl tracking-tight">{t("title")}</h1>
        <Button size="sm" variant="secondary" disabled={saving} onClick={() => void download()}>
          <Download />
          {t("csv")}
        </Button>
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-card p-1 [scrollbar-width:none]" role="group" aria-label={t("title")}>
        {REPORT_RANGES.map((r) => (
          <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)} className={cn(tabClass(r === range), "flex-1 px-2 whitespace-nowrap")}>
            {t(`range.${r}`)}
          </button>
        ))}
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
        {["all", ...BRANCHES.map((b) => b.slug)].map((slug) => {
          const b = findBranch(slug);
          return (
            <button key={slug} type="button" aria-pressed={slug === branch} onClick={() => setBranch(slug)} className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring", slug === branch ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground")}>
              {b ? branchName(b, locale) : t("allBranches")}
            </button>
          );
        })}
      </div>

      {data.isPending ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : data.isError ? (
        <ErrorState error={data.error} onRetry={() => void data.refetch()} />
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", data.isPlaceholderData && "opacity-60")}>
          <ReportBody report={data.data} />
        </div>
      )}
    </div>
  );
}

function ReportBody({ report }: { report: Report }) {
  const t = useTranslations("staff.report");
  const locale = useLocale();
  const money = useMoney();
  const { totals, previous } = report;
  const fieldName = (id: string): string => {
    for (const b of BRANCHES) {
      const f = b.fields.find((x) => x.id === id);
      if (f) return report.branch === "all" ? `${f.name} · ${branchName(b, locale)}` : f.name;
    }
    return id;
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label={t("revenue")} value={money.usd(totals.revenueUsd)} sub={money.khr(totals.revenueUsd)} pct={change(totals.revenueUsd, previous.revenueUsd)} />
        <Kpi label={t("bookings")} value={String(totals.bookings)} sub={t("waiting", { pending: totals.pending, cancelled: totals.cancelled, noShows: totals.noShows })} pct={change(totals.bookings, previous.bookings)} />
        <Kpi label={t("hours")} value={String(totals.hours)} pct={change(totals.hours, previous.hours)} />
        <Kpi label={t("avg")} value={money.usd(totals.avgUsd)} pct={change(totals.avgUsd, previous.avgUsd)} />
      </div>

      <section className="flex flex-col gap-3 rounded-2xl bg-card p-4" aria-labelledby="chart-title">
        <h2 id="chart-title" className="font-bold">{t("chart")}</h2>
        <BarChart report={report} />
        <p className="text-xs text-muted-foreground">{t("note")}</p>
      </section>

      {totals.bookings === 0 ? (
        <p className="rounded-2xl bg-card p-4 text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {report.branch === "all" ? (
            <Breakdown title={t("byBranch")} rows={report.byBranch.map((r) => ({ label: findBranch(r.branch) ? branchName(findBranch(r.branch)!, locale) : r.branch, value: r.revenueUsd, count: r.bookings }))} />
          ) : null}
          <Breakdown title={t("byPitch")} rows={report.byField.slice(0, 6).map((r) => ({ label: fieldName(r.fieldId), value: r.revenueUsd, count: r.bookings }))} />
          <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
            <h2 className="font-bold">{t("busiest")}</h2>
            <ol className="flex flex-col gap-1.5">
              {report.busiestHours.map((h, i) => (
                <li key={h.hour} className="font-num flex justify-between text-sm">
                  <span><span className="text-muted-foreground">{i + 1}.</span> {hhmm(h.hour * 60)}</span>
                  <span>{h.bookings}×</span>
                </li>
              ))}
            </ol>
          </section>
          <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
            <h2 className="font-bold">{t("source")}</h2>
            <Split a={{ label: t("fromApp"), value: report.bySource.customer }} b={{ label: t("fromStaff"), value: report.bySource.admin }} />
          </section>
        </div>
      )}
    </>
  );
}

function Kpi({ label, value, sub, pct }: { label: string; value: string; sub?: string; pct: number | null }) {
  const t = useTranslations("staff.report");
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-card p-4">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <span className="font-num text-2xl font-bold tracking-tight">{value}</span>
      {sub ? <span className="font-num text-xs text-muted-foreground">{sub}</span> : null}
      {pct === null ? (
        <span className="text-xs text-muted-foreground">{t("noBefore")}</span>
      ) : (
        <span className={cn("font-num flex items-center gap-1 text-xs font-semibold", pct >= 0 ? "text-primary" : "text-destructive")}>
          {pct >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
          {t("vsBefore", { pct: pct > 0 ? `+${pct}` : String(pct) })}
        </span>
      )}
    </div>
  );
}

function BarChart({ report }: { report: Report }) {
  const tc = useTranslations("calendar");
  const dates = useDates();
  const money = useMoney();
  const months = tc("monthsShort").split("|");
  const max = Math.max(1, ...report.buckets.map((b) => b.revenueUsd));
  const label = (b: ReportBucket): string => (report.unit === "hour" ? b.key : report.unit === "day" ? String(Number(b.key.slice(8))) : (months[Number(b.key.slice(5)) - 1] ?? b.key));
  const full = (b: ReportBucket): string => (report.unit === "hour" ? hhmm(Number(b.key) * 60) : report.unit === "day" ? dates.day(b.key) : `${label(b)} ${b.key.slice(0, 4)}`);
  // Show every label when they fit; thin them out on long ranges.
  const every = report.buckets.length > 14 ? Math.ceil(report.buckets.length / 8) : 1;
  return (
    <div className="flex h-48 items-end gap-[2px]" role="list">
      {report.buckets.map((b, i) => (
        <div key={b.key} role="listitem" aria-label={`${full(b)}: ${money.usd(b.revenueUsd)}, ${b.bookings}`} title={`${full(b)} · ${money.usd(b.revenueUsd)} · ${b.bookings}`} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1">
          <div className="flex w-full flex-1 items-end">
            <div className={cn("w-full rounded-t-[4px]", b.revenueUsd > 0 ? "bg-primary" : "bg-muted")} style={{ height: `${Math.max(2, (b.revenueUsd / max) * 100)}%` }} />
          </div>
          <span className="font-num h-4 shrink-0 text-[10px] leading-4 text-muted-foreground">{i % every === 0 ? label(b) : ""}</span>
        </div>
      ))}
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { label: string; value: number; count: number }[] }) {
  const money = useMoney();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
      <h2 className="font-bold">{title}</h2>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.label} className="flex flex-col gap-1">
            <div className="flex justify-between gap-2 text-sm">
              <span className="truncate">{r.label}</span>
              <span className="font-num shrink-0 font-semibold">{money.usd(r.value)} <span className="font-normal text-muted-foreground">· {r.count}</span></span>
            </div>
            <div className="h-1.5 rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Split({ a, b }: { a: { label: string; value: number }; b: { label: string; value: number } }) {
  const total = a.value + b.value || 1;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        <div className="bg-primary" style={{ width: `${(a.value / total) * 100}%` }} />
        <div className="bg-accent" style={{ width: `${(b.value / total) * 100}%` }} />
      </div>
      <div className="font-num flex justify-between text-sm">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-primary" />{a.label} {a.value}</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-accent" />{b.label} {b.value}</span>
      </div>
    </div>
  );
}
