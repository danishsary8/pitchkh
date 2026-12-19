"use client";

import { dateInPP } from "@pitchkh/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, MapPin, Search, Ticket } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { toast } from "sonner";
import { Link } from "@/components/common/link";
import { Price } from "@/components/common/price";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { Skeleton } from "@/components/ui/skeleton";
import { hhmm, isPast } from "@/lib/booking-rules";
import { branchName, findBranch } from "@/lib/branches";
import { downloadBookingIcs } from "@/lib/calendar-ics";
import { client, HttpError, type LookedUpBooking, type MyBooking } from "@/lib/client";
import { useDates } from "@/lib/format";
import { qk } from "@/lib/query";
import { isTelegramScriptSettled, subscribeTelegramReady, telegramInitData } from "@/lib/telegram-webapp";

const badge = { pending: "warning", confirmed: "success", cancelled: "muted" } as const;
const getTgStatus = () => (telegramInitData() ? "in" : isTelegramScriptSettled() ? "out" : "wait");
const serverWait = () => "wait" as const;

/** Customer's bookings: automatic inside Telegram, or code + phone lookup on the website. */
export function MyBookings() {
  const t = useTranslations("my");
  const tg = useSyncExternalStore(subscribeTelegramReady, getTgStatus, serverWait);
  const inTelegram = tg === "in";
  const data = useQuery({ queryKey: qk.my, queryFn: client.my.list, enabled: inTelegram, refetchInterval: 30_000 });

  if (tg === "wait") return <Page><Skeleton className="h-40 rounded-2xl" /></Page>;
  if (!inTelegram) return <Page><BookingLookup /></Page>;
  if (data.isPending) return <Page><Skeleton className="h-40 rounded-2xl" /></Page>;
  if (data.isError) return <Page><ErrorState error={data.error} onRetry={() => void data.refetch()} /></Page>;

  const now = new Date();
  const upcoming = data.data.filter((b) => !isPast(b.date, b.endMin, now) && b.status !== "cancelled");
  const past = data.data.filter((b) => !upcoming.includes(b)).reverse();
  return (
    <Page>
      {upcoming.length === 0 ? (
        <EmptyState icon={<Ticket />} title={t("emptyTitle")} body={t("emptyBody")}>
          <Button asChild><Link href="/">{t("book")}</Link></Button>
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">{upcoming.map((b) => <Row key={b.id} booking={b} showDirections canCancel={!isPast(b.date, b.startMin, now)} />)}</ul>
      )}
      {past.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">{t("earlier")}</h2>
          <ul className="flex flex-col gap-2 opacity-75">{past.map((b) => <Row key={b.id} booking={b} showDirections={false} canCancel={false} />)}</ul>
        </section>
      ) : null}
    </Page>
  );
}

function BookingLookup() {
  const t = useTranslations();
  const locale = useLocale();
  const dates = useDates();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [found, setFound] = useState<LookedUpBooking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const find = useMutation({
    mutationFn: () => client.lookup.find(code.trim().toUpperCase(), phone.trim()),
    onSuccess: (booking) => {
      setFound(booking);
      setAsking(false);
      setError(null);
    },
    onError: (err) => {
      setFound(null);
      if (err instanceof HttpError && err.status === 404) setError(t("my.lookup.notFound"));
      else if (err instanceof HttpError && err.status === 400) setError(t("my.lookup.invalid"));
      else if (err instanceof HttpError && err.status === 429) setError(t("book.errors.too_many"));
      else setError(t("book.errors.unavailable"));
    },
  });

  const cancel = useMutation({
    mutationFn: (b: LookedUpBooking) => client.lookup.cancel(b.code, phone.trim()),
    onSuccess: (updated) => {
      setFound(updated);
      setAsking(false);
      toast.success(t("my.cancelled", { code: updated.code }));
      void queryClient.invalidateQueries({ queryKey: qk.taken(updated.branch, updated.date) });
    },
    onError: (err) => toast.error(err instanceof HttpError && err.code === "started" ? t("my.tooLate") : t("book.errors.unavailable")),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !phone.trim()) {
      setError(t("my.lookup.invalid"));
      return;
    }
    setError(null);
    find.mutate();
  };

  if (found) {
    const branch = findBranch(found.branch);
    const field = branch?.fields.find((f) => f.id === found.fieldId);
    const live = found.status !== "cancelled";
    const canCancel = live && !isPast(found.date, found.startMin, new Date());
    const today = dateInPP(new Date()) === found.date;
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 rounded-2xl bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-bold">{branch ? branchName(branch, locale) : found.branch} · {field?.name ?? found.fieldId}</span>
              <span className="font-num text-sm">{today ? t("my.today") : dates.day(found.date)} · {hhmm(found.startMin)}–{hhmm(found.endMin)}</span>
              <span className="font-num text-sm text-muted-foreground">{found.code} · <Price usd={found.priceUsd} khrClassName="hidden" /></span>
            </div>
            <Badge variant={badge[found.status]}>{t(`book.status.${found.status}`)}</Badge>
          </div>
          {live ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadBookingIcs({
                    code: found.code,
                    branchName: branch ? branchName(branch, locale) : found.branch,
                    fieldName: field?.name ?? found.fieldId,
                    address: branch?.address,
                    mapsUrl: branch?.mapsUrl,
                    date: found.date,
                    startMin: found.startMin,
                    endMin: found.endMin,
                    priceUsd: found.priceUsd,
                    status: found.status,
                  })
                }
              >
                <CalendarPlus />
                {t("my.addToCalendar")}
              </Button>
              {branch?.mapsUrl ? (
                <Button size="sm" variant="secondary" asChild>
                  <a href={branch.mapsUrl} target="_blank" rel="noreferrer"><MapPin />{t("my.directions")}</a>
                </Button>
              ) : null}
              {canCancel ? (
                asking ? (
                  <>
                    <Button size="sm" variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate(found)}>{t("my.confirmCancel")}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>{t("my.keep")}</Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>{t("my.cancel")}</Button>
                )
              ) : null}
            </div>
          ) : null}
        </div>
        <Button variant="ghost" onClick={() => { setFound(null); setAsking(false); }}>{t("my.lookup.clear")}</Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 rounded-2xl bg-card p-5">
      <p className="text-sm text-pretty text-muted-foreground">{t("my.lookup.intro")}</p>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="l-code">{t("my.lookup.code")}</FieldLabel>
          <Input id="l-code" className="font-num uppercase" placeholder={t("my.lookup.codePlaceholder")} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" />
        </Field>
        <Field>
          <FieldLabel htmlFor="l-phone">{t("my.lookup.phone")}</FieldLabel>
          <Input id="l-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="012 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={24} />
        </Field>
      </FieldGroup>
      {error ? <FieldError>{error}</FieldError> : null}
      <Button type="submit" size="lg" disabled={find.isPending}>
        {find.isPending ? <Spinner /> : <Search />}
        {t("my.lookup.find")}
      </Button>
    </form>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  const t = useTranslations("my");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-4 pb-10 lg:pt-8">
      <h1 className="font-display text-3xl tracking-tight">{t("title")}</h1>
      {children}
    </div>
  );
}

function Row({ booking: b, canCancel, showDirections }: { booking: MyBooking; canCancel: boolean; showDirections: boolean }) {
  const t = useTranslations();
  const locale = useLocale();
  const dates = useDates();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const branch = findBranch(b.branch);
  const field = branch?.fields.find((f) => f.id === b.fieldId);
  const cancel = useMutation({
    mutationFn: () => client.my.cancel(b.id),
    onSuccess: () => {
      toast.success(t("my.cancelled", { code: b.code }));
      void queryClient.invalidateQueries({ queryKey: qk.my });
      void queryClient.invalidateQueries({ queryKey: qk.taken(b.branch, b.date) });
    },
    onError: (error) => toast.error(error instanceof HttpError && error.code === "started" ? t("my.tooLate") : t("book.errors.unavailable")),
  });
  const today = dateInPP(new Date()) === b.date;
  const hasDirections = showDirections && !!branch?.mapsUrl;
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-bold">{branch ? branchName(branch, locale) : b.branch} · {field?.name ?? b.fieldId}</span>
          <span className="font-num text-sm">{today ? t("my.today") : dates.day(b.date)} · {hhmm(b.startMin)}–{hhmm(b.endMin)}</span>
          <span className="font-num text-sm text-muted-foreground">{b.code} · <Price usd={b.priceUsd} khrClassName="hidden" /></span>
        </div>
        <Badge variant={badge[b.status]}>{t(`book.status.${b.status}`)}</Badge>
      </div>
      {canCancel || showDirections ? (
        <div className="flex flex-wrap gap-2">
          {showDirections ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                downloadBookingIcs({
                  code: b.code,
                  branchName: branch ? branchName(branch, locale) : b.branch,
                  fieldName: field?.name ?? b.fieldId,
                  address: branch?.address,
                  mapsUrl: branch?.mapsUrl,
                  date: b.date,
                  startMin: b.startMin,
                  endMin: b.endMin,
                  priceUsd: b.priceUsd,
                  status: b.status,
                })
              }
            >
              <CalendarPlus />
              {t("my.addToCalendar")}
            </Button>
          ) : null}
          {hasDirections ? (
            <Button size="sm" variant="secondary" asChild>
              <a href={branch.mapsUrl} target="_blank" rel="noreferrer"><MapPin />{t("my.directions")}</a>
            </Button>
          ) : null}
          {canCancel ? (
            asking ? (
              <>
                <Button size="sm" variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t("my.confirmCancel")}</Button>
                <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>{t("my.keep")}</Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>{t("my.cancel")}</Button>
            )
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
