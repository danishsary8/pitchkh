"use client";

import { APP } from "@pitchkh/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Spinner, Switch } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/skeleton";
import { type BranchSettings, BranchSettings as BranchSettingsSchema } from "@/lib/branch-settings";
import { type Branch, BRANCHES, branchName } from "@/lib/branches";
import { client, HttpError } from "@/lib/client";
import { qk } from "@/lib/query";
import { cn } from "@/lib/utils";
import { StaffGate } from "./admin-page";

export function SettingsPage() {
  return (
    <StaffGate>
      <SettingsBoard />
    </StaffGate>
  );
}

/** Every half hour of the day, plus midnight at the end ("24:00"). */
const TIMES = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

function SettingsBoard() {
  const t = useTranslations("staff.settings");
  const locale = useLocale();
  const [slug, setSlug] = useState(BRANCHES[0]?.slug ?? "");
  const [dirty, setDirty] = useState(false);
  const data = useQuery({ queryKey: qk.settings, queryFn: client.settings });
  const branch = BRANCHES.find((b) => b.slug === slug) ?? BRANCHES[0];

  const switchBranch = (next: string) => {
    if (next === slug) return;
    if (dirty && !window.confirm(t("reset") + "?")) return;
    setDirty(false);
    setSlug(next);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-4 pb-10 lg:pt-8">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl tracking-tight">{t("title")}</h1>
        <p className="text-sm text-pretty text-muted-foreground">{t("intro")}</p>
      </div>
      <div className="flex gap-1 overflow-x-auto rounded-xl bg-card p-1 [scrollbar-width:none]" role="group" aria-label={t("title")}>
        {BRANCHES.map((b) => (
          <button key={b.slug} type="button" aria-pressed={b.slug === slug} onClick={() => switchBranch(b.slug)} className={cn("shrink-0 rounded-lg px-3 py-2 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring", b.slug === slug ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
            {branchName(b, locale)}
          </button>
        ))}
      </div>
      {data.isPending ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : data.isError ? (
        <ErrorState error={data.error} onRetry={() => void data.refetch()} />
      ) : branch && data.data[branch.slug] ? (
        // Keyed by branch so switching branches starts a fresh, unedited form.
        <BranchForm key={branch.slug} branch={branch} saved={data.data[branch.slug] as BranchSettings} onDirtyChange={setDirty} />
      ) : null}
    </div>
  );
}

function BranchForm({ branch, saved, onDirtyChange }: { branch: Branch; saved: BranchSettings; onDirtyChange: (dirty: boolean) => void }) {
  const t = useTranslations("staff.settings");
  const tSport = useTranslations("sport");
  const queryClient = useQueryClient();
  const [form, setForm] = useState<BranchSettings>(saved);
  const [prevSaved, setPrevSaved] = useState<BranchSettings>(saved);
  const [error, setError] = useState<string | null>(null);
  if (saved !== prevSaved) {
    const wasClean = JSON.stringify(form) === JSON.stringify(prevSaved);
    setPrevSaved(saved);
    if (wasClean) setForm(saved);
  }
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: () => client.admin.saveSettings(branch.slug, form),
    onSuccess: (settings) => {
      setForm(settings);
      setPrevSaved(settings);
      queryClient.setQueryData(qk.settings, (all: Record<string, BranchSettings> | undefined) => ({ ...all, [branch.slug]: settings }));
      void queryClient.invalidateQueries({ queryKey: ["admin", "day"] });
      void queryClient.invalidateQueries({ queryKey: ["taken"] });
      toast.success(t("saved"));
    },
    onError: (e) => setError(e instanceof HttpError && e.code === "invalid" ? t("invalid") : t("failed")),
  });

  const submit = () => {
    setError(null);
    const check = BranchSettingsSchema.safeParse(form);
    if (!check.success) {
      const msg = check.error.issues[0]?.message;
      return setError(msg === "hours" ? t("errorHours") : msg === "peak" ? t("errorPeak") : t("invalid"));
    }
    save.mutate();
  };

  const setField = (id: string, patch: Partial<BranchSettings["fields"][string]>) =>
    setForm((f) => ({ ...f, fields: { ...f.fields, [id]: { ...(f.fields[id] as BranchSettings["fields"][string]), ...patch } } }));

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="flex flex-col gap-5">
      <section className="flex flex-col gap-3 rounded-2xl bg-card p-4" aria-labelledby="hours-title">
        <h2 id="hours-title" className="font-bold">{t("hours")}</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t("open")}
            <Select value={form.open} onChange={(e) => setForm({ ...form, open: e.target.value })} className="font-num">
              {TIMES.slice(0, -1).map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t("close")}
            <Select value={form.close} onChange={(e) => setForm({ ...form, close: e.target.value })} className="font-num">
              {TIMES.slice(1).map((v) => <option key={v} value={v}>{v === "24:00" ? t("midnight") : v}</option>)}
            </Select>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">{t("hoursNote")}</p>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-card p-4" aria-labelledby="pitches-title">
        <div className="flex flex-col gap-0.5">
          <h2 id="pitches-title" className="font-bold">{t("pitches")}</h2>
          <p className="text-xs text-muted-foreground">{t("peakNote", { from: APP.peakStart, to: APP.peakEnd })}</p>
        </div>
        <ul className="flex flex-col divide-y divide-border">
          {branch.fields.map((f) => {
            const s = form.fields[f.id];
            if (!s) return null;
            return (
              <li key={f.id} className={cn("flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center", !s.active && "opacity-60")}>
                <div className="flex min-w-0 flex-1 items-center justify-between gap-3 sm:justify-start">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{f.name}</p>
                    <p className="text-xs text-muted-foreground">{tSport(f.sport)} · {f.format}</p>
                  </div>
                  <label className="flex shrink-0 items-center gap-2 text-xs font-semibold sm:hidden">
                    {s.active ? t("isOpen") : t("isClosed")}
                    <Switch checked={s.active} onCheckedChange={(active) => setField(f.id, { active })} aria-label={t("openToggle", { pitch: f.name })} />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:w-64">
                  <Price label={t("normal")} value={s.price} onChange={(price) => setField(f.id, { price })} />
                  <Price label={t("peak")} value={s.peak} onChange={(peak) => setField(f.id, { peak })} />
                </div>
                <label className="hidden w-24 shrink-0 items-center justify-end gap-2 text-xs font-semibold sm:flex">
                  {s.active ? t("isOpen") : t("isClosed")}
                  <Switch checked={s.active} onCheckedChange={(active) => setField(f.id, { active })} aria-label={t("openToggle", { pitch: f.name })} />
                </label>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-foreground">{t("pricesNote")}</p>
      </section>

      {error ? <p role="alert" className="rounded-xl bg-destructive/12 px-4 py-3 text-sm font-medium text-destructive">{error}</p> : null}
      <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-border bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm">
        {dirty ? <Button type="button" variant="secondary" onClick={() => { setForm(saved); setError(null); }}>{t("reset")}</Button> : null}
        <Button type="submit" size="lg" disabled={!dirty || save.isPending}>
          {save.isPending ? <Spinner /> : <Save />}
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

function Price({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
      {label}
      <span className="relative">
        <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">$</span>
        <Input type="number" inputMode="decimal" min={0} max={1000} step={0.5} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))} className="font-num h-10 pl-6 text-foreground" />
      </span>
    </label>
  );
}
