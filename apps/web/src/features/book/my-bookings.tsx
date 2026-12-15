"use client";

import { dateInPP } from "@pitchkh/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Ticket } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Link } from "@/components/common/link";
import { Price } from "@/components/common/price";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { hhmm, isPast } from "@/lib/booking-rules";
import { branchName, findBranch } from "@/lib/branches";
import { client, HttpError, type MyBooking } from "@/lib/client";
import { useDates } from "@/lib/format";
import { qk } from "@/lib/query";
import { isTelegramScriptSettled, subscribeTelegramReady, telegramInitData } from "@/lib/telegram-webapp";

const badge = { pending: "warning", confirmed: "success", cancelled: "muted" } as const;
const getTgStatus = () => (telegramInitData() ? "in" : isTelegramScriptSettled() ? "out" : "wait");
const serverWait = () => "wait" as const;

/** A Telegram customer's bookings: what's coming up, with cancel, and the last week. */
export function MyBookings() {
  const t = useTranslations("my");
  const tg = useSyncExternalStore(subscribeTelegramReady, getTgStatus, serverWait);
  const inTelegram = tg === "in";
  const data = useQuery({ queryKey: qk.my, queryFn: client.my.list, enabled: inTelegram, refetchInterval: 30_000 });

  if (tg === "wait") return <Page><Skeleton className="h-40 rounded-2xl" /></Page>;
  if (!inTelegram) return <Page><EmptyState icon={<Ticket />} title={t("title")} body={t("notInTelegram")} /></Page>;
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
      {canCancel || hasDirections ? (
        <div className="flex flex-wrap gap-2">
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
