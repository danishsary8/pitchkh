"use client";

import { addDays, dateInPP, minutesOf, timeInPP } from "@pitchkh/shared";
import { ArrowRight, Calendar } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Link } from "@/components/common/link";
import { blockStarts, hhmm } from "@/lib/booking-rules";
import { useIsClient } from "@/lib/hooks";

const QUICK_DURATIONS = [120, 60, 90, 180] as const;

const durationLabel = (min: number): string => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h}h` : `${h}h${m}`;
};

function nextQuickSlot(now: Date, duration: number, open: string, close: string): { date: string; isTomorrow: boolean; startMin: number } {
  const today = dateInPP(now);
  const nowMin = minutesOf(timeInPP(now));
  const blocks = blockStarts({ open, close }, duration);
  // Prefer the prime evening block (>= 18:00) that hasn't started yet; otherwise the next upcoming block today.
  const upcoming = blocks.filter((m) => m > nowMin);
  const prime = upcoming.find((m) => m >= 18 * 60) ?? upcoming[0];
  if (prime !== undefined) {
    return { date: today, isTomorrow: false, startMin: prime };
  }
  const tomorrowStart = blocks.find((m) => m >= 18 * 60) ?? blocks[0] ?? minutesOf(open);
  return { date: addDays(today, 1), isTomorrow: true, startMin: tomorrowStart };
}

/**
 * Sleek glass quick-book bar inside the hero. Tapping the slot summary cycles
 * duration (2h → 1h → 1h30 → 3h); the marigold CTA opens the branch booking
 * screen with that day, time and duration preselected.
 */
export function HeroQuickBook({ targetSlug, open, close }: { targetSlug: string; open: string; close: string }) {
  const t = useTranslations("book.home");
  const isClient = useIsClient();
  const [durationIndex, setDurationIndex] = useState(0);
  const duration = QUICK_DURATIONS[durationIndex] ?? 120;

  const slot = useMemo(() => {
    if (!isClient) return null;
    return nextQuickSlot(new Date(), duration, open, close);
  }, [isClient, duration, open, close]);

  const label = slot
    ? `${slot.isTomorrow ? t("quickTomorrow") : t("quickToday")} · ${hhmm(slot.startMin)} · ${durationLabel(duration)}`
    : `${t("quickToday")} · 18:00 · ${durationLabel(duration)}`;

  const href = slot ? `/branch/${targetSlug}?date=${slot.date}&duration=${duration}&start=${slot.startMin}` : `/branch/${targetSlug}`;

  return (
    <div className="mt-1 flex w-full max-w-md items-center justify-between gap-2 rounded-full border border-white/25 bg-black/35 p-1.5 pl-3.5 backdrop-blur-md">
      <button
        type="button"
        onClick={() => setDurationIndex((i) => (i + 1) % QUICK_DURATIONS.length)}
        className="press font-num inline-flex min-h-9 min-w-0 items-center gap-2 text-left text-[0.8125rem] font-medium whitespace-nowrap text-white/95 outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
        aria-label={`${label} — tap to change duration`}
      >
        <Calendar className="size-4 shrink-0 text-white/80" aria-hidden />
        <span className="truncate">{label}</span>
      </button>
      <Link
        href={href}
        className="press inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-accent px-4 text-[0.8125rem] font-bold text-accent-foreground transition-colors hover:bg-accent/90 outline-none focus-visible:ring-2 focus-visible:ring-white sm:min-h-10 sm:px-5 sm:text-sm"
      >
        <span>{t("findFree")}</span>
        <ArrowRight className="size-3.5 shrink-0" aria-hidden />
      </Link>
    </div>
  );
}
